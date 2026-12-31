using System.Security.Claims;
using IsabgolBroker.Api;
using Microsoft.AspNetCore.Authentication;
using static IsabgolBroker.Api.Helpers;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

var database = config.GetConnectionString("Database");
if (string.IsNullOrWhiteSpace(database) && !builder.Environment.IsDevelopment() && !args.Contains("submit-templates"))
    throw new InvalidOperationException("Set ConnectionStrings:Database to your PostgreSQL database.");
builder.Services.AddSingleton<IStorage>(services => string.IsNullOrWhiteSpace(database)
    ? new FileStorage(config["Storage:Path"] ?? "data/store.json")
    : new PostgresStorage(database, services.GetRequiredService<IHostApplicationLifetime>().StopApplication));
builder.Services.AddSingleton(services => new Store(services.GetRequiredService<IStorage>()));
builder.Services.AddSingleton<OtpService>();
builder.Services.Configure<WhatsAppOptions>(config.GetSection("WhatsApp"));
builder.Services.AddHttpClient<WhatsAppClient>();
builder.Services.AddHostedService<WhatsAppWorker>();
var whatsApp = (config.GetSection("WhatsApp").Get<WhatsAppOptions>() ?? new()).Connected;
var codesInLog = !whatsApp && config.GetValue<bool>("Login:CodesInLog");
if (builder.Environment.IsDevelopment()) builder.Services.AddSingleton<ICodeSender, DevelopmentCodeSender>();
else if (codesInLog) builder.Services.AddSingleton<ICodeSender, LogCodeSender>();
else builder.Services.AddTransient<ICodeSender, WhatsAppCodeSender>();
builder.Services.AddAuthentication(SessionAuthHandler.Name)
    .AddScheme<AuthenticationSchemeOptions, SessionAuthHandler>(SessionAuthHandler.Name, null);
builder.Services.AddAuthorization();
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
{
    // Only browsers need this. The Android and iPhone apps do not use CORS.
    if (builder.Environment.IsDevelopment()) p.AllowAnyOrigin();
    else p.WithOrigins(config.GetSection("AllowedOrigins").Get<string[]>() ?? []);
    p.AllowAnyHeader().AllowAnyMethod();
}));

var app = builder.Build();
if (args.Contains("submit-templates"))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<WhatsAppClient>().SubmitTemplatesAsync();
    return;
}
if (!app.Environment.IsDevelopment() && !whatsApp && !codesInLog)
    throw new InvalidOperationException("Login codes are sent on WhatsApp, so fill in the WhatsApp settings. Until then, Login:CodesInLog=true writes them to this log.");
SeedOwner(app.Services.GetRequiredService<Store>());

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/health", () => new { ok = true });

// ---------- Login ----------

app.MapPost("/auth/otp", async (OtpRequest body, OtpService otp, ICodeSender sender) =>
{
    if (Phone(body.Phone) is not { } phone) return Problem("Enter a 10-digit Indian mobile number.");
    if (otp.Issue(phone) is not { } code) return Problem("Too many codes requested. Try again in 15 minutes.", 429);
    if (!await sender.SendAsync(phone, code)) return Problem("Couldn't send the code on WhatsApp. Try again in a minute.", 502);
    return Results.Ok(new { devCode = sender.ShowsCodeInApp ? code : null });
});

app.MapPost("/auth/verify", (VerifyRequest body, OtpService otp, Store store) =>
{
    if (Phone(body.Phone) is not { } phone || !otp.Verify(phone, body.Code ?? ""))
        return Problem("That code is wrong or has expired. Check it, or request a new one.");
    var token = Tokens.New();
    return store.Write(s =>
    {
        s.Sessions.RemoveAll(x => x.ExpiresAt < DateTimeOffset.UtcNow);
        s.Sessions.Add(new Session { Phone = phone, TokenHash = Tokens.Hash(token), ExpiresAt = DateTimeOffset.UtcNow.AddDays(30) });
        return Results.Ok(new { token, me = Me(s, phone, Self(s, phone)) });
    });
});

var signedIn = app.MapGroup("").RequireAuthorization();
signedIn.KeepHistory();

signedIn.MapPost("/auth/signout", (ClaimsPrincipal who, Store store) => store.Write(s =>
{
    s.Sessions.RemoveAll(x => x.TokenHash == who.FindFirstValue("session"));
    return Results.NoContent();
}));

