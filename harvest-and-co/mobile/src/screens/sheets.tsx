import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import app from '../../app.json';
import { api, isDemo, isSample, type Contact, type Grade, type Inquiry, type Offer, type Person, type PartyRole } from '../api';
import { ago, day, gradeText, gstState, isMobile, isValidGstin, KG_PER_LOT, KG_PER_TON, lotsText, mobileDigits, quantityText, rupees } from '../format';
import { isAdmin, isBroker, isSupplier, useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, Segments, T } from '../ui/basics';
import { BackupPanel } from '../ui/backup';
import { blankCompany, CompanyFields, companyReady, StillNeeded } from '../ui/companyForm';
import { Chip, GradePicker, gradeReady } from '../ui/grades';
import { roleLabel } from '../ui/rows';
import { Ledger, modeHint, modes } from './Deals';
import { CertificateScreen } from './Certificate';
import { FindDeal } from './Matches';
import { ContactFields, Invite, likelyLanguage } from './WhatsApp';
import { decimalText, Fact, PriceHistory, useAction } from './shared';

type Unit = 'lot' | 'ton' | 'kg';
const inKg: Record<Unit, number> = { lot: KG_PER_LOT, ton: KG_PER_TON, kg: 1 };
/** Add supply or add demand. A broker also picks whose it is. With `edit` it corrects one that is there. */
export function AddStock({ kind, close, edit, locked }: { kind: 'supply' | 'demand'; close: () => void; edit?: Offer | Inquiry; locked?: boolean }) {
  const { me, people } = useSession();
  const { busy, error, run } = useAction(close);
  const supply = kind === 'supply';
  const parties = people.filter((p) => p.status === 'approved' && (p.role === 'both' || p.role === (supply ? 'supplier' : 'buyer')));
  const [party, setParty] = useState<string | null>(null);
  const [grade, setGrade] = useState<Grade>(edit?.grade ?? { product: 'husk', purity: null, mesh: null });
  const first: Unit = !edit || edit.quantityKg % KG_PER_LOT === 0 ? 'lot' : edit.quantityKg % KG_PER_TON === 0 ? 'ton' : 'kg';
  const [unit, setUnit] = useState<Unit>(first);
  const [amount, setAmount] = useState(edit ? String(edit.quantityKg / inKg[first]) : '1');
  const [price, setPrice] = useState(edit && 'askingPricePerKg' in edit ? String(edit.askingPricePerKg) : edit && 'buyerPricePerKg' in edit && edit.buyerPricePerKg ? String(edit.buyerPricePerKg) : '');
  const [note, setNote] = useState(edit?.note ?? '');
  const booked = edit?.bookedKg ?? 0;

  const look = supply ? { tint: color.supply, ink: color.ink } : { tint: color.demand, ink: color.white };
  const kg = Math.round(Number(amount || 0) * inKg[unit]);
  const value = kg * Number(price || 0);
  const missing = [!edit && isBroker(me) && !party && (supply ? 'supplier' : 'buyer'), !gradeReady(grade) && 'purity', !(kg > 0) && 'quantity', supply && !(Number(price) > 0) && 'asking price'].filter(Boolean);

  const changeUnit = (next: Unit) => {
    if (kg) setAmount(String(Number((kg / inKg[next]).toFixed(4))));
    setUnit(next);
  };
  const step = (by: number) => setAmount(String(Math.max(0, Number((Number(amount || 0) + by * (unit === 'kg' ? 100 : 1)).toFixed(4)))));

  const save = () => edit ? run('save', () => supply
    ? api.updateOffer(edit.id, { grade, quantityKg: kg, askingPricePerKg: Number(price), note })
    : api.updateInquiry(edit.id, { grade, quantityKg: kg, note, buyerPricePerKg: Number(price) || null }), supply ? 'Supply corrected' : 'Demand corrected') : run('save', () => supply
    ? api.addOffer({ supplierId: party ?? undefined, grade, quantityKg: kg, askingPricePerKg: Number(price), note })
    : api.addInquiry({ buyerId: party ?? undefined, grade, quantityKg: kg, note, buyerPricePerKg: Number(price) || null }), supply ? 'Supply added' : isBroker(me) ? 'Demand added' : 'Inquiry added');

  if (!edit && isBroker(me) && parties.length === 0) return <T size={18}>Add {supply ? 'a supplier' : 'a buyer'} in Parties first, then come back here.</T>;

  return (
    <>
      {!edit && isBroker(me) && (
        <View style={{ gap: 8 }}>
          <T size={15} weight="medium" tone={color.inkSoft}>{supply ? 'Supplier' : 'Buyer'}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {parties.map((p) => <Chip key={p.id} label={p.company} on={p.id === party} {...look} onPress={() => setParty(p.id)} />)}
          </View>
        </View>
      )}
      {locked ? <T size={16} tone={color.inkSoft}>{gradeText(grade, !supply)}. The type and purity can't change any more, because there is already a sample or a match. If they are wrong, close this and add a new one.</T>
        : <GradePicker value={grade} onChange={setGrade} wanted={!supply} {...look} />}
      <View style={{ gap: 10 }}>
        <T size={15} weight="medium" tone={color.inkSoft}>Quantity</T>
        <Segments value={unit} onChange={changeUnit} options={[{ value: 'lot', label: 'Lots' }, { value: 'ton', label: 'Tons' }, { value: 'kg', label: 'Kilos' }]} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
          <Press onPress={() => step(-1)} accessibilityLabel="Less" style={styles.step}><T size={30} weight="medium" tone={color.peacock}>−</T></Press>
          <Field label="" accessibilityLabel="Quantity" keyboardType="decimal-pad" value={amount} onChangeText={(t) => setAmount(decimalText(t, 4))} maxLength={10} center style={{ flex: 1 }} />
          <Press onPress={() => step(1)} accessibilityLabel="More" style={styles.step}><T size={30} weight="medium" tone={color.peacock}>+</T></Press>
        </View>
        <T size={16} tone={color.inkSoft} style={{ textAlign: 'center' }}>{kg ? `${quantityText(kg)}, which is ${lotsText(kg)}` : '1 lot is 10 tons'}</T>
      </View>
      {supply && (
        <Field label="Asking price" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={price} onChangeText={(t) => setPrice(decimalText(t, 2))} maxLength={8}
          hint={value ? `Comes to ${rupees(Math.round(value))} for the full quantity` : isBroker(me) ? 'Buyers never see this' : 'Only you and your broker see this'} />
      )}
      {!supply && isBroker(me) && (
        <Field label="Buyer's price (optional)" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={price} onChangeText={(t) => setPrice(decimalText(t, 2))} maxLength={8} hint="What the buyer says they will pay. Only you see this." />
      )}
      <Field label="Other details (optional)" multiline placeholder={supply ? 'Colour, packing, crop year' : 'Colour, packing, delivery date, any instruction'} value={note} onChangeText={setNote} maxLength={500} hint={note.length > 400 ? `${500 - note.length} characters left` : isBroker(me) ? 'Anything they told you. You see it again on the deal.' : 'Your broker sees this.'} />
      {kg > 0 && kg < booked && <T size={16} tone={color.danger}>{quantityText(booked)} is already booked, so it can't be less than that.</T>}
      <ErrorText>{error}</ErrorText>
      {missing.length > 0 && <T size={15} tone={color.inkSoft}>Still needed: {missing.join(', ')}</T>}
      <Button label={edit ? 'Save changes' : supply ? 'Add supply' : isBroker(me) ? 'Add demand' : 'Add inquiry'} look={kind} busy={!!busy} disabled={missing.length > 0 || kg < booked} onPress={save} />
    </>
  );
}

const alive = (m: { status: string }) => m.status !== 'rejected' && m.status !== 'cancelled';

export function OfferSheet({ offer: opened, close, toMatches }: { offer: Offer; close: () => void; toMatches: () => void }) {
  const [finding, setFinding] = useState(false);
  const { me, offers, samples, matches } = useSession();
  const [editing, setEditing] = useState(false);
  const [papers, setPapers] = useState(false);
  const { busy, error, run } = useAction(close);
  const offer = offers.find((o) => o.id === opened.id) ?? opened;
  const sample = isBroker(me) ? samples.find((x) => x.offerId === offer.id) : undefined;
  const [price, setPrice] = useState(offer.negotiatedPricePerKg ? String(offer.negotiatedPricePerKg) : '');
  const changed = Number(price || 0) !== (offer.negotiatedPricePerKg ?? 0);
  if (papers) return <CertificateScreen offer={offer} back={() => setPapers(false)} />;
  if (editing) return <AddStock kind="supply" close={close} edit={offer} locked={!!sample || matches.some((m) => m.offerId === offer.id && alive(m))} />;
  return (
    <>
      <View>
        <Fact label="Quantity" value={`${quantityText(offer.quantityKg)} (${lotsText(offer.quantityKg)})`} />
        {offer.bookedKg ? <Fact label="Booked" value={`${quantityText(offer.bookedKg)}, ${quantityText(offer.quantityKg - offer.bookedKg)} left`} /> : null}
        <Fact label="Grade" value={gradeText(offer.grade)} />
        <Fact label="Asking price" value={`${rupees(offer.askingPricePerKg)} per kg`} />
        {offer.supplierCity ? <Fact label="City" value={offer.supplierCity} /> : null}
        {offer.note ? <Fact label="Other details" value={offer.note} /> : null}
        <Fact label="Added" value={ago(offer.createdAt)} />
        {sample ? <Fact label={`Sample ${sample.code}`} value={{ requested: 'Asked for', sent: 'On its way to you', received: 'With you' }[sample.status]} /> : null}
      </View>
      {!finding && isBroker(me) && <PriceHistory ids={[offer.id]} />}
      {finding ? <FindDeal offer={offer} done={() => { close(); toMatches(); }} /> : <>
      {isBroker(me) && offer.open && offer.quantityKg > offer.bookedKg && <Button label="Find buyer" disabled={!!busy} onPress={() => setFinding(true)} />}
      {isBroker(me) && offer.grade.product === 'husk' && <Button look="quiet" label={offer.certificate ? 'Lab certificate' : 'Add lab certificate'} disabled={!!busy} onPress={() => setPapers(true)} />}
      {isBroker(me) && offer.open && <Button look="quiet" label="Edit this lot" disabled={!!busy} onPress={() => setEditing(true)} />}
      {isBroker(me) && offer.open && !sample && <Button look="quiet" label="Ask for a sample" busy={busy === 'ask'} disabled={!!busy} onPress={() => run('ask', () => api.askForSample(offer.id), 'Sample asked for')} />}
      {sample && sample.status !== 'received' && <Button look="quiet" label="I have the sample" busy={busy === 'got'} disabled={!!busy} onPress={() => run('got', () => api.markSampleReceived(sample.id), 'Sample received')} />}
      {/* The buying price now belongs to each deal. This stays only for lots that already have one. */}
      {isBroker(me) && offer.open && offer.negotiatedPricePerKg !== null && (
        <>
          <Field label="Negotiated price" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={price} onChangeText={(t) => setPrice(decimalText(t, 2))} maxLength={8} hint="Only you see this. The supplier still sees their asking price." />
          <Button look="quiet" label="Save price" busy={busy === 'price'} disabled={!changed || !!busy} onPress={() => run('price', () => api.setNegotiatedPrice(offer.id, Number(price) || null), 'Price saved')} />
        </>
      )}
      <ErrorText>{error}</ErrorText>
      {offer.open && <Button label="Close this lot" look="danger" busy={busy === 'close'} disabled={!!busy} onPress={() => run('close', () => api.closeOffer(offer.id), 'Lot closed')} />}
      </>}
    </>
  );
}

export function InquirySheet({ inquiry, close, toMatches }: { inquiry: Inquiry; close: () => void; toMatches: () => void }) {
  const { me, matches } = useSession();
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction(close);
  const [finding, setFinding] = useState(false);
  const left = inquiry.quantityKg - inquiry.bookedKg;
  if (editing) return <AddStock kind="demand" close={close} edit={inquiry} locked={matches.some((m) => m.inquiryId === inquiry.id && alive(m))} />;
  return (
    <>
      <View>
        <Fact label="Quantity" value={`${quantityText(inquiry.quantityKg)} (${lotsText(inquiry.quantityKg)})`} />
        {inquiry.bookedKg ? <Fact label="Booked" value={`${quantityText(inquiry.bookedKg)}, ${quantityText(left)} still needed`} /> : null}
        <Fact label="Grade" value={gradeText(inquiry.grade, true)} />
        {inquiry.buyerPricePerKg ? <Fact label="Buyer's price" value={`${rupees(inquiry.buyerPricePerKg)} per kg`} /> : null}
        {inquiry.buyerCity ? <Fact label="City" value={inquiry.buyerCity} /> : null}
        {inquiry.note ? <Fact label="Other details" value={inquiry.note} /> : null}
        <Fact label="Asked" value={ago(inquiry.createdAt)} />
      </View>
      {!finding && isBroker(me) && <PriceHistory ids={[inquiry.id]} />}
      {isBroker(me) && inquiry.open && left > 0 && (finding
        ? <FindDeal inquiry={inquiry} done={() => { close(); toMatches(); }} />
        : <Button label="Find supply" onPress={() => setFinding(true)} />)}
      {isBroker(me) && inquiry.open && !finding && <Button look="quiet" label="Edit this demand" disabled={!!busy} onPress={() => setEditing(true)} />}
      <ErrorText>{error}</ErrorText>
      {inquiry.open && !finding && <Button label={isBroker(me) ? 'Close this demand' : 'Close this inquiry'} look="danger" busy={busy === 'close'} disabled={!!busy} onPress={() => run('close', () => api.closeInquiry(inquiry.id), isBroker(me) ? 'Demand closed' : 'Inquiry closed')} />}
    </>
  );
}

/** A company may start as a supplier and buy later. A side is only taken away while nothing was entered for it. */
function SidesOf({ person, close }: { person: Person; close: () => void }) {
  const { offers, inquiries } = useSession();
  const { busy, error, run } = useAction(close);
  const change = (label: string, role: PartyRole, done: string) => (
    <Button key={role} label={label} look="quiet" style={{ flex: 1, paddingHorizontal: 8 }} busy={busy === role} disabled={!!busy} onPress={() => run(role, () => api.setPersonRole(person.id, role), done)} />
  );
  const buttons = person.role === 'supplier' ? [change('They also buy', 'both', `${person.company} is now a buyer too`)]
    : person.role === 'buyer' ? [change('They also sell', 'both', `${person.company} is now a supplier too`)]
      : person.role === 'both' ? [
        !inquiries.some((i) => i.buyerId === person.id) && change('They only sell', 'supplier', `${person.company} is now a supplier only`),
        !offers.some((o) => o.supplierId === person.id) && change('They only buy', 'buyer', `${person.company} is now a buyer only`),
      ].filter(Boolean) : [];
  if (!buttons.length) return null;
  return <><ErrorText>{error}</ErrorText><View style={{ flexDirection: 'row', gap: 10 }}>{buttons}</View></>;
}

/** Only for a party without any supply or demand, so the accounts never lose a name. */
function RemoveParty({ person, close }: { person: Person; close: () => void }) {
  const { offers, inquiries } = useSession();
  const { busy, error, run } = useAction(close);
  const [sure, setSure] = useState(false);
  if (offers.some((o) => o.supplierId === person.id) || inquiries.some((i) => i.buyerId === person.id))
    return <T size={15} tone={color.inkSoft}>A party with supply or demand can't be deleted, because your records need it.</T>;
  if (!sure) return <Press onPress={() => setSure(true)} style={{ minHeight: 44, justifyContent: 'center' }}><T size={16} weight="medium" tone={color.danger}>Delete this party</T></Press>;
  return (
    <>
      <T size={16}>{`${person.company} is removed from your book. This can't be undone.`}</T>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Keep" look="quiet" style={{ flex: 1 }} disabled={!!busy} onPress={() => setSure(false)} />
        <Button label="Delete now" look="danger" style={{ flex: 1 }} busy={!!busy} onPress={() => run('delete', () => api.removePerson(person.id), `${person.company} deleted`)} />
      </View>
    </>
  );
}

export function PersonSheet({ person, close }: { person: Person; close: () => void }) {
  const { me } = useSession();
  const [blocking, setBlocking] = useState(false);
  const { busy, error, run } = useAction(close);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState(false);
  const ours = person.role === 'supplier' || person.role === 'buyer' || person.role === 'both';
  if (editing) return <PartyForm close={close} edit={person} />;
  return (
    <>
      <View>
        <Fact label="Role" value={roleLabel(person)} />
        <Fact label="Contact" value={person.name} />
        <Fact label="Mobile" value={`+91 ${person.phone}`} />
        <Fact label="City" value={person.city} />
        <Fact label="GST number" value={person.gstin} />
        <Fact label="GST state" value={gstState(person.gstin) ?? 'Unknown'} />
        {(person.earlier ?? []).map((e, i) => <Fact key={i} label={`Until ${day(e.until)}`} value={`${e.company}, ${e.gstin}`} />)}
      </View>
      {ours && person.status === 'approved' && <Button label="Edit details" look="quiet" onPress={() => setEditing(true)} />}
      <Ledger person={person} />
      {person.status === 'approved' && <SidesOf person={person} close={close} />}
      {isAdmin(me) && !isDemo && person.status === 'blocked' && <><ErrorText>{error}</ErrorText><Button label="Unblock" look="quiet" busy={!!busy} onPress={() => run('unblock', () => api.setBlocked(person.id, false), `${person.company} can use the app again`)} /></>}
      {isAdmin(me) && !isDemo && person.status === 'approved' && (blocking ? (
        <>
          <T size={16}>They are logged out at once and can't use the app until you unblock them. Their deals stay in your book.</T>
          <ErrorText>{error}</ErrorText>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Keep" look="quiet" style={{ flex: 1 }} disabled={!!busy} onPress={() => setBlocking(false)} />
            <Button label="Block now" look="danger" style={{ flex: 1 }} busy={!!busy} onPress={() => run('block', () => api.setBlocked(person.id, true), `${person.company} is blocked`)} />
          </View>
        </>
      ) : <Press onPress={() => setBlocking(true)} style={{ minHeight: 44, justifyContent: 'center' }}><T size={16} weight="medium" tone={color.danger}>Block this account</T></Press>)}
      {person.status === 'pending' && (
        <>
          <T size={16} tone={color.inkSoft}>The app has checked this number for typing mistakes only. Look it up on the GST portal before you approve.</T>
          {rejecting && <Field label="Reason, shown to them (optional)" value={reason} onChangeText={setReason} maxLength={200} autoFocus />}
          <ErrorText>{error}</ErrorText>
          {rejecting ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Back" look="quiet" style={{ flex: 1 }} disabled={!!busy} onPress={() => setRejecting(false)} />
              <Button label="Reject" look="danger" style={{ flex: 1 }} busy={!!busy} onPress={() => run('reject', () => api.decide(person.id, false, reason), `${person.company} rejected`)} />
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Reject" look="danger" style={{ flex: 1 }} disabled={!!busy} onPress={() => setRejecting(true)} />
              <Button label="Approve" style={{ flex: 1 }} busy={!!busy} onPress={() => run('approve', () => api.decide(person.id, true), `${person.company} approved`)} />
            </View>
          )}
        </>
      )}
      {ours && (person.status === 'approved' || person.status === 'rejected') && <RemoveParty person={person} close={close} />}
    </>
  );
}

