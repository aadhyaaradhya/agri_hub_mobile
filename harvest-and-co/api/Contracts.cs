namespace IsabgolBroker.Api;

// Requests
public record OtpRequest(string? Phone);
public record VerifyRequest(string? Phone, string? Code);
public record RegisterRequest(string? Role, string? Name, string? Company, string? Gstin, string? City, string? BrokerCode, bool WhatsApp, string? Language, bool DailyRate);
public record AddPartyRequest(string? Role, string? Phone, string? Name, string? Company, string? Gstin, string? City, bool WhatsApp, string? Language, bool DailyRate);
public record DecisionRequest(bool Approve, string? Reason);
public record EditPartyRequest(string? Phone, string? Name, string? Company, string? Gstin, string? City, bool WhatsApp, string? Language, bool DailyRate);
public record PartyRoleRequest(string? Role);
public record GradeRequest(string? Product, decimal? Purity, int? Mesh);
public record OfferRequest(Guid? SupplierId, GradeRequest? Grade, long QuantityKg, decimal AskingPricePerKg, string? Note, string? ContactName);
public record InquiryRequest(Guid? BuyerId, GradeRequest? Grade, long QuantityKg, string? Note, decimal? BuyerPricePerKg, string? ContactName);
/// <summary>Whose lot or inquiry it is, once that is known.</summary>
public record NamePartyRequest(Guid? PartyId);
public record NegotiatedPriceRequest(decimal? PricePerKg);
public record CourierRequest(string? Courier);
public record MatchRequest(Guid OfferId, Guid InquiryId, long QuantityKg, bool AcceptLowerGrade, decimal? BuyPricePerKg, decimal? SellPricePerKg);
public record PricesRequest(long QuantityKg, decimal? BuyPricePerKg, decimal? SellPricePerKg);
public record VerdictRequest(bool Approve, string? Feedback);
public record QuoteRequest(decimal PricePerKg, decimal BrokeragePerKg, int ValidHours);
public record QuoteAnswerRequest(string? Answer);
public record TermsRequest(string? Kind, int Days);
public record BookRequest(long QuantityKg, string? Mode, decimal BuyPricePerKg, decimal SellPricePerKg, decimal BuyerBrokeragePerKg,
    decimal SupplierBrokeragePerKg, decimal GstPercent, decimal BrokerageGstPercent, TermsRequest? BuyerTerms, TermsRequest? SupplierTerms);
public record DispatchRequest(string? Transport, bool WithoutAdvance);
public record PaymentRequest(string? Side, decimal Amount, DateOnly? PaidOn, string? Reference, bool AheadOfBuyer);
public record SettingsRequest(string? DealMode, decimal? BrokeragePerKg);
public record AdminSettingsRequest(decimal BrokeragePerKg);
public record PartnerRequest(string? Phone, string? Name);
public record BlockRequest(bool Blocked);
public record WhatsAppRequest(bool Enabled, string? Language, bool DailyRate);
public record RateSourceRequest(string? Name, string? Phone, bool WhatsApp, string? Language);
public record RateInput(GradeRequest? Grade, decimal PricePerKg);
public record RateReportRequest(Guid SourceId, List<RateInput>? Rates);
public record PublishRatesRequest(List<RateInput>? Estimates, string? Audience);

// Responses.
// PRICE PRIVACY: each role gets its own type. A buyer's or supplier's type has no
// field for a price they must not see, so it cannot leak by forgetting to blank it.
public record MeView(string Phone, string Status, IEnumerable<string> Roles, string? Name, string? Company,
    string? City, string? Gstin, string? BrokerName, string? BrokerCode, string? DealMode, bool WhatsApp, string? Language, bool DailyRate, string? RejectReason, decimal? BrokeragePerKg,
    IEnumerable<CompanyView> Companies, Letterhead? Letterhead);

/// <summary>Companies that share the signed-in mobile number. Empty when there is only one.</summary>
public record CompanyView(Guid Id, string Company, bool Current);

/// <summary>For the super admin only.</summary>
public record AdminView(decimal BrokeragePerKg, IEnumerable<PartyView> Partners, IEnumerable<AdminUserView> Users, IEnumerable<LogView> Log);

/// <summary>Anyone on the app. Broker is whose customer they are; empty for a broker. No deals and no prices.</summary>
public record AdminUserView(PartyView Person, string Broker);
public record LogView(DateTimeOffset At, string Who, string Action, string Detail);

public record PartyView(Guid Id, string Role, string Status, string Name, string Company, string City,
    string Gstin, string Phone, DateTimeOffset CreatedAt, bool WhatsApp, string Language, bool DailyRate, IEnumerable<Earlier> Earlier);

public record GradeView(string Product, decimal? Purity, int? Mesh);

/// <summary>The supplier is null while nobody has said who it is. Then the contact name stands for them.</summary>
public record BrokerOfferView(Guid Id, Guid? SupplierId, string? SupplierCompany, string? SupplierCity, GradeView Grade, long QuantityKg, long BookedKg,
    decimal AskingPricePerKg, decimal? NegotiatedPricePerKg, string? Note, bool Open, DateTimeOffset CreatedAt, Certificate? Certificate, string? ContactName);

public record SupplierOfferView(Guid Id, GradeView Grade, long QuantityKg, long BookedKg, decimal AskingPricePerKg, string? Note, bool Open,
    DateTimeOffset CreatedAt);

/// <summary>The buyer is null while nobody has said who it is. Then the contact name stands for them.</summary>
public record BrokerInquiryView(Guid Id, Guid? BuyerId, string? BuyerCompany, string? BuyerCity, GradeView Grade, long QuantityKg, long BookedKg,
    string? Note, bool Open, DateTimeOffset CreatedAt, decimal? BuyerPricePerKg, string? ContactName);

