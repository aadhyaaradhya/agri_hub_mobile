import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { api, type BrokerMatch, type BuyerMatch, type Candidate, type Inquiry, type MatchStatus, type Sample } from '../api';
import { ago, gradeText, KG_PER_TON, quantityText, rupees } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, T } from '../ui/basics';
import { Icon } from '../ui/icons';
import { BookForm, buyerLine, BuyerDealFacts, BuyerQuote, DealBody, dealStep, QuoteForm, quoteStep } from './Deals';
import { DealMessages } from './WhatsApp';
import { decimalText, Fact, useAction } from './shared';

const steps: { status: MatchStatus; label: string }[] = [
  { status: 'matched', label: 'Matched' }, { status: 'samplesent', label: 'Sample sent' }, { status: 'approved', label: 'Approved' }, { status: 'booked', label: 'Booked' },
];
const stepOf = (m: { status: MatchStatus }) => steps.findIndex((s) => s.status === m.status);

/** The one thing the broker has to do, or wait for, next. */
export function nextStep(m: BrokerMatch): { text: string; mine: boolean } {
  switch (m.status) {
    case 'matched':
      if (!m.sample) return { text: 'Ask for a sample', mine: true };
      if (m.sample.status === 'requested') return { text: 'Waiting for the supplier to send a sample', mine: false };
      if (m.sample.status === 'sent') return { text: 'Sample on its way to you', mine: false };
      return { text: 'Send the sample to the buyer', mine: true };
    case 'samplesent': return { text: 'Waiting for the buyer', mine: false };
    case 'approved': return quoteStep(m.quote);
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
          <Party tint={color.supply} name={match.supplierCompany} />
          <Party tint={color.demand} name={match.buyerCompany} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T size={20} weight="heavy">{quantityText(match.quantityKg)}</T>
          <T size={15} tone={color.inkSoft}>{gradeText(match.grade)}</T>
        </View>
      </View>
      {at >= 0 && <View style={{ flexDirection: 'row', gap: 4 }}>{steps.map((s, i) => <View key={s.status} style={[styles.bar, i <= at && { backgroundColor: match.status === 'booked' ? color.good : color.peacock }]} />)}</View>}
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
  const [pricing, setPricing] = useState<'quote' | 'book' | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const { sample } = match;
  const offer = offers.find((o) => o.id === match.offerId);
  const wish = inquiries.find((i) => i.id === match.inquiryId);
  const left = offer ? offer.quantityKg - offer.bookedKg : 0;
  const at = stepOf(match);
  const moved = !!match.deal && (!!match.deal.dispatchedOn || match.deal.payments.length > 0);
  const accepted = match.quote?.status === 'accepted';

  return (
    <>
      {match.status === 'booked' && <DealBody match={match} />}
      {match.status === 'booked' && <T size={20} weight="bold">Details</T>}
      <View>
        <Fact label="Supplier" value={match.supplierCompany} />
        <Fact label="Buyer" value={match.buyerCompany} />
        <Fact label="Lot" value={gradeText(match.grade)} />
        <Fact label="Asked for" value={gradeText(match.wantedGrade, true)} />
        {wish?.note ? <Fact label="Buyer's details" value={wish.note} /> : null}
        {offer?.note ? <Fact label="Supplier's details" value={offer.note} /> : null}
        {match.status !== 'booked' && <Fact label="Supplier's price" value={`${rupees(match.pricePerKg)} per kg`} />}
        {match.quote ? <Fact label="Your quote" value={`${rupees(match.quote.pricePerKg)} per kg, ${{ sent: 'no answer yet', accepted: 'accepted', declined: 'declined', callme: 'wants a call' }[match.quote.status]}`} /> : null}
        {sample ? <Fact label="Sample code" value={sample.code!} /> : null}
        {match.courier ? <Fact label="Sent to buyer by" value={match.courier} /> : null}
        {match.feedback ? <Fact label="Buyer said" value={match.feedback} /> : null}
      </View>

      {at >= 0 && match.status !== 'booked' && (
        <View style={{ gap: 8 }}>
          {steps.map((s, i) => (
            <View key={s.status} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={[styles.dot, i <= at && { backgroundColor: color.good, borderColor: color.good }]}>{i <= at && <Icon name="check" size={15} tint={color.white} stroke={3} />}</View>
              <T size={17} weight={i === at ? 'semibold' : 'regular'} tone={i <= at ? color.ink : color.inkSoft}>{s.status === 'samplesent' && i <= at && !match.sampleSent ? 'No sample needed' : s.label}</T>
            </View>
          ))}
        </View>
      )}

      <ErrorText>{error}</ErrorText>

      {match.status === 'matched' && !sample && (
        <Button label="Ask supplier for a sample" busy={busy === 'ask'} disabled={!!busy} onPress={() => run('ask', () => api.askForSample(match.offerId), 'Sample asked for')} />
      )}
      {match.status === 'matched' && sample && sample.status !== 'received' && (
        <>
          <T size={17} tone={color.inkSoft}>{sample.status === 'sent' ? `${match.supplierCompany} has sent it${sample.supplierCourier ? `: ${sample.supplierCourier}` : ''}.` : `${match.supplierCompany} can see your request, asked ${ago(sample.requestedAt)}.`} When it arrives, write {sample.code} on the packet.</T>
          <Button label="I have the sample" busy={busy === 'got'} disabled={!!busy} onPress={() => run('got', () => api.markSampleReceived(sample.id), 'Sample received')} />
        </>
      )}
      {match.status === 'matched' && sample?.status === 'received' && (
        <>
          <Field label="Courier details (optional)" placeholder="Shown to the buyer" value={courier} onChangeText={setCourier} maxLength={200} hint={`Send it with the code ${sample.code}, not the supplier's name.`} />
          <Button label="Sample sent to buyer" busy={busy === 'send'} disabled={!!busy} onPress={() => run('send', () => api.sendSample(match.id, courier), 'Buyer can now see the sample')} />
        </>
      )}
      {match.status === 'matched' && <Button look="quiet" label="Buyer doesn't need a sample" busy={busy === 'skip'} disabled={!!busy} onPress={() => run('skip', () => api.skipSample(match.id), 'Ready to book')} />}

      {match.status === 'samplesent' && (
        <>
          <T size={17} tone={color.inkSoft}>The buyer can answer in their app. If they call you instead, enter it here.</T>
          <Answer busy={busy} feedback={feedback} setFeedback={setFeedback} run={run} id={match.id} />
        </>
      )}

      {match.status === 'approved' && (accepted || pricing === 'book'
        ? <BookForm key={match.quote?.status} match={match} free={left} />
        : <Button look="quiet" label="Price agreed by phone? Book it" disabled={!!busy} onPress={() => setPricing('book')} />)}

      {at >= 0 && match.status !== 'booked' && !accepted && pricing !== 'book' && (pricing === 'quote'
        ? <QuoteForm match={match} done={() => setPricing(null)} />
        : <Button look={match.status === 'approved' && !match.quote ? 'primary' : 'quiet'} label={match.quote ? 'Send a new quote' : 'Send a price quote'} disabled={!!busy} onPress={() => setPricing('quote')} />)}

      {match.status !== 'booked' && <DealMessages matchId={match.id} />}

      {at >= 0 && !moved && (cancelling ? (
        <View style={{ gap: 10 }}>
          <T size={17}>{match.status === 'booked' ? `This frees the ${quantityText(match.quantityKg)} for other buyers.` : 'This ends the match. The lot and the inquiry stay open.'}</T>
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

/** Lots that could serve an inquiry, best first. The broker always makes the choice. */
export function FindSupply({ inquiry, done }: { inquiry: Inquiry; done: () => void }) {
  const { busy, error, run } = useAction(done);
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [tons, setTons] = useState('');
  const need = inquiry.quantityKg - inquiry.bookedKg;
  useEffect(() => { api.candidates(inquiry.id).then(setFound).catch((e: Error) => setFailed(e.message)); }, [inquiry.id]);

  if (failed) return <ErrorText>{failed}</ErrorText>;
  if (!found) return <ActivityIndicator color={color.peacock} />;
  if (!found.length) return <T size={17} tone={color.inkSoft}>No other open lot of this type right now.</T>;
  const kg = Math.round(Number(tons || 0) * KG_PER_TON);
  return (
    <>
      <View style={{ gap: 8 }}>
        <T size={20} weight="bold">Choose a lot</T>
        {found.map((c) => {
          const on = picked?.offer.id === c.offer.id;
          return (
            <Press key={c.offer.id} give={0.985} accessibilityState={{ selected: on }} style={[styles.candidate, on && { borderColor: color.peacock, backgroundColor: color.white }]}
              onPress={() => { setPicked(c); setTons(String(Math.min(need, c.leftKg) / KG_PER_TON)); }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T size={18} weight="semibold" numberOfLines={1}>{c.offer.supplierCompany}</T>
                <T size={16} tone={color.inkSoft}>{gradeText(c.offer.grade)}, {quantityText(c.leftKg)} free</T>
                {c.offer.note ? <T size={15} tone={color.inkSoft}>{c.offer.note}</T> : null}
                {!c.fits && <T size={15} weight="medium" tone={color.danger}>{c.reason}</T>}
              </View>
              <T size={18} weight="bold">{rupees(c.offer.negotiatedPricePerKg ?? c.offer.askingPricePerKg)}</T>
            </Press>
          );
        })}
      </View>
      {picked && (
        <>
          <Field label="Quantity" suffix="tons" keyboardType="decimal-pad" value={tons} onChangeText={(t) => setTons(decimalText(t, 3))} maxLength={9} hint={`The buyer needs ${quantityText(need)}`} />
          <ErrorText>{error}</ErrorText>
          <Button label={picked.fits ? `Match ${quantityText(kg)}` : `Match ${quantityText(kg)} anyway`} busy={!!busy} disabled={!kg}
            onPress={() => run('match', () => api.addMatch({ offerId: picked.offer.id, inquiryId: inquiry.id, quantityKg: kg, acceptLowerGrade: !picked.fits }), 'Matched')} />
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