export const AddPerson = ({ close }: { close: () => void }) => <PartyForm close={close} />;

/** Adds a party, or with `edit` changes one: a mistake, a new certificate, a new contact person or number. */
function PartyForm({ close, edit }: { close: () => void; edit?: Person }) {
  const { busy, error, run } = useAction(close);
  const { people } = useSession();
  const [role, setRole] = useState<PartyRole>('supplier');
  const [phone, setPhone] = useState(edit?.phone ?? '');
  const [company, setCompany] = useState(edit ? { name: edit.name, company: edit.company, gstin: edit.gstin, city: edit.city } : blankCompany);
  const [contact, setContact] = useState<Contact | null>(null);
  // The GST number tells companies apart. Someone who runs several can use one mobile number for all of them.
  const same = isValidGstin(company.gstin) ? people.find((p) => p.gstin === company.gstin && p.id !== edit?.id) : undefined;
  const covered = same && (same.role === role || same.role === 'both');
  const sharing = !same && isMobile(phone) ? people.filter((p) => p.phone === phone && p.id !== edit?.id) : [];
  // Consent belongs to the number, so a new number starts without it.
  const newNumber = !!edit && phone !== edit.phone;
  const chosen = contact ?? { whatsApp: !newNumber && !!edit?.whatsApp, dailyRate: !newNumber && !!edit?.dailyRate, language: edit?.language ?? likelyLanguage(company.gstin) };
  const renamed = !!edit && (edit.company !== company.company.trim() || edit.gstin !== company.gstin);
  return (
    <>
      {!edit && <Segments value={role} onChange={setRole} options={[{ value: 'supplier', label: 'Supplier' }, { value: 'buyer', label: 'Buyer' }, { value: 'both', label: 'Both' }]} />}
      {!edit && role === 'both' && <T size={16} tone={color.inkSoft}>They sell to you and buy from you, under one GST number.</T>}
      <Field label="Mobile number" prefix="+91" keyboardType="phone-pad" maxLength={17} value={phone} onChangeText={(t) => setPhone(mobileDigits(t))} hint={phone.length === 10 && !isMobile(phone) ? 'An Indian mobile number starts with 6, 7, 8 or 9' : sharing.length ? `Also used by ${sharing.map((p) => p.company).join(', ')}. That is fine.` : 'They can log in with this number later'} hintTone={phone.length === 10 && !isMobile(phone) ? color.danger : color.inkSoft} />
      <CompanyFields value={company} onChange={setCompany} taken={same && (
        <View style={{ gap: 10 }}>
          <T size={16}>{`${same.company} already has this GST number, as ${same.role === 'both' ? 'supplier and buyer' : `a ${same.role}`}.${edit ? ' Two parties can\'t share one.' : covered ? ' You can use them right away.' : same.status === 'approved' ? ' You don\'t need to add them again.' : ' Approve them in Parties first.'}`}</T>
          {!edit && !covered && same.status === 'approved' && <Button label="Make them both" busy={!!busy} onPress={() => run('both', () => api.setPersonRole(same.id, 'both'), `${same.company} is now supplier and buyer`)} />}
        </View>
      )} />
      <ContactFields theirs value={chosen} onChange={setContact} />
      <ErrorText>{error}</ErrorText>
      {same ? <T size={15} tone={color.inkSoft}>This GST number is already in your book. See the note under it.</T>
        : <StillNeeded company={company} first={!isMobile(phone) && '10-digit mobile number'} />}
      {edit && renamed && <T size={15} tone={color.inkSoft}>If you have booked deals with them, the old name and GST number stay on record here.</T>}
      {edit ? <Button label="Save changes" busy={!!busy} disabled={!!same || !isMobile(phone) || !companyReady(company)}
        onPress={() => run('save', () => api.updatePerson(edit.id, { ...company, ...chosen, phone }), `${company.company.trim()} updated`)} />
      : <Button label={role === 'supplier' ? 'Add supplier' : role === 'buyer' ? 'Add buyer' : 'Add supplier and buyer'} busy={!!busy} disabled={!!same || !isMobile(phone) || !companyReady(company)}
        onPress={() => run('save', () => api.addPerson({ ...company, ...chosen, role, phone }), `${company.company} added`)} />}
    </>
  );
}

