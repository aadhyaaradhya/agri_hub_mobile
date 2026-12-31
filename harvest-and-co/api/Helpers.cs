using System.Security.Claims;
using System.Text.RegularExpressions;

namespace IsabgolBroker.Api;

/// <summary>Checks, lookups and per-role views shared by the endpoints.</summary>
public static class Helpers
{
    public static User NewUser(string phone, List<Role> roles, string? name, string? company, string? gstin, string? city, Guid? brokerId, AccountStatus status, bool whatsApp, string? language, bool dailyRate) => new()
    {
        Phone = phone, Roles = roles, Name = Clean(name), Company = Clean(company), Gstin = Gstin.Normalize(gstin),
        City = Clean(city), BrokerId = brokerId, Status = status, WhatsApp = whatsApp, DailyRate = dailyRate,
        Language = WhatsAppText.Languages.Contains(language) ? language! : "en",
    };

    /// <summary>
    /// The company the signed-in person is working as. One mobile number can belong to several companies, and the app
    /// says which one it means (SessionAuthHandler). Without a valid choice it is the one that runs a business, then an approved one.
    /// </summary>
    public static User? Self(Store s, ClaimsPrincipal who) => Self(s, PhoneOf(who), who.FindFirstValue("company"));

    public static User? Self(Store s, string phone, string? chosen = null)
    {
        var mine = s.Users.Where(u => u.Phone == phone).ToList();
        return mine.Find(u => u.Id.ToString() == chosen)
            ?? mine.OrderByDescending(u => u.Is(Role.SuperAdmin) || u.Is(Role.Partner) || u.Is(Role.Broker)).ThenByDescending(u => u.Status == AccountStatus.Approved).FirstOrDefault();
    }

    // The signed-in user, only if approved. Everything past registration goes through this.
    // A partner comes back as the owner they work with, so every rule treats the two alike. Admin.cs asks for the real person instead.
    public static User? Actor(Store s, ClaimsPrincipal who)
    {
        var user = Self(s, who) is { Status: AccountStatus.Approved } me ? me : null;
        return user is not null && user.Is(Role.Partner) ? s.Users.Find(u => u.Id == user.BrokerId && u.Status == AccountStatus.Approved) : user;
    }

    public static bool Manages(User me, User other) =>
        (other.BrokerId == me.Id && !other.Is(Role.Partner)) || (me.Is(Role.SuperAdmin) && other.Is(Role.Broker) && other.Id != me.Id);

    public static User? PartyFor(Store s, User broker, Guid? id, Role role) =>
        s.Users.Find(u => u.Id == id && u.BrokerId == broker.Id && u.Is(role) && u.Status == AccountStatus.Approved);

    /// <summary>One of this broker's own suppliers or buyers.</summary>
    public static User? Party(Store s, User broker, Guid id) => s.Users.Find(u => u.Id == id && u.BrokerId == broker.Id && (u.Is(Role.Supplier) || u.Is(Role.Buyer)));

    public static MeView Me(Store s, string phone, User? u)
    {
        if (u is null) return new MeView(phone, "new", [], null, null, null, null, null, null, null, false, null, false, null, null, [], null);
        var companies = s.Users.Where(x => x.Phone == phone).Select(x => new CompanyView(x.Id, x.Is(Role.Partner) ? x.Name : x.Company, x.Id == u.Id)).ToList();
        var broker = s.Users.Find(b => b.Id == u.BrokerId);
        // The business they run: their own, or the owner's for a partner.
        var runs = u.Is(Role.Broker) ? u : u.Is(Role.Partner) ? broker : null;
        IEnumerable<string> roles = u.Is(Role.Partner) ? [Text(Role.Partner), Text(Role.Broker)] : u.Roles.Select(r => Text(r));
        return new MeView(phone, Text(u.Status), roles, u.Name, u.Company, u.City, u.Gstin, runs is null ? broker?.Name : null, runs?.BrokerCode, runs is null ? null : Text(runs.DealMode), u.WhatsApp, u.Language, u.DailyRate, u.RejectReason,
            runs is null ? null : runs.BrokeragePerKg ?? s.Settings.BrokeragePerKg, companies.Count > 1 ? companies : [], runs?.Letterhead);
    }

    /// <summary>One company can sell and buy. It is one record, because a GST number is one company.</summary>
    public static string RoleOf(User u) => u.Is(Role.Supplier) && u.Is(Role.Buyer) ? "both" : Text(u.Roles[0]);
    public static List<Role>? PartyRoles(string? value) => value switch { "supplier" => [Role.Supplier], "buyer" => [Role.Buyer], "both" => [Role.Supplier, Role.Buyer], _ => null };

