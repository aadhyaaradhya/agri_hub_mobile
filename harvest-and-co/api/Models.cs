namespace IsabgolBroker.Api;

/// <summary>Partner: works as the owner's business in everything, but has none of the super admin's controls.</summary>
public enum Role { SuperAdmin, Broker, Supplier, Buyer, Partner }
public enum AccountStatus { Pending, Approved, Rejected, Deleted, Blocked }

/// <summary>One person, identified by mobile number.</summary>
public record Earlier(string Company, string Gstin, DateOnly Until);

public class User
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required string Phone { get; set; }
    public required string Name { get; set; }
    public required string Company { get; set; }
    public required string Gstin { get; set; }
    public required string City { get; set; }
    public required List<Role> Roles { get; set; }
    public AccountStatus Status { get; set; } = AccountStatus.Pending;
    public string? RejectReason { get; set; }

    /// <summary>For a supplier or buyer: the broker they belong to. This is the tenant boundary.</summary>
    public Guid? BrokerId { get; set; }

    /// <summary>For a broker: the code their suppliers and buyers type when registering.</summary>
    public string? BrokerCode { get; set; }

    /// <summary>For a broker: how new deals start. Each deal can still use the other way.</summary>
    public DealMode DealMode { get; set; } = DealMode.Trader;

    /// <summary>For a broker: their own usual brokerage. Null follows the super admin's setting.</summary>
    public decimal? BrokeragePerKg { get; set; }

    /// <summary>They agreed to WhatsApp messages. Sending STOP turns this off.</summary>
    public bool WhatsApp { get; set; }
    public string Language { get; set; } = "en";

    /// <summary>They also want the daily rate, which is more frequent, so it is asked separately.</summary>
    public bool DailyRate { get; set; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;

    /// <summary>What the company was called, and its GST number, when earlier deals were booked.</summary>
    public List<Earlier> Earlier { get; set; } = [];

    /// <summary>For a broker: what stands at the top of a certificate.</summary>
    public Letterhead? Letterhead { get; set; }

    public bool Is(Role role) => Roles.Contains(role);
}

/// <summary>
/// Results of one lot, copied from a lab report. TestedBy is null when the manufacturer tested it. A key is one test
/// in mobile/src/coa.ts; a value is a number, "&lt;number", "pass" or "fail". Missing means not tested.
/// </summary>
public record Certificate(string BatchNo, string Manufacturer, string? TestedBy, string? ReportNo, DateOnly TestedOn, string? MfgMonth, string? ExpMonth,
    long BatchKg, string Method, Dictionary<string, string> Results);
public record Letterhead(string Company, string Address, string Phone, string Email, string Gstin);

/// <summary>A supplier's stock for sale. Quantities are always stored in kilos.</summary>
public class Offer
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }

    /// <summary>Null while the broker doesn't know who it is: other brokers and traders often say so only when a deal is made.</summary>
    public required Guid? SupplierId { get; set; }

    /// <summary>The trader or broker it came through. Names the lot until the supplier is known. Seen by the broker only.</summary>
    public string? ContactName { get; set; }
    public required Grade Grade { get; set; }
    public required long QuantityKg { get; set; }

    /// <summary>What the supplier first asked, in rupees per kilo. Seen by that supplier and the broker.</summary>
    public required decimal AskingPricePerKg { get; set; }

    /// <summary>What the broker negotiated. Seen by the broker only.</summary>
    public decimal? NegotiatedPricePerKg { get; set; }
    public string? Note { get; set; }

    /// <summary>Seen by the broker only: it names the manufacturer.</summary>
    public Certificate? Certificate { get; set; }
    public bool Open { get; set; } = true;
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
}

