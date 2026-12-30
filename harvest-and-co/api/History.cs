using System.Text.Json;
using System.Text.Json.Nodes;

namespace IsabgolBroker.Api;

/// <summary>
/// One field of a lot, inquiry, sample or match (with its quote, deal and payments) that changed. The record itself
/// holds what is true now, so together they give every value there ever was, for example:
///   select data->>'At', data->>'From', data->>'To' from changes where data->>'Field' = 'AskingPricePerKg';
/// Never shortened: later analysis of how suppliers and buyers bargain rests on it.
/// </summary>
public class Change
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public DateTimeOffset At { get; init; } = DateTimeOffset.UtcNow;
    public required Guid BrokerId { get; init; }

    /// <summary>Who was signed in. Null for an answer that came by WhatsApp.</summary>
    public string? By { get; init; }
    public required string Kind { get; init; }
    public required Guid RecordId { get; init; }

    /// <summary>"AskingPricePerKg", or inside a part of the record: "Grade.Purity", "Deal.DeliveredOn".</summary>
    public required string Field { get; init; }
    public JsonNode? From { get; init; }
    public JsonNode? To { get; init; }
}

public static class History
{
    /// <summary>Set for each request, so a change knows who made it.</summary>
    public static readonly AsyncLocal<string?> Person = new();

    public static Dictionary<Guid, string> Snapshot(Data d) => Records(d).ToDictionary(r => r.Id, r => Json(r.Record));

    /// <summary>Compares every record with how it was, and writes down each field that differs. A new record is its own first entry.</summary>
    public static Dictionary<Guid, string> Record(Data d, Dictionary<Guid, string> before)
    {
        var now = new Dictionary<Guid, string>();
        foreach (var (kind, id, broker, record) in Records(d))
        {
            var json = now[id] = Json(record);
            if (!before.TryGetValue(id, out var old) || old == json) continue;
            foreach (var (field, from, to) in Differences("", JsonNode.Parse(old), JsonNode.Parse(json)))
                d.Changes.Add(new Change { BrokerId = broker, By = Person.Value, Kind = kind, RecordId = id, Field = field, From = from?.DeepClone(), To = to?.DeepClone() });
        }
        return now;
    }

    /// <summary>Prices only, oldest first, with the field named as the app names it.</summary>
    public static IEnumerable<PriceChangeView> Prices(Data d, Guid broker, Guid id) => d.Changes
        .Where(c => c.RecordId == id && c.BrokerId == broker && c.Field.EndsWith("PricePerKg"))
        .Select(c => new PriceChangeView(c.At, c.By, string.Join('.', c.Field.Split('.').Select(JsonNamingPolicy.CamelCase.ConvertName)), c.From?.GetValue<decimal>(), c.To?.GetValue<decimal>()));

    static IEnumerable<(string Kind, Guid Id, Guid Broker, object Record)> Records(Data d)
    {
        var brokers = d.Offers.ToDictionary(o => o.Id, o => o.BrokerId);
        return d.Offers.Select(x => ("supply", x.Id, x.BrokerId, (object)x))
            .Concat(d.Inquiries.Select(x => ("demand", x.Id, x.BrokerId, (object)x)))
            .Concat(d.Samples.Select(x => ("sample", x.Id, brokers[x.OfferId], (object)x)))
            .Concat(d.Matches.Select(x => ("match", x.Id, x.BrokerId, (object)x)));
    }

    static string Json(object record) => JsonSerializer.Serialize(record, record.GetType(), Store.Json);

    static IEnumerable<(string Field, JsonNode? From, JsonNode? To)> Differences(string field, JsonNode? from, JsonNode? to)
    {
        if (JsonNode.DeepEquals(from, to)) return [];
        // A quote or deal that is new is written field by field too, so each can be looked up by its name.
        if ((from ?? to) is not JsonObject || (to ?? from) is not JsonObject) return [(field, from, to)];
        var (a, b) = (from as JsonObject, to as JsonObject);
        return (a ?? []).Select(x => x.Key).Union((b ?? []).Select(x => x.Key))
            .SelectMany(key => Differences(field == "" ? key : $"{field}.{key}", a?[key], b?[key]));
    }
}