signedIn.MapGet("/me", (ClaimsPrincipal who, Store store) => store.Read(s => Me(s, PhoneOf(who), Self(s, who))));

// Both app stores require this. Unfinished deals must be settled first, because the other side is owed something.
signedIn.MapDelete("/me", (ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var phone = PhoneOf(who);
    var me = Self(s, who);
    if (me is not null)
    {
        if (me.Is(Role.SuperAdmin) || s.Users.Exists(u => u.BrokerId == me.Id && u.Status != AccountStatus.Deleted))
            return Problem("People depend on this account, so it can't be deleted from the app. Write to the app's owner.");
        var deals = s.Matches.Where(m => m.Status == MatchStatus.Booked && (Matching.BuyerOf(s, m) == me.Id || s.Offers.First(o => o.Id == m.OfferId).SupplierId == me.Id)).ToList();
        if (deals.Exists(m => !Deals.Settled(m))) return Problem("You have a deal that isn't finished. Settle it first, then delete your account.");
        foreach (var offer in s.Offers.Where(o => o.SupplierId == me.Id && o.Open)) { offer.Open = false; CancelUnbooked(s, m => m.OfferId == offer.Id); }
        foreach (var inquiry in s.Inquiries.Where(i => i.BuyerId == me.Id && i.Open)) { inquiry.Open = false; CancelUnbooked(s, m => m.InquiryId == inquiry.Id); }
        s.Messages.RemoveAll(m => m.UserId == me.Id);
        me.Status = AccountStatus.Deleted;
        me.Letterhead = null;
        me.WhatsApp = me.DailyRate = false;
        me.Name = "";
        me.Phone = "deleted " + me.Id;
        // The broker's accounts must still show whom a finished deal was with.
        if (deals.Count == 0) (me.Company, me.Gstin, me.City) = ("Deleted account", "", "");
    }
    s.Sessions.RemoveAll(x => x.Phone == phone);
    return Results.NoContent();
}));

// ---------- Registration ----------

signedIn.MapPost("/register", (RegisterRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var phone = PhoneOf(who);
    var existing = Self(s, who);
    if (existing is not null && existing.Status != AccountStatus.Rejected) return Problem("This number is already registered.", 409);
    if ((body.Role == "broker" ? [Role.Broker] : PartyRoles(body.Role)) is not { } roles) return Problem("Choose supplier, buyer or broker.");
    if (CompanyError(s, body.Name, body.Company, body.Gstin, body.City, existing?.Id) is { } error) return Problem(error);

    Guid? brokerId = null;
    if (!roles.Contains(Role.Broker))
    {
        var code = Clean(body.BrokerCode).ToUpperInvariant();
        var broker = s.Users.Find(u => u.Is(Role.Broker) && u.Status == AccountStatus.Approved && u.BrokerCode == code);
        if (code == "" || broker is null) return Problem("No broker has that code. Ask your broker for the right one.");
        brokerId = broker.Id;
    }
    if (existing is not null) s.Users.Remove(existing);
    var user = NewUser(phone, roles, body.Name, body.Company, body.Gstin, body.City, brokerId, AccountStatus.Pending, body.WhatsApp, body.Language, body.DailyRate);
    s.Users.Add(user);
    Notify.Registered(s, user);
    return Results.Ok(Me(s, phone, user));
}));

// ---------- People and approvals ----------
// A broker decides on their own suppliers and buyers. The super admin decides on brokers.

signedIn.MapGet("/people", (ClaimsPrincipal who, Store store) => store.Read(s =>
    Actor(s, who) is not { } me || !me.Is(Role.Broker)
        ? Forbidden()
        : Results.Ok(s.Users.Where(u => Manages(me, u) && u.Status != AccountStatus.Deleted).OrderByDescending(u => u.CreatedAt).Select(PartyOf))));

signedIn.MapPost("/people", (AddPartyRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (PartyRoles(body.Role) is not { } roles) return Problem("Choose supplier, buyer or both.");
    if (Phone(body.Phone) is not { } phone) return Problem("Enter a 10-digit Indian mobile number.");
    // A mobile number may repeat: one person can run several companies. The GST number is what tells companies apart.
    if (CompanyError(s, body.Name, body.Company, body.Gstin, body.City, null) is { } error) return Problem(error);
    var user = NewUser(phone, roles, body.Name, body.Company, body.Gstin, body.City, me.Id, AccountStatus.Approved, body.WhatsApp, body.Language, body.DailyRate);
    s.Users.Add(user);
    Notify.Added(s, user, me);
    return Results.Ok(PartyOf(user));
}));

