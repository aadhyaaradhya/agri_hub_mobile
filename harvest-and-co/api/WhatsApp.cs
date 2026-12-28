using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

/// <summary>From your Meta business account. Keep the token and secret out of source control.</summary>
public class WhatsAppOptions
{
    public string PhoneNumberId { get; set; } = "";
    public string BusinessAccountId { get; set; } = "";
    public string AccessToken { get; set; } = "";
    public string AppSecret { get; set; } = "";
    public string VerifyToken { get; set; } = "";
    public string ApiVersion { get; set; } = "v25.0";
    public string BaseUrl { get; set; } = "https://graph.facebook.com";

    /// <summary>Where people install the app. Sent to anyone who writes to the business number.</summary>
    public string AppLink { get; set; } = "";
    public bool Connected => PhoneNumberId != "" && AccessToken != "" && AppSecret != "" && VerifyToken != "";
}

/// <summary>Talks to Meta's WhatsApp Cloud API.</summary>
public class WhatsAppClient(HttpClient http, IOptions<WhatsAppOptions> options, ILogger<WhatsAppClient> log)
{
    public record Outcome(string? Id, string? Error, bool TryAgain);
    readonly WhatsAppOptions _options = options.Value;

    public Task<Outcome> SendAsync(Message m)
    {
        var components = new List<object> { new { type = "body", parameters = m.Values.Select(v => new { type = "text", text = v }) } };
        components.AddRange(WhatsAppText.Templates[m.Template].Buttons.Select((key, i) => (object)new
        {
            type = "button", sub_type = "quick_reply", index = i.ToString(), parameters = new[] { new { type = "payload", payload = $"{m.Id}:{key}" } },
        }));
        return SendTemplateAsync(m.Phone, m.Template, m.Language, components);
    }

    public Task<Outcome> SendCodeAsync(string phone, string code) => SendTemplateAsync(phone, "login_code", "en",
    [
        new { type = "body", parameters = new[] { new { type = "text", text = code } } },
        new { type = "button", sub_type = "url", index = "0", parameters = new[] { new { type = "text", text = code } } },
    ]);

    Task<Outcome> SendTemplateAsync(string phone, string name, string language, IEnumerable<object> components) => PostAsync($"{_options.PhoneNumberId}/messages", new
    {
        messaging_product = "whatsapp", to = "91" + phone, type = "template", template = new { name, language = new { code = language }, components },
    });

    /// <summary>Plain text is allowed only as an answer, within 24 hours of the person writing to us.</summary>
    public Task<Outcome> ReplyAsync(string to, string text) => PostAsync($"{_options.PhoneNumberId}/messages", new
    {
        messaging_product = "whatsapp", to, type = "text", text = new { body = text },
    });

    async Task<Outcome> PostAsync(string path, object body)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"{_options.BaseUrl}/{_options.ApiVersion}/{path}") { Content = JsonContent.Create(body) };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.AccessToken);
            using var response = await http.SendAsync(request);
            var text = await response.Content.ReadAsStringAsync();
            if (response.IsSuccessStatusCode)
            {
                using var json = JsonDocument.Parse(text);
                var id = json.RootElement.TryGetProperty("messages", out var sent) ? sent[0].GetProperty("id").GetString() : null;
                return new Outcome(id, null, false);
            }
            var status = (int)response.StatusCode;
            log.LogWarning("WhatsApp refused {Path}: {Status} {Body}", path, status, text);
            return new Outcome(null, $"WhatsApp error {status}: {Reason(text)}", status is 429 or >= 500);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        {
            log.LogWarning(e, "WhatsApp could not be reached");
            return new Outcome(null, "WhatsApp could not be reached", true);
        }
    }

    static string Reason(string body)
    {
        try { return JsonDocument.Parse(body).RootElement.GetProperty("error").GetProperty("message").GetString() ?? "unknown"; }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { return "unknown"; }
    }

    /// <summary>dotnet run -- submit-templates. Sends every template to Meta for approval, in each language.</summary>
    public async Task SubmitTemplatesAsync()
    {
        if (_options.BusinessAccountId == "" || _options.AccessToken == "") throw new InvalidOperationException("Fill in WhatsApp:BusinessAccountId and WhatsApp:AccessToken first.");
        var path = $"{_options.BusinessAccountId}/message_templates";
        var login = await PostAsync(path, new
        {
            name = "login_code", language = "en", category = "AUTHENTICATION",
            components = new object[]
            {
                new { type = "BODY", add_security_recommendation = true }, new { type = "FOOTER", code_expiration_minutes = 5 },
                new { type = "BUTTONS", buttons = new[] { new { type = "OTP", otp_type = "COPY_CODE" } } },
            },
        });
        Console.WriteLine($"login_code: {login.Error ?? "submitted"}");
        foreach (var (name, template) in WhatsAppText.Templates)
            foreach (var language in WhatsAppText.Languages)
            {
                var components = new List<object> { new { type = "BODY", text = template.Body(language), example = new { body_text = new[] { template.Vars } } } };
                if (template.Buttons.Length > 0)
                    components.Add(new { type = "BUTTONS", buttons = template.Buttons.Select(b => new { type = "QUICK_REPLY", text = WhatsAppText.Button(b, language) }) });
                var result = await PostAsync(path, new { name, language, category = "UTILITY", components });
                Console.WriteLine($"{name} ({language}): {result.Error ?? "submitted"}");
            }
    }
}

