import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api, type BrokerMatch, type BuyerMatch, type Inquiry, type Grade, type Offer, isDemo, isSample, type MatchStatus, type Sample } from '../api';
import { ago, gradeText, quantityText, rupees } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, T } from '../ui/basics';
import { CertificateScreen } from './Certificate';
import { Icon } from '../ui/icons';
import { buyerLine, BuyerDealFacts, BuyerQuote, DealBody, DealForm, dealStep, QuoteForm, quoteStep } from './Deals';
import { partyName } from '../ui/rows';
import { DealMessages } from './WhatsApp';
import { Fact, PriceHistory, useAction } from './shared';

const steps: { status: MatchStatus; label: string }[] = [
  { status: 'matched', label: 'Matched' }, { status: 'samplesent', label: 'Sample sent' }, { status: 'approved', label: 'Sample approved' }, { status: 'booked', label: 'Booked' },
];
const stepOf = (m: { status: MatchStatus }) => steps.findIndex((s) => s.status === m.status);

const unnamed = (m: BrokerMatch) => (!m.supplierId && !m.buyerId ? 'both companies' : !m.supplierId ? "the supplier's company" : !m.buyerId ? "the buyer's company" : null);
const priceStep = (m: BrokerMatch) => ({ text: m.buyPricePerKg && m.sellPricePerKg ? unnamed(m) ? `Add ${unnamed(m)}, then lock the deal` : 'Lock the deal once both sides agree' : m.sellPricePerKg || m.buyPricePerKg ? 'Agree the other price' : 'Enter your prices', mine: true });
/** The broker's two prices and what is between them. */
function margin(m: BrokerMatch) {
  const [buy, sell] = m.deal ? [m.deal.buyPricePerKg, m.deal.sellPricePerKg] : [m.buyPricePerKg, m.sellPricePerKg];
  if (m.deal?.mode === 'broker' || (!buy && !sell)) return null;
  const each = [buy && `Buy ${rupees(buy)}`, sell && `sell ${rupees(sell)}`].filter(Boolean).join(', ');
  return buy && sell ? `${each}: ${rupees(Math.abs(sell - buy))} per kg ${sell < buy ? 'loss' : 'margin'}` : each;
}

/** The one thing the broker has to do, or wait for, next. */
export function nextStep(m: BrokerMatch): { text: string; mine: boolean } {
  switch (m.status) {
    case 'matched':
      if (!m.sample || m.sellPricePerKg) return priceStep(m);
      if (m.sample.status === 'requested') return { text: 'Waiting for the supplier to send a sample', mine: false };
      if (m.sample.status === 'sent') return { text: 'Sample on its way to you', mine: false };
      return { text: 'Send the sample to the buyer', mine: true };
    case 'samplesent': return { text: "Waiting for the buyer's answer on the sample", mine: false };
    case 'approved': return m.quote ? quoteStep(m.quote) : priceStep(m);
    case 'booked': return dealStep(m);
    case 'rejected': return { text: 'Buyer rejected the sample', mine: false };
    case 'cancelled': return { text: 'Cancelled', mine: false };
  }
}

export function MatchRow({ match, onPress }: { match: BrokerMatch; onPress: () => void }) {
  const next = nextStep(match);
  const at = stepOf(match);
  return (
    <Press onPress={onPress} give={0.985} style={styles.row}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Party tint={color.supply} name={partyName(match.supplierCompany, match.supplierContact)} />
          <Party tint={color.demand} name={partyName(match.buyerCompany, match.buyerContact)} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T size={20} weight="heavy">{quantityText(match.quantityKg)}</T>
          <T size={15} tone={color.inkSoft}>{gradeText(match.grade)}</T>
        </View>
      </View>
      {at >= 0 && <View style={{ flexDirection: 'row', gap: 4 }}>{steps.map((s, i) => <View key={s.status} style={[styles.bar, i <= at && { backgroundColor: match.status === 'booked' ? color.good : color.peacock }]} />)}</View>}
      {margin(match) && <T size={16}>{margin(match)}</T>}
      <T size={16} weight={next.mine ? 'semibold' : 'regular'} tone={next.mine ? color.peacock : color.inkSoft}>{next.text}</T>
    </Press>
  );
}