signedIn.MapPost("/people/{id:guid}/decision", (Guid id, DecisionRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    var user = s.Users.Find(u => u.Id == id && Manages(me, u));
    if (user is null) return NotFound();
    if (user.Status != AccountStatus.Pending) return Problem("This request has already been decided.", 409);
    user.Status = body.Approve ? AccountStatus.Approved : AccountStatus.Rejected;
    user.RejectReason = body.Approve ? null : NullIfEmpty(body.Reason);
    if (body.Approve && user.Is(Role.Broker)) user.BrokerCode = NewBrokerCode(s);
    Notify.Decided(s, user, me);
    return Results.Ok(PartyOf(user));
}));

// Mistakes, a new certificate, a new contact person or number. Deals stay linked, because they point at the party itself.
signedIn.MapPut("/people/{id:guid}", (Guid id, EditPartyRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (Party(s, me, id) is not { Status: AccountStatus.Approved } user) return NotFound();
    if (Phone(body.Phone) is not { } phone) return Problem("Enter a 10-digit Indian mobile number.");
    if (CompanyError(s, body.Name, body.Company, body.Gstin, body.City, id) is { } error) return Problem(error);
    var (company, gstin) = (Clean(body.Company), Gstin.Normalize(body.Gstin));
    // Booked deals were made under the old name and number, so those stay on record.
    if ((company != user.Company || gstin != user.Gstin) && s.Matches.Exists(m => m.Status == MatchStatus.Booked && (Matching.BuyerOf(s, m) == id || s.Offers.First(o => o.Id == m.OfferId).SupplierId == id)))
        user.Earlier = [.. user.Earlier, new Earlier(user.Company, user.Gstin, Deals.Today())];
    (user.Phone, user.Name, user.Company, user.Gstin, user.City) = (phone, Clean(body.Name), company, gstin, Clean(body.City));
    (user.WhatsApp, user.DailyRate) = (body.WhatsApp, body.DailyRate);
    if (WhatsAppText.Languages.Contains(body.Language)) user.Language = body.Language!;
    return Results.Ok(PartyOf(user));
}));

// Only for one that was never used. Anything else would leave a hole in the accounts.
signedIn.MapDelete("/people/{id:guid}", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (Party(s, me, id) is not { Status: AccountStatus.Approved or AccountStatus.Rejected } user) return NotFound();
    if (s.Offers.Exists(o => o.SupplierId == id) || s.Inquiries.Exists(i => i.BuyerId == id)) return Problem("They have supply or demand in your book, so they can't be deleted.", 409);
    s.Messages.RemoveAll(m => m.UserId == id);
    s.Users.Remove(user);
    return Results.NoContent();
}));

// A supplier who starts buying, or the other way round. Taking a side away is only for one that was never used.
signedIn.MapPut("/people/{id:guid}/role", (Guid id, PartyRoleRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (PartyRoles(body.Role) is not { } roles) return Problem("Choose supplier, buyer or both.");
    if (Party(s, me, id) is not { Status: AccountStatus.Approved } user) return NotFound();
    if (!roles.Contains(Role.Supplier) && s.Offers.Exists(o => o.SupplierId == id)) return Problem("They have supply in your book, so they stay a supplier.", 409);
    if (!roles.Contains(Role.Buyer) && s.Inquiries.Exists(i => i.BuyerId == id)) return Problem("They have demand in your book, so they stay a buyer.", 409);
    user.Roles = roles;
    return Results.Ok(PartyOf(user));
}));

// ---------- Supply ----------

signedIn.MapGet("/offers", (ClaimsPrincipal who, Store store) => store.Read(s =>
{
    var me = Actor(s, who);
    if (me is not null && me.Is(Role.Broker))
        return Results.Ok(s.Offers.Where(o => o.BrokerId == me.Id).OrderByDescending(o => o.CreatedAt).Select(o => ForBroker(s, o)));
    if (me is not null && me.Is(Role.Supplier))
        return Results.Ok(s.Offers.Where(o => o.SupplierId == me.Id).OrderByDescending(o => o.CreatedAt).Select(o => ForSupplier(s, o)));
    return Forbidden(); // buyers never read supply
}));

