using System.Security.Claims;
using static IsabgolBroker.Api.Helpers;

namespace IsabgolBroker.Api;

/// <summary>
/// Pairing lots with inquiries, and moving samples between the two sides.
/// Matched, sample sent, approved, booked. Only the broker sees both sides.
/// </summary>
public static class Matching
{
    public static void MapMatching(this RouteGroupBuilder api)
    {
        // Lots of the same product, those that fit first, then the closest purity, then the lowest price.
        api.MapGet("/inquiries/{id:guid}/candidates", (Guid id, ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (s.Inquiries.Find(i => i.Id == id && i.BrokerId == me.Id) is not { } inquiry) return NotFound();
            return Results.Ok(s.Offers
                .Where(o => o.BrokerId == me.Id && o.Open && !SameCompany(o, inquiry) && o.Grade.Product == inquiry.Grade.Product && s.LeftKg(o) > 0)
                .Where(o => !s.Matches.Exists(m => m.OfferId == o.Id && m.InquiryId == id && IsUnbooked(m)))
                .Select(o => (Offer: o, Short: GradeRules.Shortfall(o.Grade, inquiry.Grade)))
                .OrderBy(x => x.Short is not null)
                .ThenBy(x => Math.Abs((x.Offer.Grade.Purity ?? 0) - (inquiry.Grade.Purity ?? 0)))
                .ThenBy(x => x.Offer.NegotiatedPricePerKg ?? x.Offer.AskingPricePerKg)
                .Select(x => new CandidateView(ForBroker(s, x.Offer), s.LeftKg(x.Offer), x.Short is null, x.Short)));
        }));