public class WhatsAppCodeSender(WhatsAppClient client) : ICodeSender
{
    public bool ShowsCodeInApp => false;
    public async Task<bool> SendAsync(string phone, string code) => (await client.SendCodeAsync(phone, code)).Error is null;
}

/// <summary>Sends what is waiting, and queues the daily payment reminders at 10 in the morning, India time.</summary>
public class WhatsAppWorker(Store store, IServiceScopeFactory scopes, IOptions<WhatsAppOptions> options, ILogger<WhatsAppWorker> log) : BackgroundService
{
    const int MaxTries = 5;

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        do
        {
            try
            {
                QueueReminders();
                AskForRates();
                await SendWaitingAsync(stop);
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogError(e, "WhatsApp worker failed, will try again"); }
        } while (await timer.WaitForNextTickAsync(stop));
    }

    void QueueReminders()
    {
        var india = DateTime.UtcNow.AddMinutes(330);
        var today = DateOnly.FromDateTime(india);
        if (india.Hour < 10 || store.Read(s => s.Jobs.RemindedOn == today)) return;
        store.Write(s => { Notify.Remind(s, today); s.Jobs.RemindedOn = today; return true; });
    }

    /// <summary>At 9 in the morning, Monday to Saturday.</summary>
    void AskForRates()
    {
        var india = DateTime.UtcNow.AddMinutes(330);
        var today = DateOnly.FromDateTime(india);
        if (india.Hour < 9 || india.DayOfWeek == DayOfWeek.Sunday || store.Read(s => s.Jobs.RatesAskedOn == today)) return;
        store.Write(s =>
        {
            s.Jobs.RatesAskedOn = today;
            foreach (var broker in s.Users.Where(u => u.Is(Role.Broker) && u.Status == AccountStatus.Approved).ToList()) Rates.Ask(s, broker, today);
            return true;
        });
    }

    async Task SendWaitingAsync(CancellationToken stop)
    {
        var waiting = store.Read(s => s.Messages.Where(m => m.Status == MessageStatus.Queued && m.NextTryAt <= DateTimeOffset.UtcNow).Take(50).ToList());
        if (waiting.Count == 0) return;
        if (!options.Value.Connected)
        {
            var ids = waiting.Select(m => m.Id).ToHashSet();
            store.Write(s => { foreach (var m in s.Messages.Where(m => ids.Contains(m.Id))) m.Status = MessageStatus.Test; return true; });
            return;
        }
        using var scope = scopes.CreateScope();
        var client = scope.ServiceProvider.GetRequiredService<WhatsAppClient>();
        foreach (var next in waiting)
        {
            stop.ThrowIfCancellationRequested();
            var result = await client.SendAsync(next);
            store.Write(s =>
            {
                if (s.Messages.Find(x => x.Id == next.Id) is not { } m) return false; // deleted meanwhile
                m.Tries++;
                m.Error = result.Error;
                if (result.Error is null) { m.WhatsAppId = result.Id; m.Status = MessageStatus.Sent; }
                else if (result.TryAgain && m.Tries < MaxTries) m.NextTryAt = DateTimeOffset.UtcNow.AddSeconds(10 * Math.Pow(4, m.Tries - 1));
                else m.Status = MessageStatus.Failed;
                return true;
            });
        }
    }
}

