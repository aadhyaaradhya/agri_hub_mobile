using System.Security.Claims;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

/// <summary>Private quotes, booking, dispatch and payments. The arithmetic is at the bottom, in one place.</summary>
public static class Deals
{
    public static void MapDeals(this RouteGroupBuilder api)
    {
        api.MapPut("/settings", (SettingsRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (body.DealMode is not null)
            {
                if (Parse<DealMode>(body.DealMode) is not { } mode) return Problem("Choose trader or broker.");
                me.DealMode = mode;
            }
            if (body.BrokeragePerKg is { } brokerage)
            {
                if (!ValidBrokerage(brokerage)) return Problem("Enter the brokerage per kg.");
                me.BrokeragePerKg = brokerage;
            }
            return Results.NoContent();
        }));

        // ---------- Quotes ----------

        // A new quote replaces the last one.
        api.MapPost("/matches/{id:guid}/quote", (Guid id, QuoteRequest body, ClaimsPrincipal who, Store store) =>
            Matching.Step(id, who, store, null, (s, match) =>
            {
                if (match.Status == MatchStatus.Booked) return "This deal is already booked.";
                if (Matching.BuyerOf(s, match) is null) return "Add the buyer first. A quote needs someone to receive it.";
                if (!ValidPrice(body.PricePerKg)) return "Enter a price per kg.";
                if (!ValidBrokerage(body.BrokeragePerKg)) return "Enter the brokerage per kg.";
                if (body.ValidHours is < 1 or > 720) return "A quote can stay open for up to 30 days.";
                match.Quote = new Quote
                {
                    QuantityKg = match.QuantityKg, PricePerKg = body.PricePerKg, BrokeragePerKg = body.BrokeragePerKg,
                    ValidUntil = DateTimeOffset.UtcNow.AddHours(body.ValidHours),
                };
                Notify.Quoted(s, match);
                return null;
            }));

        api.MapPost("/matches/{id:guid}/quote/answer", (Guid id, QuoteAnswerRequest body, ClaimsPrincipal who, Store store) =>
            store.Write(s => AnswerQuote(s, Actor(s, who), id, body.Answer)));

        // ---------- Booking ----------

        api.MapPost("/matches/{id:guid}/book", (Guid id, BookRequest body, ClaimsPrincipal who, Store store) =>
            // A sample is optional, so a deal can be booked at any point before.
            Matching.Step(id, who, store, null, (s, match) =>
            {
                if (match.Status == MatchStatus.Booked) return "This deal is already booked.";
                // Accounts, dues and bills all need to know who it is with.
                if (Matching.SupplierOf(s, match) is null) return "Add the supplier before you lock the deal.";
                if (Matching.BuyerOf(s, match) is null) return "Add the buyer before you lock the deal.";
                var offer = s.Offers.First(o => o.Id == match.OfferId);
                var inquiry = s.Inquiries.First(i => i.Id == match.InquiryId);
                if (Matching.QuantityProblem(s, offer, inquiry, body.QuantityKg) is { } error) return error;
                if (Parse<DealMode>(body.Mode) is not { } mode) return "Choose trader or broker.";
                if (!ValidPrice(body.BuyPricePerKg) || !ValidPrice(body.SellPricePerKg)) return "Enter the price per kg.";
                if (!ValidBrokerage(body.BuyerBrokeragePerKg) || !ValidBrokerage(body.SupplierBrokeragePerKg)) return "Enter the brokerage per kg.";
                if (mode == DealMode.Trader && body.BuyerBrokeragePerKg + body.SupplierBrokeragePerKg != 0) return "A trader earns on the price, not brokerage.";
                if (mode == DealMode.Broker && body.BuyPricePerKg != body.SellPricePerKg) return "As a broker, both sides deal at the same price.";
                if (body.SupplierBrokeragePerKg >= body.BuyPricePerKg) return "The brokerage is more than the price.";
                if (body.GstPercent is < 0 or > 40 || decimal.Round(body.GstPercent, 2) != body.GstPercent) return "Enter the GST rate, from 0 to 40%.";
                if (body.BrokerageGstPercent is < 0 or > 40 || decimal.Round(body.BrokerageGstPercent, 2) != body.BrokerageGstPercent) return "Enter the GST rate on brokerage, from 0 to 40%.";
                if (TermsOf(body.BuyerTerms) is not { } buyerTerms || TermsOf(body.SupplierTerms) is not { } supplierTerms) return "Choose the payment terms, up to 180 days.";
                if (match.Quote is { Status: QuoteStatus.Accepted } quote &&
                    (quote.PricePerKg != body.SellPricePerKg || quote.BrokeragePerKg != body.BuyerBrokeragePerKg || quote.QuantityKg != body.QuantityKg))
                    return $"The buyer accepted {quote.QuantityKg:N0} kg at ₹{quote.PricePerKg:0.##}. Send a new quote to change that.";
                match.QuantityKg = body.QuantityKg;
                match.Status = MatchStatus.Booked;
                match.Deal = new Deal
                {
                    Mode = mode, BuyPricePerKg = body.BuyPricePerKg, SellPricePerKg = body.SellPricePerKg,
                    BuyerBrokeragePerKg = body.BuyerBrokeragePerKg, SupplierBrokeragePerKg = body.SupplierBrokeragePerKg,
                    GstPercent = body.GstPercent, BrokerageGstPercent = body.BrokerageGstPercent, BuyerTerms = buyerTerms, SupplierTerms = supplierTerms, BookedOn = Today(),
                };
                Notify.Booked(s, match);
                return null;
            }));

