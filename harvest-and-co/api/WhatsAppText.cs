using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace IsabgolBroker.Api;

/// <summary>
/// Every WhatsApp text, in English, Gujarati and Hindi, read from whatsapp.json. Meta must approve each template
/// before it can be sent, so after changing a template's wording submit it again (see README).
/// </summary>
public static class WhatsAppText
{
    public record Template(string[] Vars, string[] Buttons, string En, string Gu, string Hi)
    {
        public string Body(string language) => language switch { "gu" => Gu, "hi" => Hi, _ => En };
    }
    record Texts(string En, string Gu, string Hi)
    {
        public string In(string language) => language switch { "gu" => Gu, "hi" => Hi, _ => En };
    }
    record Everything(Dictionary<string, Template> Templates, Dictionary<string, Texts> Buttons, Dictionary<string, Texts> Replies, Dictionary<string, Texts> Words);

    public static readonly string[] Languages = ["en", "gu", "hi"];
    static readonly Everything All = Load();

    static Everything Load()
    {
        using var file = typeof(WhatsAppText).Assembly.GetManifestResourceStream("whatsapp.json")!;
        return JsonSerializer.Deserialize<Everything>(file, JsonSerializerOptions.Web)!;
    }

    public static IReadOnlyDictionary<string, Template> Templates => All.Templates;
    public static string Button(string key, string language) => All.Buttons[key].In(language);
    public static string Reply(string key, string language) => All.Replies[key].In(language);

    public static string Render(string template, string language, string[] values) =>
        Regex.Replace(All.Templates[template].Body(language), @"\{\{(\d+)\}\}", m => values[int.Parse(m.Groups[1].Value) - 1]);

    // ---------- Values, in the reader's language ----------

    static string Word(string key, string language) => All.Words[key].In(language);
    static readonly CultureInfo India = CultureInfo.GetCultureInfo("en-IN");
    public static string Rupees(decimal value) => "₹" + value.ToString(value == decimal.Truncate(value) ? "N0" : "N2", India);
    public static string Day(DateOnly date) => date.ToString("d MMM", CultureInfo.InvariantCulture);
    public static string Time(DateTimeOffset time) => time.ToOffset(TimeSpan.FromMinutes(330)).ToString("d MMM, h:mm tt", CultureInfo.InvariantCulture);
    public static string NotGiven(string language) => Word("notgiven", language);

    public static string Quantity(long kg, string language) => kg < 1000
        ? $"{kg} {Word("kg", language)}"
        : $"{(kg / 1000m).ToString("#,0.###", India)} {Word(kg == 1000 ? "ton" : "tons", language)}";

    public static string Name(Grade grade, string language) =>
        Word(Helpers.Text(grade.Product), language) + (grade.Purity is { } p ? $" {p:0.#}%" : "") + (grade.Mesh is { } m ? $" ({m} {Word("mesh", language)})" : "");

    /// <summary>"Husk 98% ₹515-528", or "Seed ₹140 (estimate)".</summary>
    public static string Rate(RateLine l, string language) => $"{Name(l.Grade, language)} {Rupees(l.Low)}"
        + (l.High > l.Low ? "-" + Rupees(l.High)[1..] : "") + (l.Sources == 0 ? $" ({Word("estimate", language)})" : "");

    public static string Price(decimal price, decimal brokerage, string language) =>
        Rupees(price) + (brokerage > 0 ? $" + {Rupees(brokerage)} {Word("brokerage", language)}" : "");
}