function Party({ tint, name }: { tint: string; name: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
      <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: tint }} />
      <T size={18} weight="semibold" numberOfLines={1} style={{ flex: 1 }}>{name}</T>
    </View>
  );
}

/** Stays open while the match moves along, so several steps can be done in one go. */
export function MatchSheet({ match: opened }: { match: BrokerMatch }) {
  const { matches, offers, inquiries } = useSession();
  const { busy, error, run } = useAction();
  const match = matches.find((m) => m.id === opened.id) ?? opened;
  const [courier, setCourier] = useState('');
  const [feedback, setFeedback] = useState('');
  const [pricing, setPricing] = useState<'quote' | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [papers, setPapers] = useState(false);
  const { sample } = match;
  const offer = offers.find((o) => o.id === match.offerId);
  const wish = inquiries.find((i) => i.id === match.inquiryId);
  const left = offer ? offer.quantityKg - offer.bookedKg : 0;
  const at = stepOf(match);
  const moved = !!match.deal && (!!match.deal.dispatchedOn || match.deal.payments.length > 0);
  const accepted = match.quote?.status === 'accepted';
  const open = at >= 0 && match.status !== 'booked';
  const need = wish ? wish.quantityKg - wish.bookedKg : 0;
  // On a phone without a server nobody would receive a quote.
  const quotes = !isDemo || isSample() || !!match.quote;
  if (papers && offer) return <CertificateScreen offer={offer} back={() => setPapers(false)} />;

  return (
    <>
      {match.status === 'booked' && <DealBody match={match} />}
      {match.status === 'booked' && <T size={20} weight="bold">Details</T>}
      <View>
        <Fact label="Supplier" value={match.supplierCompany ?? `${partyName(null, match.supplierContact)}, no company yet`} />
        {match.supplierCompany && match.supplierContact ? <Fact label="Supply came through" value={match.supplierContact} /> : null}
        <Fact label="Buyer" value={match.buyerCompany ?? `${partyName(null, match.buyerContact)}, no company yet`} />
        {match.buyerCompany && match.buyerContact ? <Fact label="Demand came through" value={match.buyerContact} /> : null}
        <Fact label="Lot" value={gradeText(match.grade)} />
        <Fact label="Asked for" value={gradeText(match.wantedGrade, true)} />
        {wish?.buyerPricePerKg ? <Fact label="Buyer's price" value={`${rupees(wish.buyerPricePerKg)} per kg`} /> : null}
        {wish?.note ? <Fact label="Buyer's details" value={wish.note} /> : null}
        {offer?.note ? <Fact label="Supplier's details" value={offer.note} /> : null}
        {match.quote ? <Fact label="Your quote" value={`${rupees(match.quote.pricePerKg)} per kg, ${{ sent: 'no answer yet', accepted: 'accepted', declined: 'declined', callme: 'wants a call' }[match.quote.status]}`} /> : null}
        {sample ? <Fact label="Sample code" value={sample.code!} /> : null}
        {match.courier ? <Fact label="Sent to buyer by" value={match.courier} /> : null}
        {match.feedback ? <Fact label="Buyer said" value={match.feedback} /> : null}
      </View>

      {open && <DealForm key={match.quote?.status} match={match} offerId={match.offerId} inquiryId={match.inquiryId} asked={match.pricePerKg} quantityKg={match.quantityKg} product={match.grade.product} free={left} need={need} />}

      <PriceHistory ids={[match.id, match.offerId, match.inquiryId]} />
      {open && <T size={20} weight="bold">{match.status === 'matched' && !sample ? 'Sample, if the buyer wants one' : 'Sample'}</T>}
      {open && (match.status !== 'matched' || !!sample) && (
        <View style={{ gap: 8 }}>
          {steps.slice(0, 3).map((s, i) => (
            <View key={s.status} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.dot, i <= at && { backgroundColor: color.good, borderColor: color.good }]}>{i <= at && <Icon name="check" size={15} tint={color.white} stroke={3} />}</View>
              <T size={17} weight={i === at ? 'semibold' : 'regular'} tone={i <= at ? color.ink : color.inkSoft}>{s.status === 'samplesent' && i <= at && !match.sampleSent ? 'No sample needed' : s.label}</T>
            </View>
          ))}
        </View>
      )}

      <ErrorText>{error}</ErrorText>

      {match.status === 'matched' && !sample && (
        <Button look="quiet" label="Ask supplier for a sample" busy={busy === 'ask'} disabled={!!busy} onPress={() => run('ask', () => api.askForSample(match.offerId), 'Sample asked for')} />
      )}
      {match.status === 'matched' && sample && sample.status !== 'received' && (
        <>
          <T size={17} tone={color.inkSoft}>{sample.status === 'sent' ? `${partyName(match.supplierCompany, match.supplierContact)} has sent it${sample.supplierCourier ? `: ${sample.supplierCourier}` : ''}.` : match.supplierCompany ? `${match.supplierCompany} can see your request, asked ${ago(sample.requestedAt)}.` : `You asked for it ${ago(sample.requestedAt)}.`} When it arrives, write {sample.code} on the packet.</T>
          <Button label="I have the sample" busy={busy === 'got'} disabled={!!busy} onPress={() => run('got', () => api.markSampleReceived(sample.id), 'Sample received')} />
        </>
      )}
      {match.status === 'matched' && sample?.status === 'received' && (
        <>
          <Field label="Courier details (optional)" placeholder="Shown to the buyer" value={courier} onChangeText={setCourier} maxLength={200} hint={`Send it with the code ${sample.code}, not the supplier's name.`} />
          <Button label="Sample sent to buyer" busy={busy === 'send'} disabled={!!busy} onPress={() => run('send', () => api.sendSample(match.id, courier), match.buyerId ? 'Buyer can now see the sample' : 'Sample marked as sent')} />
        </>
      )}

      {match.status === 'samplesent' && (
        <>
          <T size={17} tone={color.inkSoft}>{match.buyerId ? 'The buyer can answer in their app. If they call you instead, enter it here.' : 'Enter what the buyer says about the sample.'}</T>
          <Answer busy={busy} feedback={feedback} setFeedback={setFeedback} run={run} id={match.id} />
        </>
      )}

      {open && quotes && match.buyerId && !accepted && (pricing === 'quote'
        ? <QuoteForm match={match} done={() => setPricing(null)} />
        : <Button look="quiet" label={match.quote ? 'Send a new quote' : 'Send a price quote'} disabled={!!busy} onPress={() => setPricing('quote')} />)}

      {offer?.grade.product === 'husk' && at >= 0 && <Button look="quiet" label={offer.certificate ? 'Lab certificate' : 'Add lab certificate'} disabled={!!busy} onPress={() => setPapers(true)} />}

      {match.status !== 'booked' && <DealMessages matchId={match.id} />}

      {at >= 0 && !moved && (cancelling ? (
        <View style={{ gap: 10 }}>
          <T size={17}>{match.status === 'booked' ? `This frees the ${quantityText(match.quantityKg)} for other buyers.` : 'This ends the match. The supply and the demand stay open.'}</T>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button look="quiet" label="Keep it" style={{ flex: 1 }} disabled={!!busy} onPress={() => setCancelling(false)} />
            <Button look="danger" label="Cancel match" style={{ flex: 1 }} busy={busy === 'cancel'} onPress={() => run('cancel', () => api.cancelMatch(match.id), 'Match cancelled')} />
          </View>
        </View>
      ) : <Button look="danger" label="Cancel match" disabled={!!busy} onPress={() => setCancelling(true)} />)}
    </>
  );
}