signedIn.MapPost("/offers", (OfferRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var me = Actor(s, who);
    if (me is null || !(me.Is(Role.Broker) || me.Is(Role.Supplier))) return Forbidden();
    if (QuantityError(body.QuantityKg) is { } error) return Problem(error);
    if (GradeRules.Parse(body.Grade, out var grade) is { } gradeError) return Problem(gradeError);
    if (!ValidPrice(body.AskingPricePerKg)) return Problem("Enter the asking price per kg.");
    if (body.Note?.Length > 500) return Problem("Keep the details under 500 characters.");
    // A broker may give only a contact name, and add the supplier later.
    var supplier = me.Is(Role.Supplier) ? me : PartyFor(s, me, body.SupplierId, Role.Supplier);
    if (supplier is null && body.SupplierId is not null) return Problem("Choose one of your approved suppliers.");
    if (me.Is(Role.Broker) && ContactError(body.ContactName, supplier?.Id, "supplier") is { } contactError) return Problem(contactError);
    var offer = new Offer
    {
        BrokerId = supplier?.BrokerId ?? me.Id, SupplierId = supplier?.Id, Grade = grade, QuantityKg = body.QuantityKg,
        AskingPricePerKg = body.AskingPricePerKg, Note = NullIfEmpty(body.Note), ContactName = me.Is(Role.Broker) ? NullIfEmpty(body.ContactName) : null,
    };
    s.Offers.Add(offer);
    Notify.SupplyAdded(s, offer, byBroker: me.Is(Role.Broker));
    return me.Is(Role.Broker) ? Results.Ok(ForBroker(s, offer)) : Results.Ok(ForSupplier(s, offer));
}));

// Booked deals keep their own price and quantity, so the lot can be corrected around them.
signedIn.MapPut("/offers/{id:guid}", (Guid id, OfferRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id && o.Open) is not { } offer) return NotFound();
    if (QuantityError(body.QuantityKg) is { } error) return Problem(error);
    if (GradeRules.Parse(body.Grade, out var grade) is { } gradeError) return Problem(gradeError);
    if (!ValidPrice(body.AskingPricePerKg)) return Problem("Enter the asking price per kg.");
    if (body.Note?.Length > 500) return Problem("Keep the details under 500 characters.");
    if (body.QuantityKg < s.BookedKg(offer)) return Problem($"{s.BookedKg(offer):N0} kg of this lot is already booked.");
    if (grade != offer.Grade && (s.Samples.Exists(x => x.OfferId == id) || s.Matches.Exists(m => m.OfferId == id && Matching.IsActive(m))))
        return Problem("This lot already has a sample or a match, so its type and purity can't change. Close it and add a new one.");
    if (offer.Certificate is not null && grade.Product != Product.Husk) return Problem("This lot has a lab certificate, so it stays husk.");
    if (ContactError(body.ContactName, offer.SupplierId, "supplier") is { } contactError) return Problem(contactError);
    (offer.Grade, offer.QuantityKg, offer.AskingPricePerKg, offer.Note, offer.ContactName) = (grade, body.QuantityKg, body.AskingPricePerKg, NullIfEmpty(body.Note), NullIfEmpty(body.ContactName));
    return Results.Ok(ForBroker(s, offer));
}));

// Whose lot it is, for one that was added before that was known. Once named it stays: samples, messages and accounts follow it.
signedIn.MapPut("/offers/{id:guid}/supplier", (Guid id, NamePartyRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id && o.Open) is not { } offer) return NotFound();
    if (offer.SupplierId is not null) return Problem("This lot already has a supplier.", 409);
    if (PartyFor(s, me, body.PartyId, Role.Supplier) is not { } supplier) return Problem("Choose one of your approved suppliers.");
    if (s.Matches.Exists(m => m.OfferId == id && Matching.IsActive(m) && Matching.BuyerOf(s, m) == supplier.Id)) return Problem("They are the buyer in a match with this lot.");
    offer.SupplierId = supplier.Id;
    Notify.SupplyAdded(s, offer, byBroker: true);
    return Results.Ok(ForBroker(s, offer));
}));