        // ---------- Goods ----------

        api.MapPost("/matches/{id:guid}/dispatch", (Guid id, DispatchRequest body, ClaimsPrincipal who, Store store) =>
            OnDeal(id, who, store, (s, match, deal) =>
            {
                if (deal.DispatchedOn is not null) return "This is already dispatched.";
                if (body.Transport?.Length > 200) return "Keep the transport details under 200 characters.";
                if (deal.BuyerTerms.Kind == TermsKind.Advance && Left(match, deal, Side.Buyer) > 0 && !body.WithoutAdvance)
                    return "The buyer agreed to pay in advance and hasn't paid in full.";
                deal.DispatchedOn = Today();
                deal.Transport = NullIfEmpty(body.Transport);
                Notify.Dispatched(s, match);
                return null;
            }));

        api.MapPost("/matches/{id:guid}/delivered", (Guid id, ClaimsPrincipal who, Store store) =>
            OnDeal(id, who, store, (s, match, deal) =>
            {
                if (deal.DispatchedOn is null) return "Mark it as dispatched first.";
                if (deal.DeliveredOn is not null) return null;
                deal.DeliveredOn = Today();
                Notify.Delivered(s, match);
                return null;
            }));

        // ---------- Money ----------

        api.MapPost("/matches/{id:guid}/payments", (Guid id, PaymentRequest body, ClaimsPrincipal who, Store store) =>
            OnDeal(id, who, store, (s, match, deal) =>
            {
                if (Parse<Side>(body.Side) is not { } side) return "Choose buyer or supplier.";
                var left = Left(match, deal, side);
                if (body.Amount <= 0 || decimal.Round(body.Amount, 2) != body.Amount) return "Enter the amount.";
                if (body.Amount > left) return $"Only ₹{left:N2} is left to pay.";
                var paidOn = body.PaidOn ?? Today();
                if (paidOn > Today()) return "The payment date can't be in the future.";
                if (body.Reference?.Length > 100) return "Keep the reference under 100 characters.";
                if (side == Side.Supplier && Paid(deal, Side.Supplier) + body.Amount > Paid(deal, Side.Buyer) && !body.AheadOfBuyer)
                    return "The buyer's money for this hasn't arrived yet.";
                deal.Payments.Add(new Payment(Guid.NewGuid(), side, body.Amount, paidOn, NullIfEmpty(body.Reference)));
                Notify.Paid(s, match, side);
                return null;
            }));

