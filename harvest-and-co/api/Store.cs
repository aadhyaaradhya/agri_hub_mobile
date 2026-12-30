using System.Text.Json;
using System.Text.Json.Serialization;

namespace IsabgolBroker.Api;

/// <summary>Everything the app remembers.</summary>
public class Data
{
    public List<User> Users { get; set; } = [];
    public List<Offer> Offers { get; set; } = [];
    public List<Inquiry> Inquiries { get; set; } = [];
    public List<Sample> Samples { get; set; } = [];
    public List<Match> Matches { get; set; } = [];
    public List<Message> Messages { get; set; } = [];
    public List<RateSource> RateSources { get; set; } = [];
    public List<RateReport> RateReports { get; set; } = [];
    public List<RateCard> RateCards { get; set; } = [];
    public List<Session> Sessions { get; set; } = [];
    public List<LogEntry> Log { get; set; } = [];
    public List<Change> Changes { get; set; } = [];
    /// <summary>Always one.</summary>
    public List<AppSettings> Settings { get; set; } = [];
    public DailyJobs Jobs { get; set; } = new();
}

/// <summary>When the once-a-day jobs last ran, so a restart doesn't repeat them.</summary>
public class DailyJobs
{
    public DateOnly? RemindedOn { get; set; }
    public DateOnly? RatesAskedOn { get; set; }
}

/// <summary>Keeps the data between restarts. Save is all or nothing.</summary>
public interface IStorage
{
    Data Load();
    void Save(Data data);
}

/// <summary>
/// The data in memory, saved on every change. One server works on it at a time, which is plenty for this app
/// and lets every rule check and change happen under one lock.
/// If anything fails, the memory is loaded again from storage, so it never holds a change that wasn't saved.
/// </summary>
public class Store(IStorage storage)
{
    readonly Lock _gate = new();
    Data _data = storage.Load();
    Dictionary<Guid, string>? _seen;

    public Store(string path) : this(new FileStorage(path)) { }

    public List<User> Users => _data.Users;
    public List<Offer> Offers => _data.Offers;
    public List<Inquiry> Inquiries => _data.Inquiries;
    public List<Sample> Samples => _data.Samples;
    public List<Match> Matches => _data.Matches;
    public List<Message> Messages => _data.Messages;
    public List<RateSource> RateSources => _data.RateSources;
    public List<RateReport> RateReports => _data.RateReports;
    public List<RateCard> RateCards => _data.RateCards;
    public List<Session> Sessions => _data.Sessions;
    public DailyJobs Jobs => _data.Jobs;
    public List<LogEntry> Log => _data.Log;
    public IEnumerable<PriceChangeView> PriceHistory(User broker, Guid id) => History.Prices(_data, broker.Id, id);
    public AppSettings Settings { get { if (_data.Settings.Count == 0) _data.Settings.Add(new()); return _data.Settings[0]; } }

    public long BookedKg(Offer o) => Matches.Where(m => m.OfferId == o.Id && m.Status == MatchStatus.Booked).Sum(m => m.QuantityKg);
    public long BookedKg(Inquiry i) => Matches.Where(m => m.InquiryId == i.Id && m.Status == MatchStatus.Booked).Sum(m => m.QuantityKg);
    public long LeftKg(Offer o) => o.QuantityKg - BookedKg(o);
    public long LeftKg(Inquiry i) => i.QuantityKg - BookedKg(i);

    /// <summary>Don't keep what you read for a later Write: look it up again there by id.</summary>
    public T Read<T>(Func<Store, T> query) { lock (_gate) return query(this); }

    /// <summary>Checks and changes happen under one lock, so two requests cannot interleave.</summary>
    public T Write<T>(Func<Store, T> change)
    {
        lock (_gate)
        {
            try
            {
                _seen ??= History.Snapshot(_data);
                var result = change(this);
                _seen = History.Record(_data, _seen);
                storage.Save(_data);
                return result;
            }
            catch
            {
                _data = storage.Load();
                _seen = null;
                throw;
            }
        }
    }

    public static readonly JsonSerializerOptions Json = new() { Converters = { new JsonStringEnumConverter() } };
}

/// <summary>For trying the app on a laptop without a database. Development only.</summary>
public class FileStorage(string path) : IStorage
{
    readonly string _path = Path.GetFullPath(path);

    public Data Load() => File.Exists(_path) ? JsonSerializer.Deserialize<Data>(File.ReadAllText(_path), Store.Json)! : new Data();

    public void Save(Data data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
        File.WriteAllText(_path + ".tmp", JsonSerializer.Serialize(data, Store.Json));
        File.Move(_path + ".tmp", _path, overwrite: true);
    }
}
