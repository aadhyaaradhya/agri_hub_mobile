import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { api, isSample, type BrokerDeal, type BrokerMatch, type BuyerMatch, type DealMode, type Payment, type Person, type Prices, type Product, type Quote, type Sale, type Side, type Terms } from '../api';
import { sums } from '../deal';
import { day, due, gradeText, indiaDate, KG_PER_TON, quantityText, roughly, rupees, usualGst } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, Segments, T } from '../ui/basics';
import { Chip } from '../ui/grades';
import { NameParty } from './Party';
import { DealMessages } from './WhatsApp';
import { decimalText, Fact, useAction } from './shared';

export const modes: { value: DealMode; label: string }[] = [{ value: 'trader', label: 'Trader' }, { value: 'broker', label: 'Broker' }];
export const modeHint: Record<DealMode, string> = {
  trader: 'You buy and sell. You earn the difference.',
  broker: 'Both sides deal at one price. Each pays you brokerage.',
};
const left = (d: BrokerDeal, side: Side) => (side === 'buyer' ? d.buyerTotal - d.buyerPaid : d.supplierTotal - d.supplierPaid);
export const termsText = (t: Terms) => (t.kind === 'advance' ? 'in advance' : t.kind === 'delivery' ? 'on delivery' : `${t.days} days after delivery`);
export const expired = (q: Quote) => Date.parse(q.validUntil) < Date.now();
const until = (iso: string) => {
  const hours = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 3_600_000));
  return hours < 1 ? 'less than an hour' : hours < 48 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : `${Math.round(hours / 24)} days`;
};

/** What the broker has to do next on a booked deal, or is waiting for. */
export function dealStep(m: BrokerMatch): { text: string; mine: boolean } {
  const d = m.deal!;
  const toGet = left(d, 'buyer');
  const toPay = left(d, 'supplier');
  if (d.stage === 'closed') return { text: `Closed. You earned ${roughly(d.earning)}`, mine: false };
  if (d.stage === 'booked' && d.buyerTerms.kind === 'advance' && toGet > 0) return { text: `Collect ${roughly(toGet)} advance`, mine: true };
  if (d.stage === 'booked') return { text: 'Send the goods', mine: true };
  const get = due(d.buyerDueOn);
  const pay = due(d.supplierDueOn);
  if (toGet > 0 && get.now) return { text: `Collect ${roughly(toGet)}, ${get.text}`, mine: true };
  if (toPay > 0 && pay.now) return { text: `Pay supplier ${roughly(toPay)}, ${pay.text}`, mine: true };
  if (d.stage === 'dispatched') return { text: 'On the way to the buyer', mine: false };
  if (toGet > 0) return { text: `${roughly(toGet)} from buyer, ${get.text}`, mine: false };
  return { text: `${roughly(toPay)} to supplier, ${pay.text}`, mine: false };
}

export function quoteStep(q: Quote | null): { text: string; mine: boolean } {
  if (!q) return { text: 'Agree the prices', mine: true };
  if (q.status === 'accepted') return { text: `Buyer accepted ${rupees(q.pricePerKg)}. Lock the deal`, mine: true };
  if (q.status === 'declined') return { text: `Buyer declined ${rupees(q.pricePerKg)}`, mine: true };
  if (q.status === 'callme') return { text: 'Buyer wants a call about the price', mine: true };
  return expired(q) ? { text: 'Your quote expired', mine: true } : { text: `Waiting for an answer to ${rupees(q.pricePerKg)}`, mine: false };
}

// ---------- Quote ----------

const validity = [{ value: '6', label: '6 hours' }, { value: '24', label: '1 day' }, { value: '72', label: '3 days' }];

