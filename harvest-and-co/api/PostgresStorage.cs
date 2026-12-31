using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace IsabgolBroker.Api;

/// <summary>
/// One table per kind of record, each row holding the record as JSON that SQL can query, for example:
///   select data->>'Company', data->>'City' from users where data->>'Status' = 'Approved';
/// Each save writes only the rows that changed, in one transaction.
/// </summary>
public class PostgresStorage : IStorage
{
    record Table(string Name, Func<Data, IEnumerable<(string Key, object Record)>> Rows, Action<Data, string> Add);

    static Table Of<T>(string name, Func<Data, List<T>> list, Func<T, string> key) where T : class =>
        new(name, d => list(d).Select(x => (key(x), (object)x)), (d, json) => list(d).Add(JsonSerializer.Deserialize<T>(json, Store.Json)!));

    static readonly Table[] Tables =
    [
        Of("users", d => d.Users, x => x.Id.ToString()),
        Of("offers", d => d.Offers, x => x.Id.ToString()),
        Of("inquiries", d => d.Inquiries, x => x.Id.ToString()),
        Of("samples", d => d.Samples, x => x.Id.ToString()),
        Of("matches", d => d.Matches, x => x.Id.ToString()),
        Of("messages", d => d.Messages, x => x.Id.ToString()),
        Of("rate_sources", d => d.RateSources, x => x.Id.ToString()),
        Of("rate_reports", d => d.RateReports, x => x.Id.ToString()),
        Of("rate_cards", d => d.RateCards, x => $"{x.BrokerId}:{x.Date:yyyy-MM-dd}"),
        Of("sessions", d => d.Sessions, x => x.TokenHash),
        Of("log", d => d.Log, x => x.Id.ToString()),
        Of("settings", d => d.Settings, _ => "app"),
        Of("changes", d => d.Changes, x => x.Id.ToString()),
    ];

    static string Create(IEnumerable<Table> tables) => string.Join("\n", tables.Select(t => $"create table {t.Name} (id text primary key, seq bigint generated always as identity, data jsonb not null, updated_at timestamptz not null default now());"));

    /// <summary>Steps are only ever added to the end. Each runs once.</summary>
    static readonly string[] Migrations =
    [
        Create(Tables[..10])
        + """

          create table server (only_row boolean primary key default true check (only_row), owner uuid, jobs jsonb not null default '{}');
          insert into server default values;
          -- A second line of defence behind the checks in code.
          create unique index users_phone on users ((data->>'Phone'));
          create unique index users_gstin on users ((data->>'Gstin')) where data->>'Gstin' <> '' and data->>'Status' <> 'Deleted';
          create unique index users_broker_code on users ((data->>'BrokerCode')) where data->>'BrokerCode' is not null;
          create unique index samples_offer on samples ((data->>'OfferId'));
          create index matches_offer on matches ((data->>'OfferId'));
          """,
        Create(Tables[10..12]),
        // One person can run several companies, so only the GST number is unique.
        "drop index users_phone; create index users_phone on users ((data->>'Phone'));",
        Create(Tables[12..13]) + " create index changes_record on changes ((data->>'RecordId')); create index changes_field on changes ((data->>'Field'));",
    ];

    readonly NpgsqlDataSource _source;
    readonly Action _onReplaced;
    readonly Guid _me = Guid.NewGuid();
    Dictionary<(string Table, string Key), string> _saved = [];
    string _savedJobs = "";

    /// <param name="onReplaced">Called when a newer copy of the server has taken over the data.</param>
    public PostgresStorage(string connectionString, Action onReplaced)
    {
        _source = NpgsqlDataSource.Create(Connection(connectionString));
        _onReplaced = onReplaced;
        Migrate();
        // From here on, any older copy of the server is refused when it tries to save.
        Run("update server set owner = $1", _me);
    }

    /// <summary>Takes the postgres:// address that hosts such as Neon and Render show, or Npgsql's own form.</summary>
    static string Connection(string text)
    {
        text = text.Trim();
        var isAddress = text.StartsWith("postgres://") || text.StartsWith("postgresql://");
        var made = isAddress ? new NpgsqlConnectionStringBuilder() : new NpgsqlConnectionStringBuilder(text);
        if (isAddress)
        {
            var address = new Uri(text);
            var person = address.UserInfo.Split(':', 2);
            // Neon's pooler doesn't keep a session, which Npgsql's own pool counts on.
            made.Host = address.Host.EndsWith(".neon.tech") ? address.Host.Replace("-pooler.", ".") : address.Host;
            if (address.Port > 0) made.Port = address.Port;
            made.Database = Uri.UnescapeDataString(address.AbsolutePath.Trim('/'));
            made.Username = Uri.UnescapeDataString(person[0]);
            made.Password = Uri.UnescapeDataString(person.ElementAtOrDefault(1) ?? "");
            if (address.Query.Contains("sslmode=")) made.SslMode = SslMode.VerifyFull;
        }
        // A database that sleeps when idle drops its connections after 5 minutes. Let go of them before that.
        made.ConnectionIdleLifetime = 60;
        return made.ConnectionString;
    }