function Answer({ busy, feedback, setFeedback, run, id }: { busy: string | null; feedback: string; setFeedback: (t: string) => void; run: ReturnType<typeof useAction>['run']; id: string }) {
  return (
    <>
      <Field label="Feedback (optional)" placeholder="Colour, swell, cleanliness" value={feedback} onChangeText={setFeedback} maxLength={500} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button look="danger" label="Reject" style={{ flex: 1 }} busy={busy === 'no'} disabled={!!busy} onPress={() => run('no', () => api.answerSample(id, false, feedback), 'Sample rejected')} />
        <Button label="Approve" style={{ flex: 1 }} busy={busy === 'yes'} disabled={!!busy} onPress={() => run('yes', () => api.answerSample(id, true, feedback), 'Sample approved')} />
      </View>
    </>
  );
}

type Choice = { id: string; offerId: string; inquiryId: string; grade: Grade; wanted: boolean; note: string | null; free: number; need: number; asked: number; offered: number | null; fits: boolean; reason: string | null };

/** The other side for a demand or a lot, best first, and then the prices. The trader always makes the choice. */
export function FindDeal({ inquiry, offer, done }: { inquiry?: Inquiry; offer?: Offer; done: () => void }) {
  const [found, setFound] = useState<Choice[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picked, setPicked] = useState<Choice | null>(null);
  // Read fresh, because a party can be named while this is open.
  const { offers, inquiries } = useSession();
  const nameOf = (c: Choice) => { const [i, o] = [inquiries.find((x) => x.id === c.inquiryId), offers.find((x) => x.id === c.offerId)]; return c.wanted ? partyName(i?.buyerCompany, i?.contactName) : partyName(o?.supplierCompany, o?.contactName); };
  useEffect(() => {
    const priceOf = (o: Offer) => o.negotiatedPricePerKg ?? o.askingPricePerKg;
    const search = inquiry
      ? api.candidates(inquiry.id).then((all) => all.map((c): Choice => ({ id: c.offer.id, offerId: c.offer.id, inquiryId: inquiry.id, grade: c.offer.grade, wanted: false, note: c.offer.note ?? null, free: c.leftKg, need: inquiry.quantityKg - inquiry.bookedKg, asked: priceOf(c.offer), offered: inquiry.buyerPricePerKg ?? null, fits: c.fits, reason: c.reason })))
      : api.buyersFor(offer!.id).then((all) => all.map((w): Choice => ({ id: w.inquiry.id, offerId: offer!.id, inquiryId: w.inquiry.id, grade: w.inquiry.grade, wanted: true, note: w.inquiry.note ?? null, free: offer!.quantityKg - offer!.bookedKg, need: w.leftKg, asked: priceOf(offer!), offered: w.inquiry.buyerPricePerKg ?? null, fits: w.fits, reason: w.reason })));
    search.then(setFound).catch((e: Error) => setFailed(e.message));
  }, [inquiry?.id, offer?.id, inquiry?.buyerId, offer?.supplierId]);

  if (failed) return <ErrorText>{failed}</ErrorText>;
  if (!found) return <ActivityIndicator color={color.peacock} />;
  if (!found.length) return <T size={17} tone={color.inkSoft}>{inquiry ? 'No other open lot of this type right now.' : 'No other open demand for this type right now.'}</T>;
  return (
    <>
      <View style={{ gap: 8 }}>
        <T size={20} weight="bold">{inquiry ? 'Choose a lot' : 'Choose a buyer'}</T>
        {found.map((c) => {
          const on = picked?.id === c.id;
          return (
            <Press key={c.id} give={0.985} accessibilityState={{ selected: on }} style={[styles.candidate, on && { borderColor: color.peacock, backgroundColor: color.white }]} onPress={() => setPicked(c)}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T size={18} weight="semibold" numberOfLines={1}>{nameOf(c)}</T>
                <T size={16} tone={color.inkSoft}>{gradeText(c.grade, c.wanted)}, {c.wanted ? `needs ${quantityText(c.need)}` : `${quantityText(c.free)} free`}</T>
                {c.note ? <T size={15} tone={color.inkSoft}>{c.note}</T> : null}
                {!c.fits && <T size={15} weight="medium" tone={color.danger}>{c.reason}</T>}
              </View>
              {(c.wanted ? c.offered : c.asked) ? <T size={18} weight="bold">{rupees((c.wanted ? c.offered : c.asked)!)}</T> : null}
            </Press>
          );
        })}
      </View>
      {picked && (
        <>
          <T size={20} weight="bold">Your prices</T>
          {picked.offered ? <Fact label="Buyer's price" value={`${rupees(picked.offered)} per kg`} /> : null}
          {!picked.fits && <T size={16} tone={color.danger}>{picked.reason}. You can still go on if the buyer agrees.</T>}
          <DealForm key={picked.id} offerId={picked.offerId} inquiryId={picked.inquiryId} asked={picked.asked} quantityKg={Math.min(picked.need, picked.free)} product={picked.grade.product} free={picked.free} need={picked.need} done={done}
            create={(body) => api.addMatch({ offerId: picked.offerId, inquiryId: picked.inquiryId, acceptLowerGrade: !picked.fits, ...body })} />
        </>
      )}
    </>
  );
}