/** Each broker's own usual brokerage. It only fills in the booking form. */
function MyBrokerage() {
  const { me } = useSession();
  const { busy, error, run } = useAction();
  const now = me?.brokeragePerKg ?? 1;
  const [rate, setRate] = useState(String(now));
  return (
    <View style={{ gap: 8 }}>
      <Field label="Your usual brokerage" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={rate} onChangeText={(t) => setRate(decimalText(t, 2))} maxLength={7} hint="From each side, on deals booked as broker. You can change it on any deal." />
      {rate !== '' && Number(rate) !== now && <Button label="Save my brokerage" look="quiet" busy={!!busy} onPress={() => run('rate', () => api.setMyBrokerage(Number(rate)), 'Brokerage saved')} />}
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

/** For a mobile number with several companies: which one to work as. */
function Companies({ close }: { close: () => void }) {
  const { me, useCompany: work, notify } = useSession();
  return (
    <View style={{ gap: 8, paddingVertical: 12 }}>
      <T size={15} weight="medium" tone={color.inkSoft}>Companies on this mobile number</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {me!.companies!.map((c) => <Chip key={c.id} label={c.company} on={c.current} onPress={() => { if (!c.current) work(c.id).then(close, (e: Error) => notify(e.message)); }} />)}
      </View>
    </View>
  );
}

export function Account({ close, openAdmin }: { close: () => void; openAdmin: () => void }) {
  const { me, signOut, deleteAccount } = useSession();
  const [leaving, setLeaving] = useState(false);
  const [wait, setWait] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const leave = async () => {
    setWait(true);
    setRefused(null);
    try { await deleteAccount(); close(); } catch (e) { setRefused((e as Error).message); setWait(false); }
  };
  const { error, run } = useAction();
  return (
    <>
      <View>
        <Fact label="Name" value={me?.name ?? ''} />
        {me?.company ? <Fact label="Company" value={me.company} /> : null}
        {!!me?.companies?.length && <Companies close={close} />}
        <Fact label="Mobile" value={`+91 ${me?.phone}`} />
        {me?.gstin ? <Fact label="GST number" value={me.gstin} /> : null}
        {me?.brokerName ? <Fact label="Your broker" value={me.brokerName} /> : null}
        <Fact label="App version" value={app.expo.version} />
      </View>
      {isAdmin(me) && !isDemo && <Button label="Admin panel" onPress={openAdmin} />}
      <BackupPanel />
      {isBroker(me) && me?.dealMode ? (
        <View style={{ gap: 8 }}>
          <T size={20} weight="bold">New deals start as</T>
          <Segments value={me.dealMode} onChange={(mode) => run('mode', () => api.setDealMode(mode), `New deals start as ${mode}`)} options={modes} />
          <T size={16} tone={color.inkSoft}>{modeHint[me.dealMode]} You can still switch on each deal.</T>
          <MyBrokerage />
        </View>
      ) : null}
      {me && <ContactFields value={{ whatsApp: me.whatsApp, dailyRate: me.dailyRate, language: me.language ?? 'gu' }} onChange={(c) => run('whatsapp', () => api.setWhatsApp(c), c.whatsApp ? 'WhatsApp updates saved' : 'WhatsApp updates are off')} />}
      <ErrorText>{error}</ErrorText>
      {isBroker(me) && me?.brokerCode ? (
        <View style={styles.code}>
          <T size={16} tone={color.inkSoft}>Your broker code</T>
          <T size={40} weight="heavy" tone={color.peacock} selectable style={{ letterSpacing: 5 }}>{me.brokerCode}</T>
          <T size={16} tone={color.inkSoft} style={{ textAlign: 'center' }}>Suppliers and buyers type this when they register, so they reach you.</T>
          <View style={{ alignSelf: 'stretch', marginTop: 12 }}><Invite /></View>
        </View>
      ) : null}
      {!isBroker(me) && <T size={16} tone={color.inkSoft}>{isSupplier(me) ? 'Only you and your broker see your asking price. Buyers see quantities, never names or prices.' : 'Only you see the prices your broker sends you. Suppliers never see your name.'}</T>}
      <Button label={isDemo && !isSample() ? 'Close my book' : 'Log out'} look="danger" onPress={() => { close(); signOut(); }} />
      {leaving ? (
        <View style={{ gap: 10 }}>
          <T size={17}>This deletes your name, mobile number and messages for good.{isBroker(me) ? '' : ` If you have finished deals, ${me?.brokerName} keeps your company name and GST number, because tax records must be kept.`}</T>
          <ErrorText>{refused}</ErrorText>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Keep my account" look="quiet" style={{ flex: 1, paddingHorizontal: 8 }} disabled={wait} onPress={() => { setLeaving(false); setRefused(null); }} />
            <Button label="Delete it" look="danger" style={{ flex: 1 }} busy={wait} onPress={leave} />
          </View>
        </View>
      ) : isDemo ? null : <Press onPress={() => setLeaving(true)} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><T size={16} weight="medium" tone={color.danger}>Delete my account</T></Press>}
    </>
  );
}

const styles = StyleSheet.create({
  step: { width: 60, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.mist },
  code: { alignItems: 'center', backgroundColor: color.mist, borderRadius: 20, padding: 18 },
});