export function QuoteForm({ match, done }: { match: BrokerMatch; done: () => void }) {
  const { me } = useSession();
  const { busy, error, run } = useAction(done);
  const [mode, setMode] = useState<DealMode>(me?.dealMode ?? 'trader');
  const [price, setPrice] = useState(match.quote ? String(match.quote.pricePerKg) : '');
  const [brokerage, setBrokerage] = useState(String(me?.brokeragePerKg ?? 1));
  const [hours, setHours] = useState('24');
  const [checking, setChecking] = useState(false);
  const extra = mode === 'broker' ? Number(brokerage || 0) : 0;
  const each = Number(price || 0);

  if (checking) {
    return (
      <View style={styles.panel}>
        <T size={17} tone={color.inkSoft}>Send this price to</T>
        <T size={26} weight="bold">{match.buyerCompany}</T>
        <T size={40} weight="heavy" tone={color.peacock}>{rupees(each)} <T size={18} tone={color.inkSoft}>per kg</T></T>
        <T size={16} tone={color.inkSoft}>{extra ? `Plus ${rupees(extra)} per kg brokerage. ` : ''}{quantityText(match.quantityKg)} comes to {rupees(match.quantityKg * (each + extra))}, before GST. Only this buyer sees it.</T>
        <ErrorText>{error}</ErrorText>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button look="danger" label="Back" style={{ flex: 1 }} disabled={!!busy} onPress={() => setChecking(false)} />
          <Button label="Send quote" style={{ flex: 1 }} busy={!!busy} onPress={() => run('quote', () => api.sendQuote(match.id, { pricePerKg: each, brokeragePerKg: extra, validHours: Number(hours) }), 'Quote sent')} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.panel}>
      <Segments value={mode} onChange={setMode} options={modes} />
      <Field label="Price for this buyer" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={price} onChangeText={(t) => setPrice(decimalText(t, 2))} maxLength={8} hint={`The supplier's price is ${rupees(match.pricePerKg)}`} />
      {mode === 'broker' && <Field label="Buyer's brokerage" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={brokerage} onChangeText={(t) => setBrokerage(decimalText(t, 2))} maxLength={6} />}
      <View style={{ gap: 8 }}>
        <T size={15} weight="medium" tone={color.inkSoft}>Price holds for</T>
        <Segments value={hours} onChange={setHours} options={validity} />
      </View>
      <Button label="Check and send" disabled={!each} onPress={() => setChecking(true)} />
    </View>
  );
}

// ---------- Booking ----------

function TermsPicker({ label, value, onChange }: { label: string; value: Terms; onChange: (t: Terms) => void }) {
  const [other, setOther] = useState(false);
  const is = (kind: Terms['kind'], days = 0) => !other && value.kind === kind && value.days === days;
  const pick = (kind: Terms['kind'], days = 0) => { setOther(false); onChange({ kind, days }); };
  return (
    <View style={{ gap: 8 }}>
      <T size={15} weight="medium" tone={color.inkSoft}>{label}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label="Advance" on={is('advance')} onPress={() => pick('advance')} />
        <Chip label="On delivery" on={is('delivery')} onPress={() => pick('delivery')} />
        {[7, 15, 30].map((d) => <Chip key={d} label={`${d} days`} on={is('days', d)} onPress={() => pick('days', d)} />)}
        <Chip label="Other" on={other} onPress={() => { setOther(true); onChange({ kind: 'days', days: 0 }); }} />
      </View>
      {other && <Field label="Days after delivery" keyboardType="number-pad" autoFocus value={value.days ? String(value.days) : ''} onChangeText={(t) => onChange({ kind: 'days', days: Number(t.replace(/\D/g, '')) })} maxLength={3} hint="Up to 180" />}
    </View>
  );
}

/**
 * Where a trader makes the deal: what you pay the supplier, what the buyer pays you, and your margin between them.
 * Both prices can change as often as the bargaining needs. Locking the deal fixes them.
 * With `create` the match is only made when something is saved.
 */
