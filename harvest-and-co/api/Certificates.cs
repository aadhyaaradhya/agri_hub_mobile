using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

public record CertificateRequest(string? BatchNo, string? Manufacturer, string? TestedBy, string? ReportNo, string? TestedOn, string? MfgMonth,
    string? ExpMonth, long BatchKg, string? Method, Dictionary<string, string?>? Results);
public record LetterheadRequest(string? Company, string? Address, string? Phone, string? Email, string? Gstin);

/// <summary>
/// Lab results of one lot, copied from a report. Only the broker sees them here: they name the manufacturer.
/// The buyer gets a PDF, made on the phone. The tests and limits are in mobile/src/coa.ts; the keys must match.
/// </summary>
public static class Certificates
{
    enum Kind { Words, Max, MaxPercent, Min, MinPercent }
    static readonly Dictionary<string, (string Name, Kind Kind)> Tests = new()
    {
        ["appearance"] = ("Appearance", Kind.Words), ["identification"] = ("Identification (microscope)", Kind.Words), ["purity"] = ("Purity", Kind.MinPercent),
        ["totalAsh"] = ("Total ash", Kind.MaxPercent), ["acidAsh"] = ("Acid insoluble ash", Kind.MaxPercent), ["moisture"] = ("Moisture", Kind.MaxPercent),
        ["extraneous"] = ("Light extraneous matter", Kind.MaxPercent), ["swell"] = ("Swell volume", Kind.Min), ["smell"] = ("Foreign smell or taste", Kind.Words),
        ["foreign"] = ("Foreign bodies (stones, glass, metals)", Kind.Words), ["insects"] = ("Insect fragments including mites", Kind.Max), ["eggs"] = ("Eggs, larvae or whole insects", Kind.Words),
        ["plateCount"] = ("Total aerobic plate count", Kind.Max), ["yeastMould"] = ("Total yeast and mould count", Kind.Max), ["ecoli"] = ("E. coli", Kind.Words),
        ["salmonella"] = ("Salmonella", Kind.Words), ["coliform"] = ("Coliform", Kind.Words), ["lead"] = ("Lead (Pb)", Kind.Max), ["arsenic"] = ("Arsenic (As)", Kind.Max),
        ["cadmium"] = ("Cadmium (Cd)", Kind.Max), ["mercury"] = ("Mercury (Hg)", Kind.Max), ["aflatoxinB1"] = ("Aflatoxin B1", Kind.Words), ["aflatoxins"] = ("Aflatoxins B1, B2, G1, G2", Kind.Words),
    };
    const string EnglishOnly = "Use English letters, because the certificate is in English.";

    static bool English(params string?[] texts) => texts.All(t => t is null || t.All(c => c is >= ' ' and <= '~'));
    static bool IsMonth(string? m) => m is null || DateOnly.TryParseExact(m + "-01", "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    static bool GoodResult(Kind kind, string? value)
    {
        if (value is null) return false;
        if (kind == Kind.Words) return value is "pass" or "fail";
        if (!Regex.IsMatch(value, kind is Kind.Max or Kind.MaxPercent ? @"\A<?[0-9]{1,9}(\.[0-9]{1,3})?\z" : @"\A[0-9]{1,9}(\.[0-9]{1,3})?\z")) return false;
        return kind is not (Kind.MaxPercent or Kind.MinPercent) || decimal.Parse(value.TrimStart('<'), CultureInfo.InvariantCulture) <= 100;
    }

    static string? Read(CertificateRequest c, Grade grade, out Certificate? certificate)
    {
        certificate = null;
        if (grade.Product != Product.Husk) return "The certificate is for husk only for now.";
        if (Clean(c.BatchNo) == "") return "Enter the batch number.";
        if (Clean(c.Manufacturer) == "") return "Enter the manufacturer's name.";
        if (Clean(c.Method) == "") return "Enter the test method.";
        if (c.BatchNo!.Length > 40 || c.Manufacturer!.Length > 100 || c.TestedBy?.Length > 100 || c.ReportNo?.Length > 40 || c.Method!.Length > 20) return "One of the names or numbers is too long.";
        if (!English(c.BatchNo, c.Manufacturer, c.TestedBy, c.ReportNo, c.Method)) return EnglishOnly;
        if (!DateOnly.TryParseExact(c.TestedOn, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var testedOn)) return "Enter the test date.";
        if (testedOn > Deals.Today()) return "The test date can't be in the future.";
        if (!IsMonth(c.MfgMonth) || !IsMonth(c.ExpMonth)) return "Enter the month and year.";
        if (c.MfgMonth is not null && c.ExpMonth is not null && string.CompareOrdinal(c.ExpMonth, c.MfgMonth) < 0) return "The expiry month is before the manufacturing month.";
        if (QuantityError(c.BatchKg) is { } error) return error;
        if (c.Results is not { Count: > 0 }) return "Enter at least one result.";
        foreach (var (key, value) in c.Results)
            if (!Tests.TryGetValue(key, out var test) || !GoodResult(test.Kind, value)) return $"Check the result for {test.Name ?? "one of the tests"}.";
        certificate = new Certificate(Clean(c.BatchNo), Clean(c.Manufacturer), NullIfEmpty(c.TestedBy), NullIfEmpty(c.ReportNo), testedOn, c.MfgMonth, c.ExpMonth, c.BatchKg, Clean(c.Method),
            c.Results.ToDictionary(r => r.Key, r => r.Value!));
        return null;
    }

    public static void MapCertificates(this RouteGroupBuilder api)
    {
        // Also for a closed lot: a buyer may ask for the papers after everything is sold.
        api.MapPut("/offers/{id:guid}/certificate", (Guid id, CertificateRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id) is not { } offer) return NotFound();
            if (Read(body, offer.Grade, out var certificate) is { } error) return Problem(error);
            offer.Certificate = certificate;
            return Results.Ok(ForBroker(s, offer));
        }));

        api.MapDelete("/offers/{id:guid}/certificate", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id) is not { Certificate: not null } offer) return NotFound();
            offer.Certificate = null;
            return Results.NoContent();
        }));

        api.MapPut("/letterhead", (LetterheadRequest h, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (Clean(h.Company) == "") return Problem("Enter the company name.");
            if (h.Company!.Length > 100 || h.Address?.Length > 200 || h.Phone?.Length > 40 || h.Email?.Length > 100 || h.Gstin?.Length > 15) return Problem("One of these is too long.");
            if (!English(h.Company, h.Address, h.Phone, h.Email, h.Gstin)) return Problem(EnglishOnly);
            me.Letterhead = new Letterhead(Clean(h.Company), Clean(h.Address), Clean(h.Phone), Clean(h.Email), Clean(h.Gstin));
            return Results.NoContent();
        }));
    }
}