/// <summary>For the broker only. A price that was corrected or bargained, on a lot, an inquiry or a match.</summary>
public record PriceChangeView(DateTimeOffset At, string? By, string Field, decimal? From, decimal? To);

public record BuyerInquiryView(Guid Id, GradeView Grade, long QuantityKg, long BookedKg, string? Note, bool Open, DateTimeOffset CreatedAt);

/// <summary>Quantity by grade only: no names, no prices, no number of parties.</summary>
public record MarketView(long SupplyKg, long DemandKg, IEnumerable<GradeTotal> Grades);
public record GradeTotal(string Product, decimal? Purity, long SupplyKg, long DemandKg);

/// <summary>A lot the broker could offer for an inquiry. Reason says what falls short when it doesn't fit.</summary>
public record CandidateView(BrokerOfferView Offer, long LeftKg, bool Fits, string? Reason);
/// <summary>An inquiry that a lot could serve, seen from the lot.</summary>
public record WantedView(BrokerInquiryView Inquiry, long LeftKg, bool Fits, string? Reason);

public record BrokerSampleView(Guid Id, Guid OfferId, string Code, string Status, string? SupplierCourier, DateTimeOffset RequestedAt);

/// <summary>No code and no mention of any buyer.</summary>
public record SupplierSampleView(Guid Id, Guid OfferId, GradeView Grade, long LotKg, string Status, DateTimeOffset RequestedAt);

public record BrokerMatchView(Guid Id, Guid OfferId, Guid InquiryId, string? SupplierCompany, string? BuyerCompany, GradeView Grade,
    GradeView WantedGrade, long QuantityKg, decimal PricePerKg, string Status, BrokerSampleView? Sample, bool SampleSent, string? Courier,
    string? Feedback, QuoteView? Quote, BrokerDealView? Deal, Guid? SupplierId, Guid? BuyerId, DateTimeOffset CreatedAt,
    decimal? BuyPricePerKg, decimal? SellPricePerKg, string? SupplierContact, string? BuyerContact);

/// <summary>What a buyer sees of a match, from the moment a sample is on its way: no supplier, no city, no lot id.
/// The only price is one the broker sent this buyer as a quote.</summary>
public record BuyerMatchView(Guid Id, Guid InquiryId, string? Code, GradeView Grade, long QuantityKg, string Status, string? Courier,
    string? Feedback, QuoteView? Quote, BuyerDealView? Deal, DateTimeOffset SentAt);

/// <summary>Total is for the full quantity with brokerage, before GST.</summary>
public record QuoteView(long QuantityKg, decimal PricePerKg, decimal BrokeragePerKg, decimal Total, string Status, DateTimeOffset ValidUntil);

public record TermsView(string Kind, int Days);
public record PaymentView(Guid Id, string Side, decimal Amount, DateOnly PaidOn, string? Reference);

public record BrokerDealView(string Mode, string Stage, decimal BuyPricePerKg, decimal SellPricePerKg, decimal BuyerBrokeragePerKg,
    decimal SupplierBrokeragePerKg, decimal GstPercent, decimal BrokerageGstPercent, TermsView BuyerTerms, TermsView SupplierTerms, decimal BuyerTotal, decimal SupplierTotal,
    decimal Earning, decimal BuyerPaid, decimal SupplierPaid, DateOnly? BuyerDueOn, DateOnly? SupplierDueOn, DateOnly BookedOn,
    DateOnly? DispatchedOn, DateOnly? DeliveredOn, string? Transport, IEnumerable<PaymentView> Payments);

/// <summary>Amounts are null when the price was agreed by phone: then no price reaches the buyer's app.</summary>
public record BuyerDealView(string Stage, bool Paid, DateOnly? DueOn, string? Transport, decimal? Total, decimal? PaidAmount);

/// <summary>Paid or not, and when. Never an amount: the supplier's app shows only the price they first asked.</summary>
public record SupplierDealView(Guid Id, Guid OfferId, GradeView Grade, long QuantityKg, string Stage, bool Paid, DateOnly? DueOn);

public record RateLineView(string Product, decimal? Purity, decimal Low, decimal Middle, decimal High, int Sources);

/// <summary>A published rate: a market range, never anyone's deal and never who reported it.</summary>
public record RateCardView(DateOnly Date, IEnumerable<RateLineView> Lines, DateTimeOffset PublishedAt);

/// <summary>For the broker only, while preparing today's rate. Ready lines have enough sources to publish.</summary>
public record RateDeskView(DateOnly Today, int SourcesNeeded, IEnumerable<RateSourceView> Sources, IEnumerable<RateReportView> Reports,
    IEnumerable<RateLineView> Ready, IEnumerable<RateLineView> TooFew, bool Published, string? Audience, int Subscribers);
public record RateSourceView(Guid Id, string Name, string? Phone, bool WhatsApp, string Language);
public record RateReportView(Guid Id, Guid SourceId, string Product, decimal? Purity, decimal PricePerKg, bool Counted);

/// <summary>For the broker only: what was sent to whom. Connected is false until WhatsApp is set up.</summary>
public record MessagesView(bool Connected, IEnumerable<MessageView> Messages);
public record MessageView(Guid Id, string To, string Role, string Text, IEnumerable<string> Buttons, string? Answer, string Status,
    string? Error, Guid? MatchId, DateTimeOffset CreatedAt);

/// <summary>HeldForSuppliers is buyers' money already received that is still owed to suppliers.</summary>
public record MoneyView(decimal HeldForSuppliers, decimal ToReceive, decimal ReceiveOverdue, decimal ToPay, decimal PayOverdue,
    decimal EarnedOnClosed, decimal EarningOnRunning);