/// <summary>A buyer's requirement. A buyer never enters or sees a price: buyers ask, the broker decides.</summary>
public class Inquiry
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }

    /// <summary>Null while the broker doesn't know who it is. A deal can't be booked before that.</summary>
    public required Guid? BuyerId { get; set; }

    /// <summary>The trader or broker it came through. Names the inquiry until the buyer is known. Seen by the broker only.</summary>
    public string? ContactName { get; set; }

    /// <summary>Purity here is the lowest the buyer accepts.</summary>
    public required Grade Grade { get; set; }
    public required long QuantityKg { get; set; }

    /// <summary>What the buyer told the broker they would pay. Seen by the broker only.</summary>
    public decimal? BuyerPricePerKg { get; set; }
    public string? Note { get; set; }
    public bool Open { get; set; } = true;
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
}

/// <summary>A sample of one lot, asked for by the broker. One sample can be sent on to several buyers.</summary>
public class Sample
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid OfferId { get; init; }

    /// <summary>
    /// What the broker writes on the packet for buyers. The supplier is never shown it:
    /// a code known to both sides would let them find each other.
    /// </summary>
    public required string Code { get; init; }
    public DateTimeOffset RequestedAt { get; init; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? SentAt { get; set; }
    public string? SupplierCourier { get; set; }
    public DateTimeOffset? ReceivedAt { get; set; }
}

/// <summary>
/// Trader: buys from the supplier and sells to the buyer, and earns the difference.
/// Broker: both sides deal at one price, and each pays brokerage per kilo.
/// </summary>
public enum DealMode { Trader, Broker }

public enum QuoteStatus { Sent, Accepted, Declined, CallMe }

/// <summary>A price sent to one buyer in the app. A price given by phone is entered when booking instead.</summary>
public class Quote
{
    public required long QuantityKg { get; init; }
    public required decimal PricePerKg { get; init; }

    /// <summary>What this buyer pays on top as brokerage. Zero for a trader.</summary>
    public required decimal BrokeragePerKg { get; init; }
    public required DateTimeOffset ValidUntil { get; init; }
    public DateTimeOffset SentAt { get; init; } = DateTimeOffset.UtcNow;
    public QuoteStatus Status { get; set; } = QuoteStatus.Sent;
}

public enum TermsKind { Advance, Delivery, Days }

/// <summary>Days counts from the day of delivery.</summary>
public record Terms(TermsKind Kind, int Days);

public enum Side { Buyer, Supplier }

/// <summary>Money that has already moved through the bank. The app records it and never moves it.</summary>
public record Payment(Guid Id, Side Side, decimal Amount, DateOnly PaidOn, string? Reference);

/// <summary>What was agreed when a match was booked, and what has happened since.</summary>
public class Deal
{
    /// <summary>The supplier knows the deal by this id. The buyer knows it by the match id.</summary>
    public Guid Id { get; init; } = Guid.NewGuid();
    public required DealMode Mode { get; init; }
    public required decimal BuyPricePerKg { get; init; }
    public required decimal SellPricePerKg { get; init; }
    public required decimal BuyerBrokeragePerKg { get; init; }
    public required decimal SupplierBrokeragePerKg { get; init; }

    /// <summary>GST on the goods.</summary>
    public required decimal GstPercent { get; init; }

    /// <summary>GST on the brokerage, which is a service with its own rate.</summary>
    public required decimal BrokerageGstPercent { get; init; }
    public required Terms BuyerTerms { get; init; }
    public required Terms SupplierTerms { get; init; }
    public required DateOnly BookedOn { get; init; }
    public DateOnly? DispatchedOn { get; set; }
    public string? Transport { get; set; }
    public DateOnly? DeliveredOn { get; set; }
    public List<Payment> Payments { get; init; } = [];
}

public enum MatchStatus { Matched, SampleSent, Approved, Rejected, Booked, Cancelled }