// ---------- What a buyer and a supplier see ----------

export const buyerTitle = (m: BuyerMatch) => (m.deal ? 'Your deal' : m.code ? `Sample ${m.code}` : 'Your offer');

export function BuyerSampleRow({ match, onPress }: { match: BuyerMatch; onPress: () => void }) {
  const line = buyerLine(match);
  return <SampleLine title={`${gradeText(match.grade)}, ${quantityText(match.quantityKg)}`} detail={match.code ? `Sample ${match.code}` : 'No sample needed'} status={line.text} act={line.act} onPress={onPress} />;
}

export function BuyerSampleSheet({ match: opened, close }: { match: BuyerMatch; close: () => void }) {
  const { tried } = useSession();
  const { busy, error, run } = useAction(close);
  const [feedback, setFeedback] = useState('');
  const match = tried.find((m) => m.id === opened.id) ?? opened;
  return (
    <>
      {match.quote && match.status !== 'cancelled' && <BuyerQuote match={match} done={match.status === 'samplesent' ? () => {} : close} />}
      {match.deal && <BuyerDealFacts match={match} />}
      <View>
        <Fact label="Grade" value={gradeText(match.grade)} />
        <Fact label="Quantity" value={quantityText(match.quantityKg)} />
        {match.code ? <Fact label="Sample sent" value={ago(match.sentAt)} /> : null}
        {match.courier ? <Fact label="Courier" value={match.courier} /> : null}
        {match.feedback ? <Fact label="You said" value={match.feedback} /> : null}
      </View>
      {match.status === 'samplesent' && (
        <>
          <T size={20} weight="bold">How is the sample?</T>
          <T size={16} tone={color.inkSoft}>Check that the packet says {match.code}. Approving the sample is not an order yet.</T>
          <ErrorText>{error}</ErrorText>
          <Answer busy={busy} feedback={feedback} setFeedback={setFeedback} run={run} id={match.id} />
        </>
      )}
    </>
  );
}