signedIn.MapPut("/offers/{id:guid}/negotiated-price", (Guid id, NegotiatedPriceRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    var offer = s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id);
    if (offer is null) return NotFound();
    if (body.PricePerKg is { } price && !ValidPrice(price)) return Problem("Enter a price per kg.");
    offer.NegotiatedPricePerKg = body.PricePerKg;
    return Results.Ok(ForBroker(s, offer));
}));

signedIn.MapPost("/offers/{id:guid}/close", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var me = Actor(s, who);
    var offer = me is null ? null : s.Offers.Find(o => o.Id == id && (o.SupplierId == me.Id || (me.Is(Role.Broker) && o.BrokerId == me.Id)));
    if (offer is null) return NotFound();
    offer.Open = false;
    CancelUnbooked(s, m => m.OfferId == id);
    return Results.NoContent();
}));

// ---------- Demand ----------

signedIn.MapGet("/inquiries", (ClaimsPrincipal who, Store store) => store.Read(s =>
{
    var me = Actor(s, who);
    if (me is not null && me.Is(Role.Broker))
        return Results.Ok(s.Inquiries.Where(i => i.BrokerId == me.Id).OrderByDescending(i => i.CreatedAt).Select(i => InquiryForBroker(s, i)));
    if (me is not null && me.Is(Role.Buyer))
        return Results.Ok(s.Inquiries.Where(i => i.BuyerId == me.Id).OrderByDescending(i => i.CreatedAt).Select(i => InquiryForBuyer(s, i)));
    return Forbidden();
}));

signedIn.MapPost("/inquiries", (InquiryRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var me = Actor(s, who);
    if (me is null || !(me.Is(Role.Broker) || me.Is(Role.Buyer))) return Forbidden();
    if (QuantityError(body.QuantityKg) is { } error) return Problem(error);
    if (GradeRules.Parse(body.Grade, out var grade) is { } gradeError) return Problem(gradeError);
    if (body.Note?.Length > 500) return Problem("Keep the details under 500 characters.");
    if (body.BuyerPricePerKg is { } price && !ValidPrice(price)) return Problem("Enter a price per kg.");
    var buyer = me.Is(Role.Buyer) ? me : PartyFor(s, me, body.BuyerId, Role.Buyer);
    if (buyer is null && body.BuyerId is not null) return Problem("Choose one of your approved buyers.");
    if (me.Is(Role.Broker) && ContactError(body.ContactName, buyer?.Id, "buyer") is { } contactError) return Problem(contactError);
    var inquiry = new Inquiry { BrokerId = buyer?.BrokerId ?? me.Id, BuyerId = buyer?.Id, Grade = grade, QuantityKg = body.QuantityKg, Note = NullIfEmpty(body.Note), BuyerPricePerKg = me.Is(Role.Broker) ? body.BuyerPricePerKg : null, ContactName = me.Is(Role.Broker) ? NullIfEmpty(body.ContactName) : null };
    s.Inquiries.Add(inquiry);
    Notify.DemandAdded(s, inquiry, byBroker: me.Is(Role.Broker));
    return me.Is(Role.Broker) ? Results.Ok(InquiryForBroker(s, inquiry)) : Results.Ok(InquiryForBuyer(s, inquiry));
}));

signedIn.MapPut("/inquiries/{id:guid}", (Guid id, InquiryRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (s.Inquiries.Find(i => i.Id == id && i.BrokerId == me.Id && i.Open) is not { } inquiry) return NotFound();
    if (QuantityError(body.QuantityKg) is { } error) return Problem(error);
    if (GradeRules.Parse(body.Grade, out var grade) is { } gradeError) return Problem(gradeError);
    if (body.Note?.Length > 500) return Problem("Keep the details under 500 characters.");
    if (body.BuyerPricePerKg is { } price && !ValidPrice(price)) return Problem("Enter a price per kg.");
    if (body.QuantityKg < s.BookedKg(inquiry)) return Problem($"{s.BookedKg(inquiry):N0} kg is already booked.");
    if (grade != inquiry.Grade && s.Matches.Exists(m => m.InquiryId == id && Matching.IsActive(m)))
        return Problem("This demand already has a match, so its type and purity can't change. Close it and add a new one.");
    if (ContactError(body.ContactName, inquiry.BuyerId, "buyer") is { } contactError) return Problem(contactError);
    (inquiry.Grade, inquiry.QuantityKg, inquiry.Note, inquiry.BuyerPricePerKg, inquiry.ContactName) = (grade, body.QuantityKg, NullIfEmpty(body.Note), body.BuyerPricePerKg, NullIfEmpty(body.ContactName));
    return Results.Ok(InquiryForBroker(s, inquiry));
}));