        // The same from the other side: who could take this lot.
        api.MapGet("/offers/{id:guid}/buyers", (Guid id, ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id) is not { } offer) return NotFound();
            return Results.Ok(s.Inquiries
                .Where(i => i.BrokerId == me.Id && i.Open && !SameCompany(offer, i) && i.Grade.Product == offer.Grade.Product && s.LeftKg(i) > 0)
                .Where(i => !s.Matches.Exists(m => m.OfferId == id && m.InquiryId == i.Id && IsUnbooked(m)))
                .Select(i => (Inquiry: i, Short: GradeRules.Shortfall(offer.Grade, i.Grade)))
                .OrderBy(x => x.Short is not null)
                .ThenBy(x => Math.Abs((x.Inquiry.Grade.Purity ?? 0) - (offer.Grade.Purity ?? 0)))
                .Select(x => new WantedView(InquiryForBroker(s, x.Inquiry), s.LeftKg(x.Inquiry), x.Short is null, x.Short)));
        }));

        api.MapGet("/matches", (ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            var me = Actor(s, who);
            if (me is not null && me.Is(Role.Broker))
                return Results.Ok(s.Matches.Where(m => m.BrokerId == me.Id).OrderByDescending(m => m.CreatedAt).Select(m => MatchForBroker(s, m)));
            if (me is not null && me.Is(Role.Buyer))
                return Results.Ok(s.Matches.Where(m => (m.SampleSentAt is not null || m.Quote is not null || m.Deal is not null) && BuyerOf(s, m) == me.Id)
                    .OrderByDescending(m => m.CreatedAt).Select(m => MatchForBuyer(s, m)));
            return Forbidden();
        }));

        api.MapPost("/matches", (MatchRequest body, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            var offer = s.Offers.Find(o => o.Id == body.OfferId && o.BrokerId == me.Id && o.Open);
            var inquiry = s.Inquiries.Find(i => i.Id == body.InquiryId && i.BrokerId == me.Id && i.Open);
            if (offer is null || inquiry is null) return NotFound();
            if (SameCompany(offer, inquiry)) return Problem("This lot and this inquiry are from the same company.");
            if (offer.Grade.Product != inquiry.Grade.Product) return Problem("These are different products.");
            if (GradeRules.Shortfall(offer.Grade, inquiry.Grade) is { } shortfall && !body.AcceptLowerGrade) return Problem(shortfall + ".");
            if (s.Matches.Exists(m => m.OfferId == offer.Id && m.InquiryId == inquiry.Id && IsUnbooked(m))) return Problem("These two are already matched.", 409);
            if (QuantityProblem(s, offer, inquiry, body.QuantityKg) is { } error) return Problem(error);
            if (PricesProblem(body.BuyPricePerKg, body.SellPricePerKg) is { } priceError) return Problem(priceError);
            var match = new Match { BrokerId = me.Id, OfferId = offer.Id, InquiryId = inquiry.Id, QuantityKg = body.QuantityKg, BuyPricePerKg = body.BuyPricePerKg, SellPricePerKg = body.SellPricePerKg };
            s.Matches.Add(match);
            return Results.Ok(MatchForBroker(s, match));
        }));

        // ---------- Samples ----------

        api.MapGet("/samples", (ClaimsPrincipal who, Store store) => store.Read(s =>
        {
            var me = Actor(s, who);
            if (me is null || !(me.Is(Role.Broker) || me.Is(Role.Supplier))) return Forbidden();
            var mine = s.Samples.Select(x => (Sample: x, Offer: s.Offers.First(o => o.Id == x.OfferId))).OrderByDescending(x => x.Sample.RequestedAt);
            return me.Is(Role.Broker)
                ? Results.Ok(mine.Where(x => x.Offer.BrokerId == me.Id).Select(x => SampleForBroker(x.Sample)))
                : Results.Ok(mine.Where(x => x.Offer.SupplierId == me.Id).Select(x =>
                    new SupplierSampleView(x.Sample.Id, x.Offer.Id, x.Offer.Grade.View(), x.Offer.QuantityKg, StatusOf(x.Sample), x.Sample.RequestedAt)));
        }));

        api.MapPost("/offers/{id:guid}/sample", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            if (s.Offers.Find(o => o.Id == id && o.BrokerId == me.Id && o.Open) is null) return NotFound();
            if (s.Samples.Exists(x => x.OfferId == id)) return Problem("You already asked for a sample of this lot.", 409);
            var sample = new Sample { OfferId = id, Code = NewCode(4, c => s.Samples.Exists(x => x.Code == c)) };
            s.Samples.Add(sample);
            Notify.SampleNeeded(s, sample);
            return Results.Ok(SampleForBroker(sample));
        }));

        api.MapPost("/samples/{id:guid}/sent", (Guid id, CourierRequest body, ClaimsPrincipal who, Store store) =>
            store.Write(s => SupplierSentSample(s, Actor(s, who), id, body.Courier)));

        api.MapPost("/samples/{id:guid}/received", (Guid id, ClaimsPrincipal who, Store store) => store.Write(s =>
        {
            if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
            var sample = s.Samples.Find(x => x.Id == id && s.Offers.Exists(o => o.Id == x.OfferId && o.BrokerId == me.Id));
            if (sample is null) return NotFound();
            sample.ReceivedAt ??= DateTimeOffset.UtcNow;
            return Results.Ok(SampleForBroker(sample));
        }));

        // ---------- Moving a match along ----------

        // Bargaining: both prices and the quantity can change as often as needed, until the deal is booked.
        api.MapPut("/matches/{id:guid}/prices", (Guid id, PricesRequest body, ClaimsPrincipal who, Store store) =>
            Step(id, who, store, null, (s, match) =>
            {
                if (match.Status == MatchStatus.Booked) return "This deal is already booked.";
                if (QuantityProblem(s, s.Offers.First(o => o.Id == match.OfferId), s.Inquiries.First(i => i.Id == match.InquiryId), body.QuantityKg) is { } error) return error;
                if (PricesProblem(body.BuyPricePerKg, body.SellPricePerKg) is { } priceError) return priceError;
                (match.QuantityKg, match.BuyPricePerKg, match.SellPricePerKg) = (body.QuantityKg, body.BuyPricePerKg, body.SellPricePerKg);
                return null;
            }));

        api.MapPost("/matches/{id:guid}/send-sample", (Guid id, CourierRequest body, ClaimsPrincipal who, Store store) =>
            Step(id, who, store, MatchStatus.Matched, (s, match) =>
            {
                var sample = s.Samples.Find(x => x.OfferId == match.OfferId);
                if (sample?.ReceivedAt is null) return "You don't have a sample of this lot yet.";
                if (body.Courier?.Length > 200) return "Keep the courier details under 200 characters.";
                match.SampleId = sample.Id;
                match.SampleSentAt = DateTimeOffset.UtcNow;
                match.Courier = NullIfEmpty(body.Courier);
                match.Status = MatchStatus.SampleSent;
                Notify.SampleSent(s, match, sample.Code);
                return null;
            }));

        api.MapPost("/matches/{id:guid}/skip-sample", (Guid id, ClaimsPrincipal who, Store store) =>
            Step(id, who, store, MatchStatus.Matched, (_, match) => { match.Status = MatchStatus.Approved; return null; }));

        // The buyer answers in the app, or the broker enters an answer given by phone.
        api.MapPost("/matches/{id:guid}/verdict", (Guid id, VerdictRequest body, ClaimsPrincipal who, Store store) =>
            store.Write(s => AnswerSample(s, Actor(s, who), id, body.Approve, body.Feedback)));

        api.MapPost("/matches/{id:guid}/cancel", (Guid id, ClaimsPrincipal who, Store store) =>
            Step(id, who, store, null, (s, match) =>
            {
                if (match.Deal is { } deal && (deal.DispatchedOn is not null || deal.Payments.Count > 0))
                    return "Goods or money have already moved on this deal, so it can't be cancelled.";
                var wasBooked = match.Status == MatchStatus.Booked;
                match.Status = MatchStatus.Cancelled;
                Notify.Ended(s, match, wasBooked);
                return null;
            }));
    }

    // The next two are used by the app and by the buttons on WhatsApp.

    internal static IResult SupplierSentSample(Store s, User? me, Guid id, string? courier)
    {
        var sample = s.Samples.Find(x => x.Id == id);
        var offer = sample is null ? null : s.Offers.Find(o => o.Id == sample.OfferId);
        if (me is null || offer is null || offer.SupplierId != me.Id) return NotFound();
        if (sample!.SentAt is not null || sample.ReceivedAt is not null) return Problem("This sample is already marked as sent.", 409);
        if (courier?.Length > 200) return Problem("Keep the courier details under 200 characters.");
        sample.SentAt = DateTimeOffset.UtcNow;
        sample.SupplierCourier = NullIfEmpty(courier);
        Notify.SampleComing(s, sample);
        return Results.NoContent();
    }

    internal static IResult AnswerSample(Store s, User? me, Guid id, bool approve, string? feedback)
    {
        var match = me is null ? null : s.Matches.Find(m => m.Id == id && (BuyerOf(s, m) == me.Id || (me.Is(Role.Broker) && m.BrokerId == me.Id)));
        if (match is null || match.SampleSentAt is null) return NotFound();
        if (match.Status != MatchStatus.SampleSent) return Problem("This sample already has an answer.", 409);
        if (feedback?.Length > 500) return Problem("Keep the feedback under 500 characters.");
        match.Status = approve ? MatchStatus.Approved : MatchStatus.Rejected;
        match.Feedback = NullIfEmpty(feedback);
        if (!me!.Is(Role.Broker)) Notify.SampleAnswered(s, match);
        return Results.NoContent();
    }

    internal static IResult Step(Guid id, ClaimsPrincipal who, Store store, MatchStatus? from, Func<Store, Match, string?> change) => store.Write(s =>
    {
        if (Actor(s, who) is not { } me || !me.Is(Role.Broker)) return Forbidden();
        if (s.Matches.Find(m => m.Id == id && m.BrokerId == me.Id) is not { } match) return NotFound();
        if (from is null ? !IsActive(match) : match.Status != from) return Problem("This match has already moved on. Pull down to refresh.", 409);
        return change(s, match) is { } error ? Problem(error) : Results.Ok(MatchForBroker(s, match));
    });

    /// <summary>Still being worked out. Once it is booked, the rest of the same lot can go to the same buyer in another deal.</summary>
    internal static bool IsUnbooked(Match m) => IsActive(m) && m.Status != MatchStatus.Booked;
    internal static bool IsActive(Match m) => m.Status is not (MatchStatus.Rejected or MatchStatus.Cancelled);
    /// <summary>Null while the buyer isn't named. Never on a booked deal.</summary>
    internal static Guid? BuyerOf(Store s, Match m) => s.Inquiries.First(i => i.Id == m.InquiryId).BuyerId;
    internal static Guid? SupplierOf(Store s, Match m) => s.Offers.First(o => o.Id == m.OfferId).SupplierId;
    /// <summary>Two sides that are both still unnamed are not the same company.</summary>
    static bool SameCompany(Offer offer, Inquiry inquiry) => offer.SupplierId is { } supplier && supplier == inquiry.BuyerId;

    internal static string? QuantityProblem(Store s, Offer offer, Inquiry inquiry, long kg)
    {
        if (kg < 1) return "Enter a quantity.";
        if (kg > s.LeftKg(offer)) return $"Only {s.LeftKg(offer):N0} kg of this lot is left.";
        return kg > s.LeftKg(inquiry) ? $"The buyer needs only {s.LeftKg(inquiry):N0} kg more." : null;
    }

    static string? PricesProblem(decimal? buy, decimal? sell) => (buy is { } b && !ValidPrice(b)) || (sell is { } p && !ValidPrice(p)) ? "Enter the price per kg." : null;
    static string StatusOf(Sample x) => x.ReceivedAt is not null ? "received" : x.SentAt is not null ? "sent" : "requested";
    static BrokerSampleView SampleForBroker(Sample x) => new(x.Id, x.OfferId, x.Code, StatusOf(x), x.SupplierCourier, x.RequestedAt);

    static BrokerMatchView MatchForBroker(Store s, Match m)
    {
        var offer = s.Offers.First(o => o.Id == m.OfferId);
        var inquiry = s.Inquiries.First(i => i.Id == m.InquiryId);
        var sample = s.Samples.Find(x => x.OfferId == m.OfferId);
        return new(m.Id, m.OfferId, m.InquiryId, s.Users.Find(u => u.Id == offer.SupplierId)?.Company, s.Users.Find(u => u.Id == inquiry.BuyerId)?.Company,
            offer.Grade.View(), inquiry.Grade.View(), m.QuantityKg, offer.NegotiatedPricePerKg ?? offer.AskingPricePerKg, Text(m.Status),
            sample is null ? null : SampleForBroker(sample), m.SampleSentAt is not null, m.Courier, m.Feedback,
            Deals.QuoteOf(m), Deals.DealForBroker(m), offer.SupplierId, inquiry.BuyerId, m.CreatedAt, m.BuyPricePerKg, m.SellPricePerKg, offer.ContactName, inquiry.ContactName);
    }

    static BuyerMatchView MatchForBuyer(Store s, Match m) => new(m.Id, m.InquiryId, s.Samples.Find(x => x.Id == m.SampleId)?.Code,
        s.Offers.First(o => o.Id == m.OfferId).Grade.View(), m.QuantityKg, Text(m.Status), m.Courier, m.Feedback,
        Deals.QuoteOf(m), Deals.DealForBuyer(m), m.SampleSentAt ?? m.Quote?.SentAt ?? m.CreatedAt);
}