const supplierStatus = { requested: 'Send a sample', sent: 'On its way', received: 'Received' };

export function SupplierSampleRow({ sample, onPress }: { sample: Sample; onPress: () => void }) {
  return <SampleLine title={gradeText(sample.grade!)} detail={`From your lot of ${quantityText(sample.lotKg!)}`} status={supplierStatus[sample.status]} act={sample.status === 'requested'} onPress={onPress} />;
}

export function SupplierSampleSheet({ sample, close }: { sample: Sample; close: () => void }) {
  const { me } = useSession();
  const { busy, error, run } = useAction(close);
  const [courier, setCourier] = useState('');
  return (
    <>
      <View>
        <Fact label="Lot" value={`${gradeText(sample.grade!)}, ${quantityText(sample.lotKg!)}`} />
        <Fact label="Asked" value={ago(sample.requestedAt)} />
        <Fact label="Status" value={supplierStatus[sample.status]} />
      </View>
      {sample.status === 'requested' && (
        <>
          <Field label="Courier details (optional)" value={courier} onChangeText={setCourier} maxLength={200} hint={`Send the sample to ${me?.brokerName}`} />
          <ErrorText>{error}</ErrorText>
          <Button look="supply" label="I have sent it" busy={!!busy} onPress={() => run('sent', () => api.markSampleSent(sample.id, courier), 'Marked as sent')} />
        </>
      )}
    </>
  );
}

function SampleLine({ title, detail, status, act, onPress }: { title: string; detail: string; status: string; act: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} give={0.985} style={[styles.row, act && { backgroundColor: color.peacock }]}>
      <View>
        <T size={19} weight="semibold" tone={act ? color.white : color.ink}>{title}</T>
        <T size={16} tone={act ? color.onPeacock : color.inkSoft}>{detail}</T>
        <T size={16} weight="semibold" tone={act ? '#FFC44D' : color.peacock}>{status}</T>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { backgroundColor: color.white, borderRadius: 18, padding: 16, gap: 11 },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.line },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  candidate: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: color.mist, backgroundColor: color.mist },
});