public static class WhatsAppEndpoints
{
    public static void MapMessages(this RouteGroupBuilder api)
    {
        // Works before approval too, so a waiting person can still turn messages off.
        api.MapPut("/whatsapp", (WhatsAppRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Self(s, who) is not { } me) return NotFound();
            if (!WhatsAppText.Languages.Contains(body.Language)) return Problem("Choose English, Gujarati or Hindi.");
            me.WhatsApp = body.Enabled;
            me.Language = body.Language!;
            me.DailyRate = body.DailyRate;
            return Results.NoContent();
        }));

        api.MapGet("/messages", (ClaimsPrincipal who, Store store, IOptions<WhatsAppOptions> options) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            return Results.Ok(new MessagesView(options.Value.Connected, s.Messages.Where(m => m.BrokerId == me.Id).Reverse().Take(200).Select(m =>
            {
                var to = s.Users.Find(u => u.Id == m.UserId);
                return new MessageView(m.Id, m.UserId == me.Id ? "You" : to?.Company ?? s.RateSources.Find(x => x.Id == m.UserId)?.Name ?? m.Phone, m.UserId == me.Id ? "broker" : to is null ? "" : RoleOf(to),
                    WhatsAppText.Render(m.Template, m.Language, m.Values), WhatsAppText.Templates[m.Template].Buttons.Select(b => WhatsAppText.Button(b, m.Language)),
                    m.Answer is null ? null : WhatsAppText.Button(m.Answer, m.Language), Text(m.Status), m.Error, m.MatchId, m.CreatedAt);
            }).ToList()));
        }));
    }

    public static void MapWhatsAppWebhook(this WebApplication app)
    {
        // Meta calls this once, when you enter the address in its settings.
        app.MapGet("/whatsapp/webhook", (HttpRequest request, IOptions<WhatsAppOptions> options) =>
            options.Value.Connected && request.Query["hub.mode"] == "subscribe" && request.Query["hub.verify_token"] == options.Value.VerifyToken
                ? Results.Text(request.Query["hub.challenge"]) : Results.StatusCode(403));

        app.MapPost("/whatsapp/webhook", async (HttpRequest request, Store store, WhatsAppClient client, IOptions<WhatsAppOptions> options) =>
        {
            using var buffer = new MemoryStream();
            await request.Body.CopyToAsync(buffer);
            var bytes = buffer.ToArray();
            if (!options.Value.Connected || !IsFromMeta(bytes, request.Headers["X-Hub-Signature-256"], options.Value.AppSecret)) return Results.StatusCode(403);

            using var json = JsonDocument.Parse(bytes);
            foreach (var value in Values(json.RootElement))
            {
                if (value.TryGetProperty("statuses", out var statuses))
                    foreach (var status in statuses.EnumerateArray()) store.Write(s => UpdateStatus(s, status));
                if (value.TryGetProperty("messages", out var messages))
                    foreach (var message in messages.EnumerateArray())
                    {
                        var from = message.GetProperty("from").GetString()!;
                        if (store.Write(s => Handle(s, from, message, options.Value.AppLink)) is { } reply) await client.ReplyAsync(from, reply);
                    }
            }
            return Results.Ok();
        });
    }

    static bool IsFromMeta(byte[] body, string? signature, string secret) => signature is not null && CryptographicOperations.FixedTimeEquals(
        Encoding.ASCII.GetBytes(signature), Encoding.ASCII.GetBytes("sha256=" + Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), body))));

    static IEnumerable<JsonElement> Values(JsonElement root)
    {
        if (!root.TryGetProperty("entry", out var entries)) yield break;
        foreach (var entry in entries.EnumerateArray())
            if (entry.TryGetProperty("changes", out var changes))
                foreach (var change in changes.EnumerateArray())
                    if (change.TryGetProperty("value", out var value)) yield return value;
    }

    static bool UpdateStatus(Store s, JsonElement status)
    {
        var id = status.GetProperty("id").GetString();
        if (s.Messages.Find(m => m.WhatsAppId == id) is not { } message) return false;
        var next = status.GetProperty("status").GetString() switch
        {
            "delivered" => MessageStatus.Delivered, "read" => MessageStatus.Read, "failed" => MessageStatus.Failed, _ => MessageStatus.Sent,
        };
        // Updates can arrive out of order.
        if (next > message.Status) message.Status = next;
        if (next == MessageStatus.Failed) message.Error = "WhatsApp could not deliver it";
        return true;
    }

    /// <summary>Acts on what the person sent, and returns the answer to send back.</summary>
    static string? Handle(Store s, string from, JsonElement incoming, string appLink)
    {
        var phone = from.StartsWith("91") ? from[2..] : from;
        var user = Self(s, phone);
        var language = user?.Language ?? "gu";
        string? Get(string part, string field) => incoming.TryGetProperty(part, out var p) && p.TryGetProperty(field, out var f) ? f.GetString() : null;

        if (incoming.GetProperty("type").GetString() == "button")
        {
            var (payload, text, about) = (Get("button", "payload") ?? "", Get("button", "text"), Get("context", "id"));
            var original = s.Messages.Find(m => m.Phone == phone && (payload.StartsWith(m.Id.ToString()) || (m.WhatsAppId is not null && m.WhatsAppId == about)));
            var button = original is null ? null : WhatsAppText.Templates[original.Template].Buttons
                .FirstOrDefault(b => payload == $"{original.Id}:{b}" || text == WhatsAppText.Button(b, original.Language));
            if (original is null || button is null) return WhatsAppText.Reply("late", language);
            // The company the message was about, which matters when one number has several.
            var me = s.Users.Find(u => u.Id == original.UserId && u.Phone == phone && u.Status == AccountStatus.Approved);
            if (original.Answer is not null) return null; // Meta sometimes delivers the same tap twice
            var match = s.Matches.Find(m => m.Id == original.MatchId);
            var result = button switch
            {
                "sent" => Matching.SupplierSentSample(s, me, original.SampleId!.Value, null),
                "approve" or "reject" => Matching.AnswerSample(s, me, original.MatchId!.Value, button == "approve", null),
                _ when match?.Quote?.SentAt != original.QuoteSentAt => Problem("An old quote", 409),
                "accept" => Deals.AnswerQuote(s, me, original.MatchId!.Value, "accepted"),
                "decline" => Deals.AnswerQuote(s, me, original.MatchId!.Value, "declined"),
                _ => Deals.AnswerQuote(s, me, original.MatchId!.Value, "callme"),
            };
            var worked = result is IStatusCodeHttpResult { StatusCode: < 300 };
            // After "Call me" the price can still be accepted from the same message.
            if (worked && button != "callme") original.Answer = button;
            return WhatsAppText.Reply(worked ? "done" : "late", language);
        }

        if (Get("text", "body") is not { } written) return null; // a photo, a reaction and so on
        var words = written.Trim().ToUpperInvariant();
        var sources = s.RateSources.Where(x => x.Phone == phone).ToList();
        if (user is null && sources.Count > 0) language = sources[0].Language;
        if (words is "STOP" or "બંધ" or "बंद")
        {
            s.Users.Where(u => u.Phone == phone).ToList().ForEach(u => u.WhatsApp = false);
            sources.ForEach(x => x.WhatsApp = false);
            return WhatsAppText.Reply("stopped", language);
        }
        if ((user is not null || sources.Count > 0) && words is ("START" or "ચાલુ" or "चालू"))
        {
            s.Users.Where(u => u.Phone == phone).ToList().ForEach(u => u.WhatsApp = true);
            sources.ForEach(x => x.WhatsApp = true);
            return WhatsAppText.Reply("started", language);
        }
        if (words is "RATE" or "RATES" or "BHAV" or "ભાવ" or "भाव") return Rates.Latest(s, user, language);
        if (Rates.Receive(s, phone, written) is { } answer) return answer;
        if (sources.Count > 0) return WhatsAppText.Reply("rate_unclear", language);
        if (user is not null) return string.Format(WhatsAppText.Reply("help", language), appLink);

        // Someone new. "JOIN ISAB01" comes from the broker's invite link.
        var code = words.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault(w => s.Users.Exists(u => u.BrokerCode == w)) ?? "";
        return string.Format(WhatsAppText.Reply("welcome", language), appLink, code).Replace(" .", ".");
    }
}
