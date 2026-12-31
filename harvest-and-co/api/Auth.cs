using System.Collections.Concurrent;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;

namespace IsabgolBroker.Api;

/// <summary>Sends the login code. WhatsAppCodeSender does it in real use.</summary>
public interface ICodeSender
{
    /// <summary>True only for the development sender: the code is returned to the app instead of being sent.</summary>
    bool ShowsCodeInApp { get; }
    Task<bool> SendAsync(string phone, string code);
}

public class DevelopmentCodeSender : ICodeSender
{
    public bool ShowsCodeInApp => true;
    public Task<bool> SendAsync(string phone, string code) => Task.FromResult(true);
}

/// <summary>
/// Until WhatsApp is connected: the code is only in the server's log, where the owner reads it and passes it on.
/// It is never returned to the app, because anyone could then log in with someone else's number.
/// </summary>
public class LogCodeSender(ILogger<LogCodeSender> log) : ICodeSender
{
    public bool ShowsCodeInApp => false;
    public Task<bool> SendAsync(string phone, string code)
    {
        log.LogWarning("LOGIN CODE for the number ending in {End}: {Code}", phone[^4..], code);
        return Task.FromResult(true);
    }
}

public class OtpService
{
    class Entry
    {
        public byte[] Hash = [];
        public DateTimeOffset ExpiresAt;
        public int WrongTries;
        public List<DateTimeOffset> SentAt = [];
    }

    const int MaxWrongTries = 5, MaxSends = 5;
    static readonly TimeSpan Life = TimeSpan.FromMinutes(5), SendWindow = TimeSpan.FromMinutes(15);
    readonly ConcurrentDictionary<string, Entry> _entries = new();

    /// <summary>Returns null when this number has asked for too many codes.</summary>
    public string? Issue(string phone)
    {
        var entry = _entries.GetOrAdd(phone, _ => new Entry());
        lock (entry)
        {
            var now = DateTimeOffset.UtcNow;
            entry.SentAt.RemoveAll(t => now - t > SendWindow);
            if (entry.SentAt.Count >= MaxSends) return null;
            entry.SentAt.Add(now);
            var code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
            entry.Hash = Tokens.HashBytes(phone + code);
            entry.ExpiresAt = now + Life;
            entry.WrongTries = 0;
            return code;
        }
    }

    public bool Verify(string phone, string code)
    {
        if (!_entries.TryGetValue(phone, out var entry)) return false;
        lock (entry)
        {
            if (entry.Hash.Length == 0 || DateTimeOffset.UtcNow > entry.ExpiresAt) return false;
            if (CryptographicOperations.FixedTimeEquals(entry.Hash, Tokens.HashBytes(phone + code)))
            {
                entry.Hash = []; // a code works once
                return true;
            }
            if (++entry.WrongTries >= MaxWrongTries) entry.Hash = [];
            return false;
        }
    }
}

public static class Tokens
{
    public static byte[] HashBytes(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
    public static string Hash(string value) => Convert.ToHexString(HashBytes(value));
    public static string New() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
}

/// <summary>Bearer tokens looked up on every request, so sign-out takes effect at once.</summary>
public class SessionAuthHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger,
    UrlEncoder encoder, Store store) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string Name = "Session";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        var header = Request.Headers.Authorization.ToString();
        if (!header.StartsWith("Bearer ")) return Task.FromResult(AuthenticateResult.NoResult());
        var hash = Tokens.Hash(header["Bearer ".Length..]);
        var session = store.Read(s => s.Sessions.Find(x => x.TokenHash == hash));
        if (session is null || session.ExpiresAt < DateTimeOffset.UtcNow)
            return Task.FromResult(AuthenticateResult.Fail("Session ended"));
        var identity = new ClaimsIdentity([new("phone", session.Phone), new("session", hash)], Name);
        // Only a wish: Helpers.Self accepts it only if that company has this mobile number.
        if (Guid.TryParse(Request.Headers["X-Company"], out var company)) identity.AddClaim(new("company", company.ToString()));
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Name)));
    }
}