/// <summary>
/// The broker pairing a lot with an inquiry. Several buyers can try the same lot,
/// so quantity is set aside only when the match is booked.
/// </summary>
public class Match
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }
    public required Guid OfferId { get; init; }
    public required Guid InquiryId { get; init; }
    public required long QuantityKg { get; set; }

    /// <summary>The broker's own two prices while bargaining. Nobody else ever gets them, and booking fixes the final ones in the deal.</summary>
    public decimal? BuyPricePerKg { get; set; }
    public decimal? SellPricePerKg { get; set; }
    public MatchStatus Status { get; set; } = MatchStatus.Matched;
    public Guid? SampleId { get; set; }
    public string? Courier { get; set; }
    public DateTimeOffset? SampleSentAt { get; set; }
    public string? Feedback { get; set; }
    public Quote? Quote { get; set; }

    /// <summary>Set when the match is booked.</summary>
    public Deal? Deal { get; set; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
}

/// <summary>Test means WhatsApp isn't connected, so the message was only recorded.</summary>
public enum MessageStatus { Queued, Test, Sent, Delivered, Read, Failed }

/// <summary>A WhatsApp message to one person. Saved together with the change that caused it, then sent.</summary>
public class Message
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }
    public required Guid UserId { get; init; }
    public required string Phone { get; init; }
    public required string Template { get; init; }
    public required string Language { get; init; }
    public required string[] Values { get; init; }

    /// <summary>What a tap on a button acts on.</summary>
    public Guid? MatchId { get; init; }
    public Guid? SampleId { get; init; }

    /// <summary>The quote this message showed, so a tap on an old message can't accept a newer price.</summary>
    public DateTimeOffset? QuoteSentAt { get; init; }
    public DateTimeOffset CreatedAt { get; init; } = DateTimeOffset.UtcNow;
    public MessageStatus Status { get; set; } = MessageStatus.Queued;
    public string? WhatsAppId { get; set; }
    public int Tries { get; set; }
    public DateTimeOffset NextTryAt { get; set; } = DateTimeOffset.UtcNow;
    public string? Error { get; set; }

    /// <summary>The button they tapped.</summary>
    public string? Answer { get; set; }
}

/// <summary>Someone who tells the broker their rate. Only the broker ever sees who they are.</summary>
public class RateSource
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }
    public required string Name { get; init; }
    public string? Phone { get; init; }
    public bool WhatsApp { get; set; }
    public required string Language { get; init; }
}

/// <summary>One source's rate for one grade on one day.</summary>
public class RateReport
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid BrokerId { get; init; }
    public required Guid SourceId { get; init; }
    public required DateOnly Date { get; init; }
    public required Grade Grade { get; init; }
    public required decimal PricePerKg { get; init; }

    /// <summary>False while it looks like a typing mistake and the broker hasn't confirmed it.</summary>
    public bool Counted { get; set; } = true;
}

/// <summary>Middle is the median. Sources is 0 for the broker's own estimate.</summary>
public record RateLine(Grade Grade, decimal Low, decimal Middle, decimal High, int Sources);

public enum RateAudience { Everyone, Suppliers, Broker }

/// <summary>What was published for one day. It holds no names.</summary>
public class RateCard
{
    public required Guid BrokerId { get; init; }
    public required DateOnly Date { get; init; }
    public required List<RateLine> Lines { get; init; }
    public required RateAudience Audience { get; init; }
    public DateTimeOffset PublishedAt { get; init; } = DateTimeOffset.UtcNow;
}

/// <summary>What the super admin sets for everyone. A booked deal keeps the figures it was booked with.</summary>
public class AppSettings
{
    /// <summary>What a new deal suggests from each side, in rupees.</summary>
    public decimal BrokeragePerKg { get; set; } = 1;
}

/// <summary>One change someone made. BrokerId is whose business it was in.</summary>
public class LogEntry
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public DateTimeOffset At { get; init; } = DateTimeOffset.UtcNow;
    public required Guid BrokerId { get; init; }
    public required Guid UserId { get; init; }
    public required string Who { get; init; }
    public required string Action { get; init; }
    public required string Detail { get; init; }
}

public class Session
{
    public required string TokenHash { get; init; }
    public required string Phone { get; init; }
    public required DateTimeOffset ExpiresAt { get; init; }
}
