using System.Security.Claims;
using System.Text.RegularExpressions;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

/// <summary>
/// The daily market rate. Sources report by WhatsApp or by phone to the broker, and the broker publishes.
/// A rate is published from reports only when enough different sources gave one, so nobody's own price can be
/// worked out. With fewer, the broker can publish their own estimate, and it is labelled as one.
/// Deals booked in the app are never used.
/// </summary>
public static partial class Rates
{
    public const int SourcesNeeded = 3;

    /// <summary>A report this far from the last known rate waits for the broker to confirm it.</summary>
    const decimal Unusual = 0.15m;

    public static void MapRates(this RouteGroupBuilder api)
    {
        api.MapGet("/rates", (ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me) return Forbidden();
            return Results.Ok(CardsFor(s, me).Take(120).Select(c => new RateCardView(c.Date, c.Lines.Select(View), c.PublishedAt)).ToList());
        }));

        api.MapGet("/rates/desk", (ClaimsPrincipal who, Store store) => store.Read(s => ForBroker(s, who, me =>
        {
            var today = Deals.Today();
            var lines = Lines(s, me.Id, today);
            var card = s.RateCards.Find(c => c.BrokerId == me.Id && c.Date == today);
            return Results.Ok(new RateDeskView(today, SourcesNeeded,
                s.RateSources.Where(x => x.BrokerId == me.Id).Select(x => new RateSourceView(x.Id, x.Name, x.Phone, x.WhatsApp, x.Language)).ToList(),
                s.RateReports.Where(r => r.BrokerId == me.Id && r.Date == today).Select(r => new RateReportView(r.Id, r.SourceId, Text(r.Grade.Product), r.Grade.Purity, r.PricePerKg, r.Counted)).ToList(),
                lines.Where(l => l.Sources >= SourcesNeeded).Select(View).ToList(), lines.Where(l => l.Sources < SourcesNeeded).Select(View).ToList(),
                card is not null, card is null ? null : Text(card.Audience), s.Users.Where(u => Subscribed(u, me)).DistinctBy(u => u.Phone).Count()));
        })));

        api.MapPost("/rates/sources", (RateSourceRequest body, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
        {
            var name = Clean(body.Name);
            if (name is "" or { Length: > 100 }) return Problem("Enter a name.");
            var phone = Clean(body.Phone) == "" ? null : Phone(body.Phone);
            if (phone is null && Clean(body.Phone) != "") return Problem("Enter a 10-digit Indian mobile number.");
            if (phone is null && body.WhatsApp) return Problem("Add their mobile number to ask them on WhatsApp.");
            if (phone is not null && s.RateSources.Exists(x => x.BrokerId == me.Id && x.Phone == phone)) return Problem("This number is already on your list.", 409);
            s.RateSources.Add(new RateSource { BrokerId = me.Id, Name = name, Phone = phone, WhatsApp = body.WhatsApp, Language = WhatsAppText.Languages.Contains(body.Language) ? body.Language! : "gu" });
            return Results.NoContent();
        })));

        api.MapDelete("/rates/sources/{id:guid}", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
        {
            if (s.RateSources.RemoveAll(x => x.Id == id && x.BrokerId == me.Id) == 0) return NotFound();
            s.RateReports.RemoveAll(r => r.SourceId == id && r.Date == Deals.Today());
            return Results.NoContent();
        })));

        // The broker types what a source said on the phone.
        api.MapPost("/rates/reports", (RateReportRequest body, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
        {
            if (s.RateSources.Find(x => x.Id == body.SourceId && x.BrokerId == me.Id) is not { } source) return NotFound();
            if (Parse(body.Rates, out var rates) is { } error) return Problem(error);
            if (rates.Count == 0) return Problem("Enter at least one rate.");
            Save(s, source, rates);
            return Results.NoContent();
        })));

        api.MapPost("/rates/reports/{id:guid}/confirm", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
        {
            if (s.RateReports.Find(r => r.Id == id && r.BrokerId == me.Id) is not { } report) return NotFound();
            report.Counted = true;
            return Results.NoContent();
        })));

        api.MapDelete("/rates/reports/{id:guid}", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
            s.RateReports.RemoveAll(r => r.Id == id && r.BrokerId == me.Id && r.Date == Deals.Today()) == 0 ? NotFound() : Results.NoContent())));

        api.MapPost("/rates/ask", (ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me => Results.Ok(new { asked = Ask(s, me, Deals.Today()) }))));

        api.MapPost("/rates/publish", (PublishRatesRequest body, ClaimsPrincipal who, Store store) => store.Write(s => ForBroker(s, who, me =>
        {
            if (!Enum.GetValues<RateAudience>().Any(a => Text(a) == body.Audience)) return Problem("Choose who can see the rate.");
            if (Parse(body.Estimates, out var estimates) is { } error) return Problem(error);
            var today = Deals.Today();
            var lines = Lines(s, me.Id, today).Where(l => l.Sources >= SourcesNeeded).ToList();
            foreach (var (grade, price) in estimates)
                if (!lines.Exists(l => l.Grade == grade)) lines.Add(new RateLine(grade, price, price, price, 0));
            if (lines.Count == 0) return Problem($"A rate needs {SourcesNeeded} sources, or your own estimate.");
            // Correcting today's rate updates the app but doesn't message everyone a second time.
            var first = s.RateCards.RemoveAll(c => c.BrokerId == me.Id && c.Date == today) == 0;
            var card = new RateCard { BrokerId = me.Id, Date = today, Lines = Sorted(lines), Audience = Enum.GetValues<RateAudience>().First(a => Text(a) == body.Audience) };
            s.RateCards.Add(card);
            if (first) foreach (var user in s.Users.Where(u => Subscribed(u, me) && CanSee(u, card)).DistinctBy(u => u.Phone).ToList()) Notify.RatePublished(s, me, user, card);
            return Results.NoContent();
        })));
    }

    static IResult ForBroker(Store s, ClaimsPrincipal who, Func<User, IResult> work) => Actor(s, who) is { } me && me.Is(Role.Broker) ? work(me) : Forbidden();

    static bool Subscribed(User user, User broker) => user.BrokerId == broker.Id && user.Status == AccountStatus.Approved && user.WhatsApp && user.DailyRate;
    static bool CanSee(User user, RateCard card) => card.BrokerId == user.Id || (card.BrokerId == user.BrokerId &&
        (card.Audience == RateAudience.Everyone || (card.Audience == RateAudience.Suppliers && user.Is(Role.Supplier))));
    static IEnumerable<RateCard> CardsFor(Store s, User user) => s.RateCards.Where(c => CanSee(user, c)).OrderByDescending(c => c.Date);

    static RateLineView View(RateLine l) => new(Text(l.Grade.Product), l.Grade.Purity, l.Low, l.Middle, l.High, l.Sources);
    static List<RateLine> Sorted(IEnumerable<RateLine> lines) => [.. lines.OrderBy(l => l.Grade.Product).ThenByDescending(l => l.Grade.Purity)];

    static List<RateLine> Lines(Store s, Guid brokerId, DateOnly date) => Sorted(s.RateReports
        .Where(r => r.BrokerId == brokerId && r.Date == date && r.Counted).GroupBy(r => r.Grade)
        .Select(g =>
        {
            var prices = g.Select(r => r.PricePerKg).Order().ToList();
            return new RateLine(g.Key, prices[0], Middle(prices), prices[^1], g.Select(r => r.SourceId).Distinct().Count());
        }));

    static decimal Middle(List<decimal> sorted) => sorted.Count % 2 == 1 ? sorted[sorted.Count / 2]
        : decimal.Round((sorted[sorted.Count / 2 - 1] + sorted[sorted.Count / 2]) / 2, 2, MidpointRounding.AwayFromZero);

    static string? Parse(List<RateInput>? input, out List<(Grade Grade, decimal Price)> rates)
    {
        rates = [];
        foreach (var x in input ?? [])
        {
            if (GradeRules.Parse(x.Grade, out var grade) is { } error) return error;
            if (!ValidPrice(x.PricePerKg)) return "Enter a rate per kg.";
            rates.Add((grade with { Mesh = null }, x.PricePerKg));
        }
        return rates.Count > 30 ? "That is too many rates at once." : null;
    }

    /// <summary>The newest word from a source on a grade replaces what they said earlier today.</summary>
    static void Save(Store s, RateSource source, List<(Grade Grade, decimal Price)> rates)
    {
        var today = Deals.Today();
        foreach (var (grade, price) in rates)
        {
            s.RateReports.RemoveAll(r => r.SourceId == source.Id && r.Date == today && r.Grade == grade);
            var usual = s.RateCards.Where(c => c.BrokerId == source.BrokerId && c.Date < today).OrderByDescending(c => c.Date)
                            .SelectMany(c => c.Lines).FirstOrDefault(l => l.Grade == grade)?.Middle
                        ?? Lines(s, source.BrokerId, today).Find(l => l.Grade == grade && l.Sources >= 2)?.Middle;
            s.RateReports.Add(new RateReport
            {
                BrokerId = source.BrokerId, SourceId = source.Id, Date = today, Grade = grade, PricePerKg = price,
                Counted = usual is null || Math.Abs(price - usual.Value) <= usual.Value * Unusual,
            });
        }
        s.RateReports.RemoveAll(r => r.Date < today.AddDays(-30));
    }

    // ---------- WhatsApp ----------

    /// <summary>Asks everyone who hasn't been asked and hasn't answered today. Returns how many.</summary>
    public static int Ask(Store s, User broker, DateOnly today)
    {
        var waiting = s.RateSources.Where(x => x.BrokerId == broker.Id && x.WhatsApp && x.Phone is not null
            && !s.RateReports.Exists(r => r.SourceId == x.Id && r.Date == today)
            && !s.Messages.Exists(m => m.UserId == x.Id && m.Template == "rate_ask" && Day(m.CreatedAt) == today)).ToList();
        waiting.ForEach(x => Notify.AskRate(s, broker, x));
        return waiting.Count;
    }

    static DateOnly Day(DateTimeOffset time) => DateOnly.FromDateTime(time.UtcDateTime.AddMinutes(330));

    /// <summary>Handles a rate sent as a message. Null when the text has no number, so it isn't a rate.</summary>
    public static string? Receive(Store s, string phone, string text)
    {
        var mine = s.RateSources.Where(x => x.Phone == phone && x.WhatsApp).ToList();
        if (mine.Count == 0 || !text.Any(char.IsDigit)) return null;
        // Someone can be a source for two brokers: the answer goes to whoever asked last.
        var asked = s.Messages.FindLast(m => m.Template == "rate_ask" && mine.Exists(x => x.Id == m.UserId));
        var source = mine.Find(x => x.Id == asked?.UserId) ?? mine[0];
        if (Read(text) is not { Count: > 0 } rates) return WhatsAppText.Reply("rate_unclear", source.Language);
        Save(s, source, rates);
        return string.Format(WhatsAppText.Reply("rate_saved", source.Language),
            string.Join(", ", rates.Select(r => $"{WhatsAppText.Name(r.Grade, source.Language)} {WhatsAppText.Rupees(r.Price)}")));
    }

    static readonly Dictionary<string, Product> Names = new(StringComparer.OrdinalIgnoreCase)
    {
        ["husk"] = Product.Husk, ["bhusi"] = Product.Husk, ["ભૂસી"] = Product.Husk, ["ભુસી"] = Product.Husk, ["भूसी"] = Product.Husk,
        ["powder"] = Product.Powder, ["પાવડર"] = Product.Powder, ["પાઉડર"] = Product.Powder, ["पाउडर"] = Product.Powder, ["पावडर"] = Product.Powder,
        ["seed"] = Product.Seed, ["seeds"] = Product.Seed, ["dana"] = Product.Seed, ["દાણા"] = Product.Seed, ["दाना"] = Product.Seed, ["दाने"] = Product.Seed,
        ["chit"] = Product.Chit, ["chitt"] = Product.Chit, ["ચિટ"] = Product.Chit, ["ચીટ"] = Product.Chit, ["चिट"] = Product.Chit, ["चीट"] = Product.Chit,
        ["khakha"] = Product.Khakha, ["ખાખા"] = Product.Khakha, ["खाखा"] = Product.Khakha,
    };

    [GeneratedRegex(@"[\p{L}\p{M}]+|\d+(?:\.\d+)?")]
    private static partial Regex Pieces();

    /// <summary>
    /// "98 520, 95 505" or "powder 95 540, seed 140", with digits in any script. Husk unless another product is named.
    /// All or nothing: if any part doesn't fit, it returns null, because a guess would become a wrong rate.
    /// </summary>
    public static List<(Grade Grade, decimal Price)>? Read(string text)
    {
        var plain = string.Concat(text.Select(c => char.IsDigit(c) ? (char)('0' + (int)char.GetNumericValue(c)) : c));
        var rates = new List<(Grade Grade, decimal Price)>();
        var product = Product.Husk;
        decimal? purity = null;
        foreach (System.Text.RegularExpressions.Match piece in Pieces().Matches(plain))
        {
            if (Names.TryGetValue(piece.Value, out var named))
            {
                if (purity is not null) return null;
                product = named;
                continue;
            }
            if (!char.IsDigit(piece.Value[0])) continue; // "Rs", "bhai", "%"
            if (!decimal.TryParse(piece.Value, System.Globalization.CultureInfo.InvariantCulture, out var number)) return null;
            if (purity is null && number <= 100) { purity = number; continue; }
            if (purity is null && product is (Product.Husk or Product.Powder)) return null; // a price with no purity
            if (number <= 100 || !ValidPrice(number)) return null;
            if (GradeRules.Parse(new GradeRequest(Text(product), purity, null), out var grade) is not null) return null;
            rates.RemoveAll(r => r.Grade == grade);
            rates.Add((grade, number));
            purity = null;
        }
        return purity is null ? rates : null;
    }

    /// <summary>The answer to someone sending RATE. A person we don't know gets the app owner's public rate.</summary>
    public static string Latest(Store s, User? user, string language)
    {
        var owner = s.Users.Find(u => u.Is(Role.SuperAdmin));
        var card = user is { Status: AccountStatus.Approved } ? CardsFor(s, user).FirstOrDefault()
            : s.RateCards.Where(c => c.BrokerId == owner?.Id && c.Audience == RateAudience.Everyone).MaxBy(c => c.Date);
        if (card is null || card.Date < Deals.Today().AddDays(-7)) return WhatsAppText.Reply("rate_none", language);
        return string.Format(WhatsAppText.Reply("rate_card", language), WhatsAppText.Day(card.Date),
            string.Join("\n", card.Lines.Select(l => WhatsAppText.Rate(l, language))), s.Users.First(u => u.Id == card.BrokerId).Name);
    }
}