export function DealForm({ match, create, offerId, inquiryId, asked, quantityKg, product, free, need, done }: {
  match?: BrokerMatch; create?: (body: Prices & { quantityKg: number }) => Promise<{ id: string }>; offerId: string; inquiryId: string;
  asked: number; quantityKg: number; product: Product; free: number; need: number; done?: () => void;
}) {
  const { me, offers, inquiries } = useSession();
  const lot = offers.find((o) => o.id === offerId), wish = inquiries.find((i) => i.id === inquiryId);
  const [noSupplier, noBuyer] = [!lot?.supplierId, !wish?.buyerId];
  const { busy, error, run } = useAction(done);
  const made = useRef(match?.id ?? null);
  const agreed = match?.quote?.status === 'accepted' ? match.quote : null;
  const [mode, setMode] = useState<DealMode>(agreed ? (agreed.brokeragePerKg ? 'broker' : 'trader') : me?.dealMode ?? 'trader');
  const [tons, setTons] = useState(String((agreed?.quantityKg ?? quantityKg) / KG_PER_TON));
  const [buy, setBuy] = useState(String(match?.buyPricePerKg ?? asked));
  const [sell, setSell] = useState(agreed ? String(agreed.pricePerKg) : match?.sellPricePerKg ? String(match.sellPricePerKg) : '');
  const [fromBuyer, setFromBuyer] = useState(agreed ? String(agreed.brokeragePerKg) : String(me?.brokeragePerKg ?? 1));
  const [fromSupplier, setFromSupplier] = useState(String(me?.brokeragePerKg ?? 1));
  const [gst, setGst] = useState(String(usualGst[product]));
  const [brokerageGst, setBrokerageGst] = useState('');
  const [buyerTerms, setBuyerTerms] = useState<Terms>({ kind: 'delivery', days: 0 });
  const [supplierTerms, setSupplierTerms] = useState<Terms>({ kind: 'delivery', days: 0 });
  const [more, setMore] = useState(false);

  const broker = mode === 'broker';
  const kg = agreed?.quantityKg ?? Math.round(Number(tons || 0) * KG_PER_TON);
  const tooMuch = kg > Math.min(free, need);
  const booking = {
    quantityKg: kg, mode,
    buyPricePerKg: Number((broker ? sell : buy) || 0), sellPricePerKg: Number(sell || 0),
    buyerBrokeragePerKg: broker ? Number(fromBuyer || 0) : 0, supplierBrokeragePerKg: broker ? Number(fromSupplier || 0) : 0,
    gstPercent: Number(gst || 0), brokerageGstPercent: broker ? Number(brokerageGst || 0) : 0, buyerTerms, supplierTerms,
  };
  const result = sums(booking);
  const priced = kg > 0 && booking.buyPricePerKg > 0 && booking.sellPricePerKg > 0;
  const termsReady = [buyerTerms, supplierTerms].every((t) => t.kind !== 'days' || (t.days >= 1 && t.days <= 180));
  const margin = kg ? result.earning / kg : 0;
  const missing = [noSupplier && "the supplier's company", noBuyer && "the buyer's company", !kg && 'quantity', !booking.buyPricePerKg && !broker && 'your buying price', !booking.sellPricePerKg && (broker ? 'deal price' : 'your selling price'), !termsReady && 'days for payment'].filter(Boolean);
  const prices = { quantityKg: kg, buyPricePerKg: booking.buyPricePerKg || null, sellPricePerKg: booking.sellPricePerKg || null };

  /** Makes the match the first time, and after that only updates it. */
  const keep = async () => {
    if (made.current) await api.setPrices(made.current, prices);
    else made.current = (await create!(prices)).id;
    return made.current;
  };

  return (
    <View style={{ gap: 16 }}>
      {agreed ? <View><Fact label="Quantity" value={quantityText(agreed.quantityKg)} /><Fact label="Price the buyer accepted" value={`${rupees(agreed.pricePerKg)} per kg`} /></View>
        : <Field label="Quantity" suffix="tons" keyboardType="decimal-pad" value={tons} onChangeText={(t) => setTons(decimalText(t, 3))} maxLength={9}
            hint={tooMuch ? `Too much. ${quantityText(free)} of the lot is free, and the buyer needs ${quantityText(need)}` : `${quantityText(free)} of the lot is free, the buyer needs ${quantityText(need)}`} hintTone={tooMuch ? color.danger : color.inkSoft} />}
      {!broker && <Field label="You buy at" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={buy} onChangeText={(t) => setBuy(decimalText(t, 2))} maxLength={8} hint={`What you pay ${lot?.supplierCompany ?? lot?.contactName ?? 'the supplier'}. Their price: ${rupees(asked)}`} />}
      {!agreed && <Field label={broker ? 'Deal price for both sides' : 'You sell at'} prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={sell} onChangeText={(t) => setSell(decimalText(t, 2))} maxLength={8} hint={broker ? 'The one price both sides agreed.' : `What ${wish?.buyerCompany ?? wish?.contactName ?? 'the buyer'} pays you`} />}
      {broker && (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {!agreed && <Field label="From buyer" prefix="₹" suffix="/kg" keyboardType="decimal-pad" value={fromBuyer} onChangeText={(t) => setFromBuyer(decimalText(t, 2))} maxLength={6} style={{ flex: 1 }} />}
          <Field label="From supplier" prefix="₹" suffix="/kg" keyboardType="decimal-pad" value={fromSupplier} onChangeText={(t) => setFromSupplier(decimalText(t, 2))} maxLength={6} style={{ flex: 1 }} />
        </View>
      )}
      {priced && (
        <View style={styles.result}>
          <T size={16} tone={color.onPeacock}>{result.earning < 0 ? 'You lose' : broker ? 'Your brokerage' : 'Your margin'}</T>
          <T size={36} weight="heavy" tone={result.earning < 0 ? '#FF8DB5' : '#FFC44D'}>{rupees(Math.abs(result.earning))}</T>
          <T size={16} tone={color.onPeacock}>{`${rupees(Math.abs(margin))} per kg, before tax and other costs`}</T>
          <View style={{ marginTop: 8 }}>
            <Line label={`Buyer pays you, with ${booking.gstPercent}% GST`} value={rupees(result.buyerTotal)} />
            <Line label="You pay the supplier" value={rupees(result.supplierTotal)} />
          </View>
        </View>
      )}
      {!broker && <T size={15} tone={color.inkSoft}>Only you see both prices. The supplier and the buyer never see each other's.</T>}

      <Press onPress={() => setMore(!more)} accessibilityLabel={more ? 'Hide GST and payment terms' : 'Change GST and payment terms'} style={styles.panel}>
        <T size={16} weight="semibold">GST and payment terms</T>
        <T size={16} tone={color.inkSoft}>{`${booking.gstPercent}% GST. Buyer pays ${termsText(buyerTerms)}, you pay ${termsText(supplierTerms)}.`}</T>
        <T size={16} weight="semibold" tone={color.peacock}>{more ? 'Hide' : 'Change'}</T>
      </Press>
      {more && (
        <>
          <Field label="GST on goods" suffix="%" keyboardType="decimal-pad" value={gst} onChangeText={(t) => setGst(decimalText(t, 2))} maxLength={5}
            hint={product === 'seed' ? 'Seed has been exempt since 1 November 2026' : product === 'khakha' || product === 'chit' ? `Check the rate for ${product} with your CA` : 'Husk and powder are at 5%'} />
          <TermsPicker label="Buyer pays you" value={buyerTerms} onChange={setBuyerTerms} />
          <TermsPicker label="You pay the supplier" value={supplierTerms} onChange={setSupplierTerms} />
          <View style={{ gap: 8 }}>
            <T size={15} weight="medium" tone={color.inkSoft}>In this deal you are a</T>
            <Segments value={mode} onChange={setMode} options={agreed?.brokeragePerKg ? modes.slice(1) : modes} />
            <T size={16} tone={color.inkSoft}>{modeHint[mode]}</T>
          </View>
          {broker && <Field label="GST on your brokerage" suffix="%" keyboardType="decimal-pad" value={brokerageGst} onChangeText={(t) => setBrokerageGst(decimalText(t, 2))} maxLength={5} hint="Brokerage is a service, usually at 18%. Confirm with your CA, then enter it." />}
        </>
      )}

      {noSupplier && <NameParty side="supplier" id={offerId} not={wish?.buyerId} />}
      {noBuyer && <NameParty side="buyer" id={inquiryId} not={lot?.supplierId} />}
      <ErrorText>{error}</ErrorText>
      {missing.length > 0 && <T size={15} tone={color.inkSoft}>{`To lock the deal, still needed: ${missing.join(', ')}`}</T>}
      <Button label={priced && result.earning < 0 ? 'Lock the deal at a loss' : 'Lock the deal'} busy={busy === 'lock'} disabled={noSupplier || noBuyer || !priced || !termsReady || tooMuch || !!busy}
        onPress={() => run('lock', async () => { const id = await keep(); await api.book(id, booking); }, `Deal locked: ${quantityText(kg)}`)} />
      {!agreed && <Button look="quiet" label="Save, not final yet" busy={busy === 'save'} disabled={!kg || tooMuch || !!busy} onPress={() => run('save', keep, 'Prices saved')} />}
      <T size={15} tone={color.inkSoft}>Locking fixes both prices. Until then, change them as often as you like.</T>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T size={16} tone={color.onPeacock}>{label}</T><T size={17} weight="semibold" tone={color.white}>{value}</T></View>;
}

// ---------- A booked deal ----------

export function DealBody({ match }: { match: BrokerMatch }) {
  const { people, me } = useSession();
  const { busy, error, run } = useAction();
  const [adding, setAdding] = useState<Side | null>(null);
  const [transport, setTransport] = useState('');
  const deal = match.deal!;
  const buyer = people.find((p) => p.id === match.buyerId);
  const noAdvance = deal.buyerTerms.kind === 'advance' && left(deal, 'buyer') > 0;
  return (
    <>
      <View style={styles.result}>
        <T size={16} tone={color.onPeacock}>{deal.stage === 'closed' ? 'You earned' : 'You earn on this deal'}</T>
        <T size={40} weight="heavy" tone={deal.earning < 0 ? '#FF8DB5' : '#FFC44D'}>{rupees(deal.earning)}</T>
        <T size={15} tone={color.onPeacockSoft}>{deal.mode === 'trader' ? `Bought at ${rupees(deal.buyPricePerKg)}, sold at ${rupees(deal.sellPricePerKg)} per kg` : `${rupees(deal.sellPricePerKg)} per kg, brokerage ${rupees(deal.buyerBrokeragePerKg)} and ${rupees(deal.supplierBrokeragePerKg)}`}</T>
      </View>

      <Balance title={`From ${match.buyerCompany}`} total={deal.buyerTotal} paid={deal.buyerPaid} dueOn={deal.buyerDueOn} terms={deal.buyerTerms} fill={color.demand} />
      <Balance title={`To ${match.supplierCompany}`} total={deal.supplierTotal} paid={deal.supplierPaid} dueOn={deal.supplierDueOn} terms={deal.supplierTerms} fill={color.supply} />

      {adding ? <PaymentForm match={match} side={adding} done={() => setAdding(null)} /> : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {left(deal, 'buyer') > 0 && <Button label="Money received" look="demand" style={{ flex: 1, paddingHorizontal: 8 }} onPress={() => setAdding('buyer')} />}
          {left(deal, 'supplier') > 0 && <Button label="Money paid" look="supply" style={{ flex: 1, paddingHorizontal: 8 }} onPress={() => setAdding('supplier')} />}
        </View>
      )}
      {buyer && left(deal, 'buyer') > 0 && due(deal.buyerDueOn).now && !adding && <Remind match={match} buyer={buyer} from={me?.name ?? ''} />}

      <View style={{ gap: 12 }}>
        <T size={20} weight="bold">Goods</T>
        <View>
          <Fact label="Booked" value={day(deal.bookedOn)} />
          {deal.dispatchedOn && <Fact label="Dispatched" value={day(deal.dispatchedOn)} />}
          {deal.transport && <Fact label="Transport" value={deal.transport} />}
          {deal.deliveredOn && <Fact label="Delivered" value={day(deal.deliveredOn)} />}
        </View>
        <ErrorText>{error}</ErrorText>
        {deal.stage === 'booked' && (
          <>
            <Field label="Transport details (optional)" placeholder="Vehicle or LR number" value={transport} onChangeText={setTransport} maxLength={200} hint="The buyer sees this, so leave out the supplier's name" />
            {noAdvance && <T size={16} weight="medium" tone={color.danger}>The buyer agreed to pay in advance and hasn't paid in full.</T>}
            <Button label={noAdvance ? 'Dispatch anyway' : 'Goods dispatched'} look={noAdvance ? 'danger' : 'primary'} busy={busy === 'go'} disabled={!!busy} onPress={() => run('go', () => api.dispatch(match.id, { transport, withoutAdvance: noAdvance }), 'Marked as dispatched')} />
          </>
        )}
        {deal.stage === 'dispatched' && <Button label="Goods delivered" busy={busy === 'done'} disabled={!!busy} onPress={() => run('done', () => api.markDelivered(match.id), 'Marked as delivered')} />}
      </View>

      <DealMessages matchId={match.id} />

      {deal.payments.length > 0 && (
        <View style={{ gap: 4 }}>
          <T size={20} weight="bold">Payments</T>
          {deal.payments.map((p) => <PaymentRow key={p.id} payment={p} matchId={match.id} />)}
        </View>
      )}
    </>
  );
}

function Balance({ title, total, paid, dueOn, terms, fill }: { title: string; total: number; paid: number; dueOn: string | null; terms: Terms; fill: string }) {
  const rest = total - paid;
  const when = due(dueOn);
  const width = useSharedValue(0);
  useEffect(() => { width.value = withSpring((paid / total) * 100, { damping: 18, stiffness: 90 }); }, [paid, total, width]);
  const bar = useAnimatedStyle(() => ({ width: `${Math.max(0, Math.min(100, width.value))}%` }));
  return (
    <View style={{ gap: 6 }}>
      <T size={17} weight="semibold" numberOfLines={1}>{title}</T>
      <View style={styles.track}><Animated.View style={[{ height: 12, borderRadius: 6, backgroundColor: fill }, bar]} /></View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
        <T size={16} tone={color.inkSoft}>{rupees(paid)} of {rupees(total)}</T>
        <T size={16} weight="semibold" tone={rest === 0 ? color.good : when.late ? color.danger : color.ink}>{rest === 0 ? 'Paid' : when.text}</T>
      </View>
      {rest > 0 && <T size={15} tone={color.inkSoft}>{rupees(rest)} left, payable {termsText(terms)}</T>}
    </View>
  );
}

const days = [{ value: '0', label: 'Today' }, { value: '1', label: 'Yesterday' }, { value: '2', label: '2 days ago' }];

function PaymentForm({ match, side, done }: { match: BrokerMatch; side: Side; done: () => void }) {
  const { busy, error, run } = useAction(done);
  const deal = match.deal!;
  const rest = left(deal, side);
  const [amount, setAmount] = useState(String(rest));
  const [when, setWhen] = useState('0');
  const [reference, setReference] = useState('');
  const value = Number(amount || 0);
  const ahead = side === 'supplier' && deal.supplierPaid + value > deal.buyerPaid;
  const short = deal.supplierPaid + value - deal.buyerPaid;
  return (
    <View style={styles.panel}>
      <T size={20} weight="bold">{side === 'buyer' ? 'Money received' : 'Money paid'}</T>
      <Field label="Amount" prefix="₹" keyboardType="decimal-pad" value={amount} onChangeText={(t) => setAmount(decimalText(t, 2))} maxLength={14} hint={value > rest ? `Only ${rupees(rest)} is left` : `${rupees(rest)} is left`} hintTone={value > rest ? color.danger : color.inkSoft} />
      <Segments value={when} onChange={setWhen} options={days} />
      <Field label="Bank reference (optional)" placeholder="UTR or cheque number" value={reference} onChangeText={setReference} maxLength={100} />
      {ahead && <T size={16} weight="medium" tone={color.danger}>This is {rupees(short)} more than the buyer has paid you for this deal.</T>}
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button look="danger" label="Back" style={{ flex: 1 }} disabled={!!busy} onPress={done} />
        <Button label={ahead ? 'Save anyway' : 'Save'} style={{ flex: 1 }} busy={!!busy} disabled={!value || value > rest}
          onPress={() => run('pay', () => api.addPayment(match.id, { side, amount: value, paidOn: indiaDate(Number(when)), reference, aheadOfBuyer: ahead }), side === 'buyer' ? 'Money received' : 'Payment saved')} />
      </View>
      <T size={15} tone={color.inkSoft}>This only records it. The transfer itself happens in your bank.</T>
    </View>
  );
}

function PaymentRow({ payment, matchId }: { payment: Payment; matchId: string }) {
  const { busy, error, run } = useAction();
  const [asking, setAsking] = useState(false);
  const got = payment.side === 'buyer';
  return (
    <View style={styles.payment}>
      <Press give={0.985} onPress={() => setAsking(!asking)} accessibilityLabel={`${got ? 'Received' : 'Paid'} ${rupees(payment.amount)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
        <View style={{ flex: 1 }}>
          <T size={17} weight="medium">{got ? 'Received' : 'Paid out'}</T>
          <T size={15} tone={color.inkSoft}>{day(payment.paidOn)}{payment.reference ? `, ${payment.reference}` : ''}</T>
        </View>
        <T size={18} weight="bold">{rupees(payment.amount)}</T>
      </Press>
      {asking && <Button look="danger" label="Remove, entered by mistake" busy={!!busy} onPress={() => run('remove', () => api.removePayment(matchId, payment.id), 'Payment removed')} />}
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

/** Opens WhatsApp with the message ready. The broker reads it and presses send. */
function Remind({ match, buyer, from }: { match: BrokerMatch; buyer: Person; from: string }) {
  const { notify } = useSession();
  const deal = match.deal!;
  const amount = rupees(left(deal, 'buyer'));
  const goods = `${gradeText(match.grade)}, ${quantityText(match.quantityKg)}`;
  const on = deal.buyerDueOn;
  // Buyers registered in Gujarat get Gujarati, others English.
  const text = buyer.gstin.startsWith('24')
    ? `નમસ્તે ${buyer.name},\nઇસબગોલ (${goods}) ના સોદાના ${amount} ચૂકવવાના બાકી છે${on ? `. ચુકવણીની તારીખ: ${day(on)}` : ''}.\nઅનુકૂળતાએ ચુકવણી કરી જણાવશો.\nઆભાર,\n${from}`
    : `Hello ${buyer.name},\nA payment of ${amount} is pending for isabgol (${goods})${on ? `, due on ${day(on)}` : ''}.\nPlease let me know once it is done.\nThank you,\n${from}`;
  const send = () => {
    if (isSample()) return notify('In the real app this opens WhatsApp');
    Linking.openURL(`https://wa.me/91${buyer.phone}?text=${encodeURIComponent(text)}`).catch(() => notify("Couldn't open WhatsApp"));
  };
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.bubble}><T size={16}>{text}</T></View>
      <Button look="quiet" label="Remind on WhatsApp" onPress={send} />
    </View>
  );
}

// ---------- Money ----------

export function MoneyCard({ onPress }: { onPress: () => void }) {
  const { money } = useSession();
  if (!money || !(money.toReceive || money.toPay || money.earnedOnClosed)) return null;
  return (
    <Press onPress={onPress} give={0.985} accessibilityLabel="See your money" style={styles.money}>
      <Sum label="To receive" value={money.toReceive} late={money.receiveOverdue} tone={color.demandInk} />
      <View style={{ width: 1, backgroundColor: color.line }} />
      <Sum label="To pay" value={money.toPay} late={money.payOverdue} tone={color.supplyInk} />
    </Press>
  );
}

function Sum({ label, value, late, tone }: { label: string; value: number; late: number; tone: string }) {
  return (
    <View style={{ flex: 1 }}>
      <T size={16} tone={color.inkSoft}>{label}</T>
      <T size={25} weight="heavy" tone={tone} numberOfLines={1} adjustsFontSizeToFit>{roughly(value)}</T>
      <T size={15} weight={late ? 'semibold' : 'regular'} tone={late ? color.danger : color.inkSoft}>{late ? `${roughly(late)} late` : 'Nothing late'}</T>
    </View>
  );
}

export function MoneySheet({ openMatch }: { openMatch: (m: BrokerMatch) => void }) {
  const { money, matches } = useSession();
  const running = matches.filter((m) => m.deal && m.status === 'booked');
  const list = (side: Side) => running.filter((m) => left(m.deal!, side) > 0)
    .map((m) => ({ match: m, amount: left(m.deal!, side), on: side === 'buyer' ? m.deal!.buyerDueOn : m.deal!.supplierDueOn, name: side === 'buyer' ? m.buyerCompany : m.supplierCompany }))
    .sort((a, b) => (a.on ?? '9999').localeCompare(b.on ?? '9999'));
  if (!money) return null;
  return (
    <>
      <View style={styles.result}>
        <T size={16} tone={color.onPeacock}>Suppliers' money you're holding</T>
        <T size={40} weight="heavy" tone="#FFC44D">{rupees(money.heldForSuppliers)}</T>
        <T size={15} tone={color.onPeacockSoft}>Buyers have paid you this and it is still owed to suppliers</T>
      </View>
      <View>
        <Fact label="Earned on closed deals" value={rupees(money.earnedOnClosed)} />
        <Fact label="Expected on running deals" value={rupees(money.earningOnRunning)} />
      </View>
      {(['buyer', 'supplier'] as const).map((side) => (
        <View key={side} style={{ gap: 6 }}>
          <T size={20} weight="bold">{side === 'buyer' ? 'To receive' : 'To pay'}</T>
          {list(side).length === 0 && <T size={16} tone={color.inkSoft}>Nothing pending</T>}
          {list(side).map((x) => {
            const when = due(x.on);
            return (
              <Press key={x.match.id} give={0.985} onPress={() => openMatch(x.match)} style={styles.owed}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={17} weight="semibold" numberOfLines={1}>{x.name}</T>
                  <T size={15} tone={when.late ? color.danger : color.inkSoft}>{when.text}</T>
                </View>
                <T size={18} weight="bold">{rupees(x.amount)}</T>
              </Press>
            );
          })}
        </View>
      ))}
    </>
  );
}

/** One party's account with the broker. A company that sells and buys has one for each side, and what is left between the two. */
export function Ledger({ person }: { person: Person }) {
  const { matches } = useSession();
  const accounts = (['supplier', 'buyer'] as const).map((side) => {
    const deals = matches.filter((m) => m.status === 'booked' && m.deal && (side === 'buyer' ? m.buyerId : m.supplierId) === person.id);
    return {
      side, deals: deals.length,
      total: deals.reduce((sum, m) => sum + (side === 'buyer' ? m.deal!.buyerTotal : m.deal!.supplierTotal), 0),
      rest: deals.reduce((sum, m) => sum + left(m.deal!, side), 0),
      late: deals.filter((m) => left(m.deal!, side) > 0 && due(side === 'buyer' ? m.deal!.buyerDueOn : m.deal!.supplierDueOn).late).length,
    };
  }).filter((x) => x.deals);
  if (!accounts.length) return null;
  const two = accounts.length === 2;
  const net = two ? accounts[1].rest - accounts[0].rest : 0;
  return (
    <>
      {accounts.map(({ side, deals, total, rest, late }) => (
        <View key={side}>
          <T size={20} weight="bold">{!two ? 'Account' : side === 'buyer' ? 'What they bought' : 'What they sold'}</T>
          <Fact label="Deals" value={`${deals}${late ? `, ${late} with late payment` : ''}`} />
          <Fact label="Total" value={rupees(total)} />
          <Fact label={side === 'buyer' ? 'Received' : 'Paid'} value={rupees(total - rest)} />
          <Fact label="Balance" value={rupees(rest)} />
        </View>
      ))}
      {two && accounts.every((x) => x.rest > 0) && <T size={16}>{Math.abs(net) < 0.01 ? 'They owe you as much as you owe them.' : net > 0 ? `Both together, they owe you ${rupees(net)}.` : `Both together, you owe them ${rupees(-net)}.`} Every payment is still entered on its own deal.</T>}
    </>
  );
}

// ---------- What a buyer and a supplier see ----------

const goods = { booked: 'Booked, not sent yet', dispatched: 'On the way', delivered: 'Delivered' };
const payment = (paid: boolean, on: string | null) => (paid ? 'Paid' : `Payment pending, ${due(on).text}`);

export function BuyerQuote({ match, done }: { match: BuyerMatch; done: () => void }) {
  const { me } = useSession();
  const { busy, error, run } = useAction(done);
  const q = match.quote!;
  const open = match.status !== 'cancelled' && match.status !== 'rejected' && match.status !== 'booked' && (q.status === 'sent' || q.status === 'callme') && !expired(q);
  const answer = { sent: expired(q) ? 'This price has expired' : `Holds for ${until(q.validUntil)}`, accepted: 'You accepted this price', declined: 'You declined this price', callme: `${me?.brokerName} will call you` }[q.status];
  return (
    <View style={styles.result}>
      <T size={16} tone={color.onPeacock}>Your price from {me?.brokerName}</T>
      <T size={48} weight="heavy" tone="#FFC44D">{rupees(q.pricePerKg)} <T size={18} tone={color.onPeacock}>per kg</T></T>
      <T size={16} tone={color.onPeacock}>{q.brokeragePerKg ? `Plus ${rupees(q.brokeragePerKg)} per kg brokerage. ` : ''}{quantityText(q.quantityKg)} comes to {rupees(q.total)}, before GST.</T>
      <T size={16} weight="semibold" tone={color.white}>{answer}</T>
      {error && <T size={16} weight="medium" tone="#FF8DB5">{error}</T>}
      {open && (
        <View style={{ gap: 10, marginTop: 10 }}>
          <Button look="supply" label="Accept price" busy={busy === 'yes'} disabled={!!busy} onPress={() => run('yes', () => api.answerQuote(match.id, 'accepted'), 'Price accepted')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {q.status === 'sent' && <Button look="quiet" label="Call me" style={{ flex: 1 }} busy={busy === 'call'} disabled={!!busy} onPress={() => run('call', () => api.answerQuote(match.id, 'callme'), `${me?.brokerName} will call you`)} />}
            <Button look="quiet" label="Decline" style={{ flex: 1 }} busy={busy === 'no'} disabled={!!busy} onPress={() => run('no', () => api.answerQuote(match.id, 'declined'), 'Price declined')} />
          </View>
        </View>
      )}
    </View>
  );
}

export function BuyerDealFacts({ match }: { match: BuyerMatch }) {
  const d = match.deal!;
  return (
    <View>
      <Fact label="Goods" value={goods[d.stage]} />
      {d.transport ? <Fact label="Transport" value={d.transport} /> : null}
      <Fact label="Payment" value={payment(d.paid, d.dueOn)} />
      {d.total !== null ? <Fact label="Amount" value={rupees(d.total)} /> : null}
      {d.total !== null && !d.paid ? <Fact label="Paid so far" value={rupees(d.paidAmount ?? 0)} /> : null}
    </View>
  );
}

export function SaleRow({ sale }: { sale: Sale }) {
  return (
    <View style={styles.sale}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <T size={18} weight="semibold" style={{ flex: 1 }}>{gradeText(sale.grade)}</T>
        <T size={18} weight="heavy">{quantityText(sale.quantityKg)}</T>
      </View>
      <T size={16} tone={color.inkSoft}>{goods[sale.stage]}</T>
      <T size={16} weight="semibold" tone={sale.paid ? color.good : color.supplyInk}>{payment(sale.paid, sale.dueOn)}</T>
    </View>
  );
}

/** One line on where a buyer's deal stands, and whether they need to act. */
export function buyerLine(m: BuyerMatch): { text: string; act: boolean } {
  if (m.status === 'cancelled') return { text: 'No longer available', act: false };
  if (m.status === 'rejected') return { text: 'You rejected the sample', act: false };
  if (m.deal) return { text: m.deal.paid ? `${goods[m.deal.stage]}, paid` : `${goods[m.deal.stage]}. Payment ${due(m.deal.dueOn).text}`, act: !m.deal.paid && due(m.deal.dueOn).now };
  if (m.quote?.status === 'sent' && !expired(m.quote)) return { text: 'Your price is ready', act: true };
  if (m.status === 'samplesent') return { text: 'Tell us about the sample', act: true };
  if (m.quote?.status === 'accepted') return { text: 'Price accepted, booking next', act: false };
  if (m.quote?.status === 'callme') return { text: 'You will get a call', act: false };
  return { text: 'Price coming soon', act: false };
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#F2F7F6', borderRadius: 20, padding: 16, gap: 14 },
  result: { backgroundColor: color.peacock, borderRadius: 22, padding: 18, gap: 4 },
  track: { height: 12, borderRadius: 6, backgroundColor: color.mist, overflow: 'hidden' },
  payment: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.line, gap: 8 },
  bubble: { backgroundColor: color.goodSoft, borderRadius: 16, borderBottomRightRadius: 4, padding: 14 },
  money: { flexDirection: 'row', gap: 16, backgroundColor: color.white, borderRadius: 20, padding: 16 },
  owed: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  sale: { backgroundColor: color.white, borderRadius: 18, padding: 16, gap: 2 },
});