// Whose demand it is, for one that was added before that was known.
signedIn.MapPut("/inquiries/{id:guid}/buyer", (Guid id, NamePartyRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
    if (s.Inquiries.Find(i => i.Id == id && i.BrokerId == me.Id && i.Open) is not { } inquiry) return NotFound();
    if (inquiry.BuyerId is not null) return Problem("This demand already has a buyer.", 409);
    if (PartyFor(s, me, body.PartyId, Role.Buyer) is not { } buyer) return Problem("Choose one of your approved buyers.");
    if (s.Matches.Exists(m => m.InquiryId == id && Matching.IsActive(m) && Matching.SupplierOf(s, m) == buyer.Id)) return Problem("They are the supplier in a match with this demand.");
    inquiry.BuyerId = buyer.Id;
    Notify.DemandAdded(s, inquiry, byBroker: true);
    return Results.Ok(InquiryForBroker(s, inquiry));
}));

signedIn.MapPost("/inquiries/{id:guid}/close", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
{
    var me = Actor(s, who);
    var inquiry = me is null ? null : s.Inquiries.Find(i => i.Id == id && (i.BuyerId == me.Id || (me.Is(Role.Broker) && i.BrokerId == me.Id)));
    if (inquiry is null) return NotFound();
    inquiry.Open = false;
    CancelUnbooked(s, m => m.InquiryId == id);
    return Results.NoContent();
}));

// How the prices of one lot, inquiry or match moved.
signedIn.MapGet("/price-history/{id:guid}", (Guid id, ClaimsPrincipal who, Store store) => store.Read(s =>
    Actor(s, who) is { } me && me.Is(Role.Broker) ? Results.Ok(s.PriceHistory(me, id).ToList()) : Forbidden()));

// ---------- Market totals: quantity and grade only ----------

signedIn.MapGet("/market", (ClaimsPrincipal who, Store store) => store.Read(s =>
{
    if (Actor(s, who) is not { } me) return Forbidden();
    var broker = me.Is(Role.Broker) ? me.Id : me.BrokerId;
    var supply = s.Offers.Where(o => o.BrokerId == broker && o.Open).Select(o => (o.Grade, Supply: s.LeftKg(o), Demand: 0L));
    var demand = s.Inquiries.Where(i => i.BrokerId == broker && i.Open).Select(i => (i.Grade, Supply: 0L, Demand: s.LeftKg(i)));
    var grades = supply.Concat(demand).Where(x => x.Supply + x.Demand > 0)
        .GroupBy(x => (x.Grade.Product, x.Grade.Purity))
        .OrderBy(g => g.Key.Product).ThenByDescending(g => g.Key.Purity)
        .Select(g => new GradeTotal(Text(g.Key.Product), g.Key.Purity, g.Sum(x => x.Supply), g.Sum(x => x.Demand))).ToList();
    return Results.Ok(new MarketView(grades.Sum(g => g.SupplyKg), grades.Sum(g => g.DemandKg), grades));
}));

signedIn.MapAdmin();
signedIn.MapMatching();
signedIn.MapDeals();
signedIn.MapCertificates();
signedIn.MapMessages();
signedIn.MapRates();
app.MapWhatsAppWebhook();

app.Run();
return;

// ---------- Helpers ----------

void SeedOwner(Store store)
{
    if (Phone(config["Owner:Phone"]) is not { } phone)
        throw new InvalidOperationException("Set Owner:Phone to your 10-digit mobile number.");
    if (store.Read(s => s.Users.Exists(u => u.Phone == phone && (u.Is(Role.SuperAdmin) || u.Is(Role.Broker))))) return;
    store.Write(s =>
    {
        var owner = NewUser(phone, [Role.SuperAdmin, Role.Broker], config["Owner:Name"], config["Owner:Company"], "", "", null, AccountStatus.Approved, true, config["Owner:Language"] ?? "gu", true);
        owner.BrokerCode = NullIfEmpty(config["Owner:BrokerCode"]) ?? NewBrokerCode(s);
        s.Users.Add(owner);
        return true;
    });
}
