using static IsabgolBroker.Api.WhatsAppText;

namespace IsabgolBroker.Api;

/// <summary>
/// Decides who hears what on WhatsApp at each step. The price rules hold here too: a supplier never gets an amount,
/// a buyer gets a price only through a quote sent to them, and neither ever reads the other side's name.
/// Call these inside Store.Write, so the message is saved with the change that caused it.
/// </summary>
public static class Notify
{
    // ---------- Accounts ----------

    public static void Registered(Store s, User user)
    {
        var decider = s.Users.Find(u => u.Id == user.BrokerId) ?? s.Users.Find(u => u.Is(Role.SuperAdmin));
        if (decider is null) return;
        Send(s, decider, user, "account_waiting", _ => [user.Name, user.Company, decider.Name]);
        Send(s, decider, decider, "approval_needed", _ => [user.Company, user.City]);
    }

    public static void Added(Store s, User user, User broker) => Send(s, broker, user, "account_added", _ => [user.Name, broker.Name, user.Company]);

    public static void Decided(Store s, User user, User broker)
    {
        if (user.Status == AccountStatus.Approved) Send(s, broker, user, "account_approved", _ => [user.Name, broker.Name]);
        else Send(s, broker, user, "account_rejected", l => [user.Name, user.RejectReason ?? NotGiven(l)]);
    }

    // ---------- Supply and demand ----------
    // While a supplier or buyer isn't named, there is nobody to tell.

    public static void SupplyAdded(Store s, Offer offer, bool byBroker)
    {
        if (offer.SupplierId is not { } id) return;
        var (broker, supplier) = (Of(s, offer.BrokerId), Of(s, id));
        if (byBroker) Send(s, broker, supplier, "supply_noted", l => [supplier.Name, Name(offer.Grade, l), Quantity(offer.QuantityKg, l)]);
        else Send(s, broker, broker, "new_supply", l => [supplier.Company, Name(offer.Grade, l), Quantity(offer.QuantityKg, l)]);
    }

    public static void DemandAdded(Store s, Inquiry inquiry, bool byBroker)
    {
        if (inquiry.BuyerId is not { } id) return;
        var (broker, buyer) = (Of(s, inquiry.BrokerId), Of(s, id));
        if (byBroker) Send(s, broker, buyer, "demand_noted", l => [buyer.Name, Name(inquiry.Grade, l), Quantity(inquiry.QuantityKg, l)]);
        else Send(s, broker, broker, "new_demand", l => [buyer.Company, Name(inquiry.Grade, l), Quantity(inquiry.QuantityKg, l)]);
    }

    // ---------- Samples ----------

    public static void SampleNeeded(Store s, Sample sample)
    {
        var offer = s.Offers.First(o => o.Id == sample.OfferId);
        if (offer.SupplierId is not { } id) return;
        var (broker, supplier) = (Of(s, offer.BrokerId), Of(s, id));
        Send(s, broker, supplier, "sample_needed", l => [supplier.Name, Name(offer.Grade, l), Quantity(offer.QuantityKg, l), broker.Name], sample: sample);
    }

    public static void SampleComing(Store s, Sample sample)
    {
        var offer = s.Offers.First(o => o.Id == sample.OfferId);
        var broker = Of(s, offer.BrokerId);
        Send(s, broker, broker, "sample_coming", l => [Of(s, offer.SupplierId!.Value).Company, Name(offer.Grade, l)]);
    }

    public static void SampleSent(Store s, Match m, string code) =>
        ToBuyer(s, m, "sample_sent", (buyer, goods, kg, l) => [buyer.Name, code, goods, kg, m.Courier ?? NotGiven(l)]);

    public static void SampleAnswered(Store s, Match m)
    {
        var code = s.Samples.First(x => x.Id == m.SampleId).Code;
        ToBroker(s, m, m.Status == MatchStatus.Approved ? "sample_approved" : "sample_rejected", (buyer, goods, _, _) => [buyer.Company, code, goods]);
    }

    // ---------- Price ----------

    public static void Quoted(Store s, Match m)
    {
        var q = m.Quote!;
        ToBuyer(s, m, "price_quote", (buyer, goods, kg, l) =>
            [buyer.Name, goods, kg, Price(q.PricePerKg, q.BrokeragePerKg, l), Rupees(q.QuantityKg * (q.PricePerKg + q.BrokeragePerKg)), Time(q.ValidUntil)]);
    }

    public static void QuoteAnswered(Store s, Match m)
    {
        var q = m.Quote!;
        if (q.Status == QuoteStatus.CallMe) ToBroker(s, m, "price_call", (buyer, goods, kg, _) => [buyer.Company, buyer.Phone, goods, kg]);
        else ToBroker(s, m, q.Status == QuoteStatus.Accepted ? "price_accepted" : "price_declined",
            (buyer, goods, kg, l) => [buyer.Company, Price(q.PricePerKg, q.BrokeragePerKg, l), goods, kg]);
    }

    // ---------- Deal ----------

    public static void Booked(Store s, Match m)
    {
        ToBuyer(s, m, "order_booked", (buyer, goods, kg, _) => [buyer.Name, goods, kg]);
        ToSupplier(s, m, "lot_booked", (supplier, goods, kg, _) => [supplier.Name, goods, kg]);
    }

    public static void Dispatched(Store s, Match m) =>
        ToBuyer(s, m, "goods_dispatched", (buyer, goods, kg, l) => [buyer.Name, goods, kg, m.Deal!.Transport ?? NotGiven(l)]);