    public static PartyView PartyOf(User u) => new(u.Id, RoleOf(u), Text(u.Status), u.Name, u.Company, u.City, u.Gstin, u.Phone, u.CreatedAt, u.WhatsApp, u.Language, u.DailyRate, u.Earlier);

    public static BrokerOfferView ForBroker(Store s, Offer o)
    {
        var supplier = s.Users.Find(u => u.Id == o.SupplierId);
        return new(o.Id, o.SupplierId, supplier?.Company, supplier?.City, o.Grade.View(), o.QuantityKg, s.BookedKg(o), o.AskingPricePerKg, o.NegotiatedPricePerKg, o.Note, o.Open, o.CreatedAt, o.Certificate, o.ContactName);
    }

    /// <summary>A lot or an inquiry needs a company or, until that is known, the name of whoever it came through.</summary>
    public static string? ContactError(string? contactName, Guid? partyId, string side) =>
        contactName?.Length > 100 ? "Keep the lead contact name under 100 characters."
        : partyId is null && string.IsNullOrWhiteSpace(contactName) ? $"Enter a lead contact name, or choose a {side}." : null;

    public static SupplierOfferView ForSupplier(Store s, Offer o) => new(o.Id, o.Grade.View(), o.QuantityKg, s.BookedKg(o), o.AskingPricePerKg, o.Note, o.Open, o.CreatedAt);

    public static BrokerInquiryView InquiryForBroker(Store s, Inquiry i)
    {
        var buyer = s.Users.Find(u => u.Id == i.BuyerId);
        return new(i.Id, i.BuyerId, buyer?.Company, buyer?.City, i.Grade.View(), i.QuantityKg, s.BookedKg(i), i.Note, i.Open, i.CreatedAt, i.BuyerPricePerKg, i.ContactName);
    }

    public static BuyerInquiryView InquiryForBuyer(Store s, Inquiry i) => new(i.Id, i.Grade.View(), i.QuantityKg, s.BookedKg(i), i.Note, i.Open, i.CreatedAt);

    public static string? CompanyError(Store s, string? name, string? company, string? gstin, string? city, Guid? except)
    {
        if (Clean(name) == "") return "Enter the contact person's name.";
        if (Clean(company) == "") return "Enter the company name.";
        if (Clean(city) == "") return "Enter the city.";
        if (new[] { name, company, city }.Any(x => x!.Length > 100)) return "Keep each field under 100 characters.";
        var number = Gstin.Normalize(gstin);
        if (!Gstin.IsValid(number)) return "That GST number isn't valid. Check all 15 characters.";
        // Does not say who holds it: that would reveal another broker's client.
        return s.Users.Exists(u => u.Gstin == number && u.Id != except && u.Status != AccountStatus.Deleted) ? "This GST number is already registered." : null;
    }

    public static string? QuantityError(long kg) => kg is < 1 or > 10_000_000 ? "Enter a quantity between 1 kg and 10,000 tons." : null;
    public static bool ValidPrice(decimal price) => price is > 0 and <= 100_000 && decimal.Round(price, 2) == price;

    public static string NewBrokerCode(Store s) => NewCode(6, code => s.Users.Exists(u => u.BrokerCode == code));

    public static string NewCode(int length, Func<string, bool> taken)
    {
        const string letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I/L
        string code;
        do code = System.Security.Cryptography.RandomNumberGenerator.GetString(letters, length);
        while (taken(code));
        return code;
    }

    /// <summary>When a lot or inquiry closes, matches still being worked on end. Booked ones stand.</summary>
    public static void CancelUnbooked(Store s, Func<Match, bool> which)
    {
        foreach (var m in s.Matches.Where(which).Where(m => m.Status is MatchStatus.Matched or MatchStatus.SampleSent or MatchStatus.Approved))
        {
            m.Status = MatchStatus.Cancelled;
            Notify.Ended(s, m, wasBooked: false);
        }
    }

    public static Role? ParseRole(string? value, params Role[] allowed) =>
        allowed.Cast<Role?>().FirstOrDefault(r => Text(r!.Value) == value);

    public static string Text(Enum value) => value.ToString().ToLowerInvariant();
    public static string Clean(string? value) => (value ?? "").Trim();
    public static string? NullIfEmpty(string? value) => Clean(value) is { Length: > 0 } text ? text : null;
    public static string PhoneOf(ClaimsPrincipal who) => who.FindFirstValue("phone")!;

    public static string? Phone(string? value)
    {
        var digits = Regex.Replace(value ?? "", @"[\s-]", "");
        if (digits.StartsWith("+91")) digits = digits[3..];
        return Regex.IsMatch(digits, "^[6-9][0-9]{9}$") ? digits : null;
    }

    public static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);
    public static IResult Forbidden() => Problem("Your account can't do that.", 403);
    public static IResult NotFound() => Problem("Not found.", 404);
}
