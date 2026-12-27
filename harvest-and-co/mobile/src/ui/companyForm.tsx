import type { CompanyDetails } from '../api';
import { gstState, isValidGstin } from '../format';
import { color } from '../theme';
import { Field } from './basics';

export const blankCompany: CompanyDetails = { name: '', company: '', gstin: '', city: '' };
export const companyReady = (c: CompanyDetails) => !!(c.name.trim() && c.company.trim() && c.city.trim() && isValidGstin(c.gstin));

export function CompanyFields({ value, onChange }: { value: CompanyDetails; onChange: (c: CompanyDetails) => void }) {
  const set = (key: keyof CompanyDetails) => (text: string) => onChange({ ...value, [key]: text });
  const full = value.gstin.length === 15;
  const valid = isValidGstin(value.gstin);
  const hint = valid ? `Looks right. Registered in ${gstState(value.gstin) ?? 'India'}.`
    : full ? "This number has a typing mistake. Check it against the GST certificate."
      : value.gstin ? `${15 - value.gstin.length} more to go` : '15 characters, from the GST certificate';
  return (
    <>
      <Field label="GST number" placeholder="24ABCDE1234F1Z5" autoCapitalize="characters" autoCorrect={false} maxLength={15} value={value.gstin}
        onChangeText={(t) => set('gstin')(t.toUpperCase().replace(/[^0-9A-Z]/g, ''))} hint={hint} hintTone={valid ? color.good : full ? color.danger : color.inkSoft} />
      <Field label="Company name" value={value.company} onChangeText={set('company')} maxLength={100} />
      <Field label="Contact person" autoComplete="name" value={value.name} onChangeText={set('name')} maxLength={100} />
      <Field label="City" value={value.city} onChangeText={set('city')} maxLength={100} />
    </>
  );
}