    public static void Delivered(Store s, Match m)
    {
        var deal = m.Deal!;
        if (Deals.Left(m, deal, Side.Buyer) > 0)
            ToBuyer(s, m, "goods_delivered", (buyer, goods, kg, _) => [buyer.Name, goods, kg, Day(Deals.DueOn(deal, Side.Buyer)!.Value)]);
        else ToBuyer(s, m, "goods_delivered_paid", (buyer, goods, kg, _) => [buyer.Name, goods, kg]);
        if (Deals.Left(m, deal, Side.Supplier) > 0)
            ToSupplier(s, m, "lot_delivered", (supplier, goods, kg, _) => [supplier.Name, goods, kg, Day(Deals.DueOn(deal, Side.Supplier)!.Value)]);
    }

    public static void Paid(Store s, Match m, Side side)
    {
        if (side == Side.Buyer) ToBuyer(s, m, "payment_received", (buyer, goods, kg, _) => [buyer.Name, goods, kg]);
        else ToSupplier(s, m, "payment_sent", (supplier, goods, kg, _) => [supplier.Name, Of(s, m.BrokerId).Name, goods, kg]);
    }

    /// <summary>The buyer is told only if they had heard about this match.</summary>
    public static void Ended(Store s, Match m, bool wasBooked)
    {
        if (wasBooked || m.SampleSentAt is not null || m.Quote is not null)
            ToBuyer(s, m, "order_ended", (buyer, goods, kg, _) => [buyer.Name, goods, kg]);
        if (wasBooked) ToSupplier(s, m, "lot_freed", (supplier, goods, kg, _) => [supplier.Name, goods, kg]);
    }

    /// <summary>
    /// Once a day. Buyers: the day before, on the day, then every third day while late.
    /// The broker, about paying a supplier: on the day, then every third day.
    /// </summary>
    public static void Remind(Store s, DateOnly today)
    {
        foreach (var m in s.Matches.Where(m => m.Status == MatchStatus.Booked && m.Deal is not null).ToList())
        {
            var deal = m.Deal!;
            if (Deals.Left(m, deal, Side.Buyer) is > 0 and var toGet && Deals.DueOn(deal, Side.Buyer) is { } due && IsDay(today, due, dayBefore: true))
            {
                // Only a buyer who accepted a price in the app is sent an amount.
                if (m.Quote?.Status == QuoteStatus.Accepted)
                    ToBuyer(s, m, "payment_due_amount", (buyer, goods, kg, _) => [buyer.Name, Rupees(toGet), goods, kg, Day(due)]);
                else ToBuyer(s, m, "payment_due", (buyer, goods, kg, _) => [buyer.Name, goods, kg, Day(due)]);
            }
            if (Deals.Left(m, deal, Side.Supplier) is > 0 and var toPay && Deals.DueOn(deal, Side.Supplier) is { } payOn && IsDay(today, payOn, dayBefore: false))
            {
                var supplier = Of(s, Matching.SupplierOf(s, m)!.Value);
                ToBroker(s, m, "pay_supplier", (_, goods, _, _) => [supplier.Company, Rupees(toPay), Day(payOn), goods]);
            }
        }
    }

    static bool IsDay(DateOnly today, DateOnly due, bool dayBefore)
    {
        var late = today.DayNumber - due.DayNumber;
        return late >= 0 ? late % 3 == 0 : dayBefore && late == -1;
    }

    // ---------- Daily rate ----------

    public static void AskRate(Store s, User broker, RateSource source) => Add(s, new Message
    {
        BrokerId = broker.Id, UserId = source.Id, Phone = source.Phone!, Template = "rate_ask", Language = source.Language, Values = [source.Name, broker.Name],
    });

    public static void RatePublished(Store s, User broker, User to, RateCard card) =>
        Send(s, broker, to, "daily_rate", l => [Day(card.Date), string.Join(" | ", card.Lines.Select(x => Rate(x, l))), broker.Name]);

    // ---------- Plumbing ----------

    delegate string[] Values(User person, string goods, string quantity, string language);

    static User Of(Store s, Guid id) => s.Users.First(u => u.Id == id);

    static void ToBuyer(Store s, Match m, string template, Values values) { if (Matching.BuyerOf(s, m) is { } id) About(s, m, Of(s, id), null, template, values); }
    static void ToSupplier(Store s, Match m, string template, Values values) { if (Matching.SupplierOf(s, m) is { } id) About(s, m, Of(s, id), null, template, values); }

    /// <summary>Values are given the buyer, since that is who the broker is being told about.</summary>
    static void ToBroker(Store s, Match m, string template, Values values) => About(s, m, Of(s, m.BrokerId), Of(s, Matching.BuyerOf(s, m)!.Value), template, values);

    static void About(Store s, Match m, User to, User? about, string template, Values values)
    {
        var grade = s.Offers.First(o => o.Id == m.OfferId).Grade;
        Send(s, Of(s, m.BrokerId), to, template, l => values(about ?? to, Name(grade, l), Quantity(m.QuantityKg, l), l), match: m);
    }

    static void Send(Store s, User broker, User to, string template, Func<string, string[]> values, Match? match = null, Sample? sample = null)
    {
        if (!to.WhatsApp || to.Status == AccountStatus.Blocked) return;
        Add(s, new Message
        {
            BrokerId = broker.Id, UserId = to.Id, Phone = to.Phone, Template = template, Language = to.Language,
            // WhatsApp refuses line breaks and long runs of spaces inside a value.
            Values = [.. values(to.Language).Select(v => System.Text.RegularExpressions.Regex.Replace(v, @"\s+", " ").Trim())],
            MatchId = match?.Id, SampleId = sample?.Id, QuoteSentAt = template == "price_quote" ? match!.Quote!.SentAt : null,
        });
    }

    static void Add(Store s, Message message)
    {
        s.Messages.Add(message);
        if (s.Messages.Count > 5000) s.Messages.RemoveRange(0, s.Messages.Count - 5000);
    }
}