        // For a payment entered by mistake.
        api.MapDelete("/matches/{id:guid}/payments/{paymentId:guid}", (Guid id, Guid paymentId, ClaimsPrincipal who, Store store) =>
            OnDeal(id, who, store, (_, _, deal) => deal.Payments.RemoveAll(p => p.Id == paymentId) == 0 ? "That payment is already removed." : null));

        api.MapGet("/money", (ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            var deals = s.Matches.Where(m => m.BrokerId == me.Id && m.Status == MatchStatus.Booked && m.Deal is not null).Select(m => (Match: m, Deal: m.Deal!)).ToList();
            decimal Owed(Side side, bool lateOnly) => deals.Where(x => !lateOnly || DueOn(x.Deal, side) < Today()).Sum(x => Left(x.Match, x.Deal, side));
            return Results.Ok(new MoneyView(
                deals.Sum(x => Math.Min(Math.Max(0, Paid(x.Deal, Side.Buyer) - Paid(x.Deal, Side.Supplier)), Left(x.Match, x.Deal, Side.Supplier))),
                Owed(Side.Buyer, false), Owed(Side.Buyer, true), Owed(Side.Supplier, false), Owed(Side.Supplier, true),
                deals.Where(x => Stage(x.Match, x.Deal) == "closed").Sum(x => Earning(x.Match, x.Deal)),
                deals.Where(x => Stage(x.Match, x.Deal) != "closed").Sum(x => Earning(x.Match, x.Deal))));
        }));

        api.MapGet("/my-sales", (ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Supplier)) return Forbidden();
            return Results.Ok(
                from m in s.Matches
                where m.Status == MatchStatus.Booked && m.Deal is not null
                let offer = s.Offers.First(o => o.Id == m.OfferId)
                where offer.SupplierId == me.Id
                orderby m.Deal!.BookedOn descending
                select new SupplierDealView(m.Deal!.Id, offer.Id, offer.Grade.View(), m.QuantityKg, GoodsStage(m.Deal),
                    Left(m, m.Deal, Side.Supplier) == 0, DueOn(m.Deal, Side.Supplier)));
        }));
    }

    /// <summary>Used by the app and by the buttons on WhatsApp.</summary>
    internal static IResult AnswerQuote(Store s, User? me, Guid matchId, string? text)
    {
        var match = me is null ? null : s.Matches.Find(m => m.Id == matchId && Matching.BuyerOf(s, m) == me.Id);
        if (match?.Quote is not { } quote) return NotFound();
        if (Parse<QuoteStatus>(text) is not { } answer || answer == QuoteStatus.Sent) return Problem("Choose an answer.");
        if (!Matching.IsActive(match) || match.Status == MatchStatus.Booked || quote.Status is QuoteStatus.Accepted or QuoteStatus.Declined)
            return Problem("This quote is no longer open.", 409);
        if (answer == QuoteStatus.Accepted && DateTimeOffset.UtcNow > quote.ValidUntil) return Problem("This quote has expired. Ask your broker for a new one.", 409);
        if (quote.Status == answer) return Results.NoContent();
        quote.Status = answer;
        Notify.QuoteAnswered(s, match);
        return Results.NoContent();
    }

    static IResult OnDeal(Guid id, ClaimsPrincipal who, Store store, Func<Store, Match, Deal, string?> change) =>
        Matching.Step(id, who, store, MatchStatus.Booked, (s, match) => change(s, match, match.Deal!));

    // ---------- Arithmetic ----------

    internal static DateOnly Today() => DateOnly.FromDateTime(DateTime.UtcNow.AddMinutes(330)); // India

    /// <summary>Goods with GST. A broker adds the buyer's brokerage and keeps back the supplier's, each with its own GST.</summary>
    static decimal Total(Match m, Deal d, Side side)
    {
        var price = side == Side.Buyer ? d.SellPricePerKg : d.BuyPricePerKg;
        var goods = decimal.Round(m.QuantityKg * price * (1 + d.GstPercent / 100), 2, MidpointRounding.AwayFromZero);
        var brokerage = decimal.Round(m.QuantityKg * (side == Side.Buyer ? d.BuyerBrokeragePerKg : d.SupplierBrokeragePerKg) * (1 + d.BrokerageGstPercent / 100), 2, MidpointRounding.AwayFromZero);
        return side == Side.Buyer ? goods + brokerage : goods - brokerage;
    }

    /// <summary>Before GST, income tax and other costs.</summary>
    static decimal Earning(Match m, Deal d) =>
        m.QuantityKg * (d.SellPricePerKg - d.BuyPricePerKg + d.BuyerBrokeragePerKg + d.SupplierBrokeragePerKg);

    static decimal Paid(Deal d, Side side) => d.Payments.Where(p => p.Side == side).Sum(p => p.Amount);
    internal static decimal Left(Match m, Deal d, Side side) => Total(m, d, side) - Paid(d, side);

    /// <summary>Null until delivery, when the terms count from it.</summary>
    internal static DateOnly? DueOn(Deal d, Side side)
    {
        var terms = side == Side.Buyer ? d.BuyerTerms : d.SupplierTerms;
        return terms.Kind switch
        {
            TermsKind.Advance => d.BookedOn,
            TermsKind.Delivery => d.DeliveredOn,
            _ => d.DeliveredOn?.AddDays(terms.Days),
        };
    }

    static string GoodsStage(Deal d) => d.DeliveredOn is not null ? "delivered" : d.DispatchedOn is not null ? "dispatched" : "booked";
    static string Stage(Match m, Deal d) =>
        d.DeliveredOn is not null && Left(m, d, Side.Buyer) == 0 && Left(m, d, Side.Supplier) == 0 ? "closed" : GoodsStage(d);

    internal static bool Settled(Match m) => m.Deal is not { } d || Stage(m, d) == "closed";

    internal static bool ValidBrokerage(decimal value) => value is >= 0 and <= 1000 && decimal.Round(value, 2) == value;
    static Terms? TermsOf(TermsRequest? body) =>
        Parse<TermsKind>(body?.Kind) is not { } kind ? null
        : kind != TermsKind.Days ? new Terms(kind, 0)
        : body!.Days is >= 1 and <= 180 ? new Terms(kind, body.Days) : null;

    static T? Parse<T>(string? value) where T : struct, Enum => Enum.GetValues<T>().Cast<T?>().FirstOrDefault(x => Text(x!.Value) == value);

    // ---------- Views ----------

    public static QuoteView? QuoteOf(Match m) => m.Quote is not { } q ? null
        : new(q.QuantityKg, q.PricePerKg, q.BrokeragePerKg, q.QuantityKg * (q.PricePerKg + q.BrokeragePerKg), Text(q.Status), q.ValidUntil);

    public static BrokerDealView? DealForBroker(Match m) => m.Deal is not { } d ? null
        : new(Text(d.Mode), Stage(m, d), d.BuyPricePerKg, d.SellPricePerKg, d.BuyerBrokeragePerKg, d.SupplierBrokeragePerKg, d.GstPercent, d.BrokerageGstPercent,
            new(Text(d.BuyerTerms.Kind), d.BuyerTerms.Days), new(Text(d.SupplierTerms.Kind), d.SupplierTerms.Days),
            Total(m, d, Side.Buyer), Total(m, d, Side.Supplier), Earning(m, d), Paid(d, Side.Buyer), Paid(d, Side.Supplier),
            DueOn(d, Side.Buyer), DueOn(d, Side.Supplier), d.BookedOn, d.DispatchedOn, d.DeliveredOn, d.Transport,
            d.Payments.OrderByDescending(p => p.PaidOn).Select(p => new PaymentView(p.Id, Text(p.Side), p.Amount, p.PaidOn, p.Reference)));

    public static BuyerDealView? DealForBuyer(Match m)
    {
        if (m.Deal is not { } d || m.Status != MatchStatus.Booked) return null;
        var seesPrice = m.Quote?.Status == QuoteStatus.Accepted;
        return new(GoodsStage(d), Left(m, d, Side.Buyer) == 0, DueOn(d, Side.Buyer), d.Transport,
            seesPrice ? Total(m, d, Side.Buyer) : null, seesPrice ? Paid(d, Side.Buyer) : null);
    }
}
