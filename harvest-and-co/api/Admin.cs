using System.Security.Claims;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

/// <summary>
/// For the super admin alone: partners, every user, the usual brokerage, and who changed what.
/// A partner works as the owner's business everywhere else (see Helpers.Actor), and is refused here.
/// Every user on the app is listed and can be blocked. Another broker's deals, prices and history are not shown.
/// </summary>
public static class Admin
{
    static User? Boss(Store s, ClaimsPrincipal who) => s.Users.Find(u => u.Phone == PhoneOf(who) && u.Status == AccountStatus.Approved && u.Is(Role.SuperAdmin));

    public static void MapAdmin(this RouteGroupBuilder api)
    {
        api.MapGet("/admin", (ClaimsPrincipal who, Store store) => store.Read(s => Boss(s, who) is not { } me ? Forbidden() : Results.Ok(new AdminView(
            s.Settings.BrokeragePerKg,
            s.Users.Where(u => u.Is(Role.Partner) && u.BrokerId == me.Id && u.Status != AccountStatus.Deleted).Select(PartyOf).ToList(),
            s.Users.Where(u => !u.Is(Role.Partner) && !u.Is(Role.SuperAdmin) && u.Status != AccountStatus.Deleted).OrderByDescending(u => u.CreatedAt)
                .Select(u => new AdminUserView(PartyOf(u), s.Users.Find(b => b.Id == u.BrokerId)?.Company ?? "")).ToList(),
            s.Log.Where(l => l.BrokerId == me.Id).Reverse().Take(200).Select(l => new LogView(l.At, l.Who, l.Action, l.Detail)).ToList()))));

        api.MapPut("/admin/settings", (AdminSettingsRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Boss(s, who) is null) return Forbidden();
            if (!Deals.ValidBrokerage(body.BrokeragePerKg)) return Problem("Enter the brokerage per kg.");
            s.Settings.BrokeragePerKg = body.BrokeragePerKg;
            return Results.NoContent();
        }));

        api.MapPost("/admin/partners", (PartnerRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Boss(s, who) is not { } me) return Forbidden();
            if (Phone(body.Phone) is not { } phone) return Problem("Enter a 10-digit Indian mobile number.");
            if (Clean(body.Name) is not { Length: > 0 and <= 100 } name) return Problem("Enter the partner's name.");
            if (s.Users.Exists(u => u.Phone == phone)) return Problem("This mobile number is already registered.", 409);
            var partner = NewUser(phone, [Role.Partner], name, me.Company, "", "", me.Id, AccountStatus.Approved, false, me.Language, false);
            s.Users.Add(partner);
            return Results.Ok(PartyOf(partner));
        }));

        api.MapDelete("/admin/partners/{id:guid}", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Boss(s, who) is not { } me) return Forbidden();
            if (s.Users.Find(u => u.Id == id && u.BrokerId == me.Id && u.Is(Role.Partner) && u.Status != AccountStatus.Deleted) is not { } partner) return NotFound();
            s.Sessions.RemoveAll(x => x.Phone == partner.Phone);
            partner.Status = AccountStatus.Deleted;
            partner.Phone = "deleted " + partner.Id; // frees the number; the name stays for the history
            return Results.NoContent();
        }));

        api.MapPost("/admin/users/{id:guid}/block", (Guid id, BlockRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Boss(s, who) is null) return Forbidden();
            if (s.Users.Find(u => u.Id == id && !u.Is(Role.SuperAdmin) && !u.Is(Role.Partner)) is not { } user) return NotFound();
            if (user.Status != (body.Blocked ? AccountStatus.Approved : AccountStatus.Blocked)) return Problem("This account can't be changed that way now.", 409);
            user.Status = body.Blocked ? AccountStatus.Blocked : AccountStatus.Approved;
            if (body.Blocked) s.Sessions.RemoveAll(x => x.Phone == user.Phone);
            return Results.NoContent();
        }));
    }

    // ---------- History ----------

    const int Kept = 5000;

    /// <summary>Writes down every change that went through, with the name of the person who really made it.</summary>
    public static void KeepHistory(this RouteGroupBuilder api) => api.AddEndpointFilter(async (context, next) =>
    {
        var http = context.HttpContext;
        if (HttpMethods.IsGet(http.Request.Method)) return await next(context);
        var store = http.RequestServices.GetRequiredService<Store>();
        History.Person.Value = store.Read(s => Self(s, http.User)?.Name);
        var route = $"{http.Request.Method} {(http.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText?.TrimStart('/')}";
        if (!Actions.TryGetValue(route, out var action)) return await next(context);
        var id = Guid.TryParse(http.Request.RouteValues["id"]?.ToString(), out var found) ? found : (Guid?)null;
        // Written before the change, while what is about to be removed or replaced is still there.
        var detail = store.Read(s => Describe(s, id, http.Request.RouteValues["paymentId"]?.ToString(), context.Arguments));
        var result = await next(context);
        if (result is IStatusCodeHttpResult { StatusCode: >= 400 }) return result;
        store.Write(s =>
        {
            if (Self(s, http.User) is not { } me) return false;
            s.Log.Add(new LogEntry { BrokerId = me.Is(Role.Broker) ? me.Id : me.BrokerId ?? me.Id, UserId = me.Id, Who = me.Name, Action = action, Detail = detail });
            if (s.Log.Count > Kept) s.Log.RemoveRange(0, s.Log.Count - Kept);
            return true;
        });
        return result;
    });

    static readonly Dictionary<string, string> Actions = new()
    {
        ["POST people"] = "Added a party", ["POST people/{id:guid}/decision"] = "Decided on a sign-up", ["PUT people/{id:guid}"] = "Edited a party", ["DELETE people/{id:guid}"] = "Deleted a party", ["PUT offers/{id:guid}"] = "Edited supply", ["PUT inquiries/{id:guid}"] = "Edited demand",
        ["PUT matches/{id:guid}/prices"] = "Changed prices while bargaining",
        ["PUT people/{id:guid}/role"] = "Changed supplier or buyer",
        ["PUT offers/{id:guid}/certificate"] = "Saved a lab certificate", ["DELETE offers/{id:guid}/certificate"] = "Removed a lab certificate", ["PUT letterhead"] = "Changed the certificate heading",
        ["POST offers"] = "Added supply", ["PUT offers/{id:guid}/supplier"] = "Named the supplier", ["PUT inquiries/{id:guid}/buyer"] = "Named the buyer", ["PUT offers/{id:guid}/negotiated-price"] = "Changed the negotiated price", ["POST offers/{id:guid}/close"] = "Closed a lot",
        ["POST inquiries"] = "Added demand", ["POST inquiries/{id:guid}/close"] = "Closed an inquiry",
        ["POST matches"] = "Matched a lot", ["POST matches/{id:guid}/cancel"] = "Cancelled a match", ["POST matches/{id:guid}/quote"] = "Sent a quote",
        ["POST matches/{id:guid}/book"] = "Booked a deal", ["POST matches/{id:guid}/dispatch"] = "Marked dispatched", ["POST matches/{id:guid}/delivered"] = "Marked delivered",
        ["POST matches/{id:guid}/payments"] = "Recorded a payment", ["DELETE matches/{id:guid}/payments/{paymentId:guid}"] = "Removed a payment",
        ["PUT settings"] = "Changed business settings", ["POST rates/publish"] = "Published the rate",
        ["PUT admin/settings"] = "Changed the usual brokerage", ["POST admin/partners"] = "Added a partner", ["DELETE admin/partners/{id:guid}"] = "Removed a partner",
        ["POST admin/users/{id:guid}/block"] = "Blocked or unblocked",
    };

    static string Describe(Store s, Guid? id, string? paymentId, IList<object?> arguments)
    {
        var parts = new List<string>();
        string Company(Guid? userId) => s.Users.Find(u => u.Id == userId) is { } u ? u.Is(Role.Partner) ? u.Name : u.Company : "";
        string Side(Guid? partyId) => partyId is null ? "not named" : Company(partyId);
        if (s.Matches.Find(m => m.Id == id) is { } match)
        {
            parts.Add($"{Side(s.Offers.Find(o => o.Id == match.OfferId)?.SupplierId)} to {Side(s.Inquiries.Find(i => i.Id == match.InquiryId)?.BuyerId)}, {match.QuantityKg} kg");
            if (match.Deal?.Payments.Find(p => p.Id.ToString() == paymentId) is { } old) parts.Add($"{Text(old.Side)} ₹{old.Amount:0.##} of {old.PaidOn:yyyy-MM-dd}");
        }
        if (s.Offers.Find(o => o.Id == id) is { } offer) parts.Add($"{Side(offer.SupplierId)}, {offer.QuantityKg} kg");
        if (s.Inquiries.Find(i => i.Id == id) is { } inquiry) parts.Add($"{Side(inquiry.BuyerId)}, {inquiry.QuantityKg} kg");
        if (id is not null && Company(id) is { Length: > 0 } company) parts.Add(company);
        foreach (var body in arguments) parts.Add(body switch
        {
            AddPartyRequest b => $"{Clean(b.Company)}, {b.Role}",
            EditPartyRequest b => s.Users.Find(u => u.Id == id) is { } u ? Changes((u.Company, b.Company), (u.Gstin, Gstin.Normalize(b.Gstin)), (u.Name, b.Name), (u.Phone, Phone(b.Phone)), (u.City, b.City)) : "",
            PartyRoleRequest b => b.Role ?? "",
            DecisionRequest b => b.Approve ? "approved" : "rejected",
            OfferRequest b => $"{Company(b.SupplierId)} {b.QuantityKg} kg at ₹{b.AskingPricePerKg:0.##}".Trim(),
            InquiryRequest b => $"{Company(b.BuyerId)} {b.QuantityKg} kg".Trim(),
            NamePartyRequest b => Company(b.PartyId),
            NegotiatedPriceRequest b => $"from {Price(s.Offers.Find(o => o.Id == id)?.NegotiatedPricePerKg)} to {Price(b.PricePerKg)}",
            QuoteRequest b => $"₹{b.PricePerKg:0.##} per kg",
            BookRequest b => $"{b.Mode}, buy ₹{b.BuyPricePerKg:0.##}, sell ₹{b.SellPricePerKg:0.##}",
            PaymentRequest b => $"{b.Side} ₹{b.Amount:0.##}",
            SettingsRequest b => string.Join(", ", new[] { b.DealMode, b.BrokeragePerKg is { } own ? $"brokerage ₹{own:0.##}" : null }.Where(x => x is not null)),
            AdminSettingsRequest b => $"from ₹{s.Settings.BrokeragePerKg:0.##} to ₹{b.BrokeragePerKg:0.##} per kg",
            PartnerRequest b => Clean(b.Name),
            CertificateRequest b => $"batch {Clean(b.BatchNo)}",
            LetterheadRequest b => Clean(b.Company),
            BlockRequest b => b.Blocked ? "blocked" : "unblocked",
            _ => "",
        });
        var text = string.Join(", ", parts.Where(p => p != ""));
        return text.Length > 300 ? text[..300] : text;
        static string Changes(params (string Old, string? New)[] all) => string.Join(", ", all.Where(x => x.Old != Clean(x.New)).Select(x => $"{x.Old} to {Clean(x.New)}"));
        static string Price(decimal? p) => p is { } price ? $"₹{price:0.##}" : "none";
    }
}
