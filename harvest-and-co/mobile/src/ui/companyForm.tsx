import { useState, type ReactNode } from 'react';
import type { CompanyDetails } from '../api';
import { gstState, isValidGstin } from '../format';
import { color } from '../theme';
import { Field, T } from './basics';

export const blankCompany: CompanyDetails = { name: '', company: '', gstin: '', city: '' };
export const companyReady = (c: CompanyDetails) => !!(c.name.trim() && c.company.trim() && c.city.trim() && isValidGstin(c.gstin));

/** Says why the button below it is grey. Shows nothing once the form is complete. */
export function StillNeeded({ company, first, last }: { company: CompanyDetails; first?: string | false; last?: string | false }) {
  const parts = [
    first,
    !isValidGstin(company.gstin) && (company.gstin.length >= 15 ? 'a correct GST number' : 'GST number'),
    !company.company.trim() && 'company name',
    !company.name.trim() && 'contact person',
    !company.city.trim() && 'city',
    last,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <T size={15} tone={color.inkSoft}>{`Still needed: ${parts.join(', ')}`}</T>;
}

/** `taken` stands right under the GST number when that company is already known. */
export function CompanyFields({ value, onChange, taken }: { value: CompanyDetails; onChange: (c: CompanyDetails) => void; taken?: ReactNode }) {
  const set = (key: keyof CompanyDetails) => (text: string) => onChange({ ...value, [key]: text });
  // Rewriting the text while someone types makes some Android keyboards repeat letters, so the box shows what was typed.
  const [typed, setTyped] = useState(value.gstin);
  const full = value.gstin.length >= 15;
  const valid = isValidGstin(value.gstin);
  const hint = taken ? undefined : valid ? `Looks right. Registered in ${gstState(value.gstin) ?? 'India'}.`
    : full ? value.gstin.length > 15 ? 'Too long. A GST number has 15 characters.' : "This isn't a real GST number. Its last character is worked out from the other 14, and they don't agree. Check each one against the GST certificate."
      : value.gstin ? `${15 - value.gstin.length} more to go` : '15 characters, from the GST certificate';
  return (
    <>
      <Field label="GST number" placeholder="24ABCDE1234F1Z6" autoCapitalize="characters" autoCorrect={false} maxLength={25} value={typed}
        onChangeText={(t) => { setTyped(t); set('gstin')(t.toUpperCase().replace(/[^0-9A-Z]/g, '')); }} onBlur={() => setTyped(value.gstin)} hint={hint} hintTone={valid ? color.good : full ? color.danger : color.inkSoft} />
      {taken}
      <Field label="Company name" value={value.company} onChangeText={set('company')} maxLength={100} />
      <Field label="Contact person" autoComplete="name" value={value.name} onChangeText={set('name')} maxLength={100} />
      <Field label="City" value={value.city} onChangeText={set('city')} maxLength={100} />
    </>
  );
}