    void Migrate()
    {
        using var connection = _source.OpenConnection();
        using var transaction = connection.BeginTransaction();
        Execute(connection, "select pg_advisory_xact_lock(712026)");
        Execute(connection, "create table if not exists migrations (step int primary key, applied_at timestamptz not null default now())");
        using var count = new NpgsqlCommand("select count(*) from migrations", connection);
        var done = Convert.ToInt32(count.ExecuteScalar());
        if (done > Migrations.Length) throw new InvalidOperationException("This database was made by a newer version of the server.");
        for (var i = done; i < Migrations.Length; i++)
        {
            Execute(connection, Migrations[i]);
            Execute(connection, $"insert into migrations (step) values ({i + 1})");
        }
        transaction.Commit();
    }

    public Data Load()
    {
        var data = new Data();
        using var connection = _source.OpenConnection();
        using var transaction = connection.BeginTransaction(System.Data.IsolationLevel.RepeatableRead);
        foreach (var table in Tables)
        {
            using var rows = new NpgsqlCommand($"select data::text from {table.Name} order by seq", connection).ExecuteReader();
            while (rows.Read()) table.Add(data, rows.GetString(0));
        }
        using var jobs = new NpgsqlCommand("select jobs::text from server", connection);
        data.Jobs = JsonSerializer.Deserialize<DailyJobs>((string)jobs.ExecuteScalar()!, Store.Json)!;
        _saved = Snapshot(data);
        _savedJobs = JsonSerializer.Serialize(data.Jobs, Store.Json);
        return data;
    }

    static Dictionary<(string, string), string> Snapshot(Data data) => Tables
        .SelectMany(t => t.Rows(data).Select(r => (Id: (t.Name, r.Key), Json: JsonSerializer.Serialize(r.Record, r.Record.GetType(), Store.Json))))
        .ToDictionary(x => x.Id, x => x.Json);

    public void Save(Data data)
    {
        var now = Snapshot(data);
        var jobs = JsonSerializer.Serialize(data.Jobs, Store.Json);
        var changed = now.Where(x => !_saved.TryGetValue(x.Key, out var old) || old != x.Value).ToList();
        var gone = _saved.Keys.Where(k => !now.ContainsKey(k)).ToList();
        if (changed.Count == 0 && gone.Count == 0 && jobs == _savedJobs) return;

        using (var connection = _source.OpenConnection())
        using (var transaction = connection.BeginTransaction())
        {
            // Locks the row, so two servers can never save at the same moment.
            using var claim = new NpgsqlCommand("update server set jobs = $2 where owner = $1", connection) { Parameters = { new() { Value = _me }, Jsonb(jobs) } };
            if (claim.ExecuteNonQuery() != 1)
            {
                _onReplaced();
                throw new InvalidOperationException("A newer copy of the server has taken over. This one is stopping.");
            }
            using var batch = new NpgsqlBatch(connection);
            // Deletes first: a record that replaces another may reuse its phone or GST number.
            foreach (var (table, key) in gone)
                batch.BatchCommands.Add(new NpgsqlBatchCommand($"delete from {table} where id = $1") { Parameters = { new() { Value = key } } });
            foreach (var ((table, key), json) in changed)
                batch.BatchCommands.Add(new NpgsqlBatchCommand($"insert into {table} (id, data) values ($1, $2) on conflict (id) do update set data = excluded.data, updated_at = now()")
                {
                    Parameters = { new() { Value = key }, Jsonb(json) },
                });
            if (batch.BatchCommands.Count > 0) batch.ExecuteNonQuery();
            transaction.Commit();
        }
        _saved = now;
        _savedJobs = jobs;
    }

    static NpgsqlParameter Jsonb(string json) => new() { Value = json, NpgsqlDbType = NpgsqlDbType.Jsonb };

    static void Execute(NpgsqlConnection connection, string sql) { using var command = new NpgsqlCommand(sql, connection); command.ExecuteNonQuery(); }
    void Run(string sql, object value) { using var command = _source.CreateCommand(sql); command.Parameters.Add(new() { Value = value }); command.ExecuteNonQuery(); }
}
