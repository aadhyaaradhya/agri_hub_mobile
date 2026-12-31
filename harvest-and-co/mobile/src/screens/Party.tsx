import { useState } from 'react';
import { View } from 'react-native';
import { api, type Contact, type PartyRole, type Person, type Side } from '../api';
import { isMobile, isValidGstin, mobileDigits } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Segments, T } from '../ui/basics';
import { blankCompany, CompanyFields, companyReady, StillNeeded } from '../ui/companyForm';
import { Chip } from '../ui/grades';
import { ContactFields, likelyLanguage } from './WhatsApp';
import { useAction } from './shared';

/** Where the party goes once saved. `not` is the company on the other side of the same deal. */
type Use = { side: Side; not?: string | null; save: (personId: string) => Promise<void> };

/** Names the supplier of a lot, or the buyer of a demand, that was added without one. Once named it stays. */
export function NameParty({ side, id, not }: { side: Side; id: string; not?: string | null }) {
  const { people, offers, inquiries } = useSession();
  const { busy, error, run } = useAction();
  const contact = (side === 'supplier' ? offers : inquiries).find((x) => x.id === id)?.contactName;
  const parties = people.filter((p) => p.status === 'approved' && (p.role === 'both' || p.role === side) && p.id !== not);
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const party = parties.find((p) => p.id === chosen);
  const save = (personId: string) => (side === 'supplier' ? api.setSupplier(id, personId) : api.setBuyer(id, personId));
  return (
    <View style={{ gap: 12 }}>
      <View>
        <T size={20} weight="bold">{side === 'supplier' ? "Supplier's company" : "Buyer's company"}</T>
        <T size={16} tone={color.inkSoft}>{`${contact ? `This came through ${contact}. ` : ''}Add the company and GST number once they tell you. You need it to lock the deal.`}</T>
      </View>
      {adding ? <PartyForm use={{ side, not, save }} /> : parties.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {parties.map((p) => <Chip key={p.id} label={p.company} on={p.id === chosen} onPress={() => setChosen(p.id === chosen ? null : p.id)} />)}
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      {!adding && party && <Button label={`Save ${party.company} as ${side}`} busy={!!busy} onPress={() => run('name', () => save(party.id), `${party.company} added as ${side}`)} />}
      <Button look="quiet" label={adding ? 'Back' : `Add a new ${side}`} disabled={!!busy} onPress={() => setAdding(!adding)} />
    </View>
  );
}

/** Adds a party, or with `edit` changes one: a mistake, a new certificate, a new contact person or number. With `use` they also go straight onto a lot or a demand. */
export function PartyForm({ close, edit, use }: { close?: () => void; edit?: Person; use?: Use }) {
  const { busy, error, run } = useAction(close);
  const { people } = useSession();
  const [role, setRole] = useState<PartyRole>(use?.side ?? 'supplier');
  const [phone, setPhone] = useState(edit?.phone ?? '');
  const [company, setCompany] = useState(edit ? { name: edit.name, company: edit.company, gstin: edit.gstin, city: edit.city } : blankCompany);
  const [contact, setContact] = useState<Contact | null>(null);
  // The GST number tells companies apart. Someone who runs several can use one mobile number for all of them.
  const same = isValidGstin(company.gstin) ? people.find((p) => p.gstin === company.gstin && p.id !== edit?.id) : undefined;
  const covered = same && (same.role === role || same.role === 'both');
  const other = !!same && same.id === use?.not;
  const sharing = !same && isMobile(phone) ? people.filter((p) => p.phone === phone && p.id !== edit?.id) : [];
  // Consent belongs to the number, so a new number starts without it.
  const newNumber = !!edit && phone !== edit.phone;
  const chosen = contact ?? { whatsApp: !newNumber && !!edit?.whatsApp, dailyRate: !newNumber && !!edit?.dailyRate, language: edit?.language ?? likelyLanguage(company.gstin) };
  const renamed = !!edit && (edit.company !== company.company.trim() || edit.gstin !== company.gstin);
  return (
    <>
      {!edit && <Segments value={role} onChange={setRole} options={([{ value: 'supplier', label: 'Supplier' }, { value: 'buyer', label: 'Buyer' }, { value: 'both', label: 'Both' }] as const).filter((o) => !use || o.value === use.side || o.value === 'both')} />}
      {!edit && role === 'both' && <T size={16} tone={color.inkSoft}>They sell to you and buy from you, under one GST number.</T>}
      <Field label="Mobile number" prefix="+91" keyboardType="phone-pad" maxLength={17} value={phone} onChangeText={(t) => setPhone(mobileDigits(t))} hint={phone.length === 10 && !isMobile(phone) ? 'An Indian mobile number starts with 6, 7, 8 or 9' : sharing.length ? `Also used by ${sharing.map((p) => p.company).join(', ')}. That is fine.` : 'They can log in with this number later'} hintTone={phone.length === 10 && !isMobile(phone) ? color.danger : color.inkSoft} />
      <CompanyFields value={company} onChange={setCompany} taken={same && (
        <View style={{ gap: 10 }}>
          <T size={16}>{`${same.company} already has this GST number, as ${same.role === 'both' ? 'supplier and buyer' : `a ${same.role}`}.${edit ? ' Two parties can\'t share one.' : other ? ' They are the other side of this deal.' : covered ? ' You can use them right away.' : same.status === 'approved' ? ' You don\'t need to add them again.' : ' Approve them in Parties first.'}`}</T>
          {use && covered && !other && same.status === 'approved' && <Button label="Use this company" busy={!!busy} onPress={() => run('use', () => use.save(same.id), `${same.company} added as ${use.side}`)} />}
          {!edit && !covered && !other && same.status === 'approved' && <Button label={use ? 'Make them both and use them' : 'Make them both'} busy={!!busy} onPress={() => run('both', async () => { await api.setPersonRole(same.id, 'both'); await use?.save(same.id); }, `${same.company} is now supplier and buyer`)} />}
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
        onPress={() => run('save', async () => { const made = await api.addPerson({ ...company, ...chosen, role, phone }); await use?.save(made.id); }, `${company.company} added`)} />}
    </>
  );
}
