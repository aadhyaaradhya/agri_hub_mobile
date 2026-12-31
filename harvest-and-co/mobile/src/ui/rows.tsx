import { StyleSheet, View, type ViewStyle } from 'react-native';
import type { Inquiry, Offer, Person } from '../api';
import { ago, gradeText, quantity, rupees } from '../format';
import { color } from '../theme';
import { Press, T } from './basics';
import { Sack } from './icons';

/** For a lot or demand that a broker added before knowing whose it is. */
export const supplierName = (company?: string | null) => company ?? 'Supplier not named yet';
export const buyerName = (company?: string | null) => company ?? 'Buyer not named yet';
/** The details tell unnamed entries apart. */
const about = (grade: string, company: string | null | undefined, note?: string | null) => (company || !note ? grade : `${grade}, ${note}`);

/** Quantity leads every row: it is the thing everyone scans for. */
function StockRow({ kg, open, supply, title, detail, price, priceNote, onPress }: {
  kg: number; open: boolean; supply: boolean; title: string; detail: string; price?: string; priceNote?: string; onPress: () => void;
}) {
  const q = quantity(kg);
  return (
    <Press onPress={onPress} give={0.985} style={styles.row}>
      <View style={[styles.amount, { backgroundColor: !open ? color.mist : supply ? color.supplySoft : color.demandSoft }]}>
        <T size={24} weight="heavy" tone={!open ? color.inkSoft : supply ? color.supplyInk : color.demandInk} numberOfLines={1} adjustsFontSizeToFit>{q.value}</T>
        <T size={14} weight="medium" tone={!open ? color.inkSoft : supply ? color.supplyInk : color.demandInk} style={{ marginTop: -5 }}>{q.unit}</T>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T size={18} weight="semibold" numberOfLines={1}>{title}</T>
        <T size={15} tone={color.inkSoft} numberOfLines={1}>{!open ? `Closed, ${detail}` : kg === 0 ? `Fully booked, ${detail}` : detail}</T>
      </View>
      {price ? (
        <View style={{ alignItems: 'flex-end' }}>
          <T size={18} weight="bold">{price}</T>
          <T size={14} tone={color.inkSoft}>{priceNote}</T>
        </View>
      ) : null}
    </Press>
  );
}

export function OfferRow({ offer, onPress }: { offer: Offer; onPress: () => void }) {
  const negotiated = offer.negotiatedPricePerKg;
  // A supplier's own list doesn't say whose lots they are.
  const broker = offer.supplierId !== undefined;
  return (
    <StockRow supply kg={offer.quantityKg - offer.bookedKg} open={offer.open} onPress={onPress}
      title={broker ? supplierName(offer.supplierCompany) : gradeText(offer.grade)}
      detail={broker ? about(gradeText(offer.grade), offer.supplierCompany, offer.note) : `Added ${ago(offer.createdAt)}`}
      price={rupees(negotiated ?? offer.askingPricePerKg)}
      priceNote={negotiated ? 'negotiated' : broker ? 'asking' : 'your price'} />
  );
}

export function InquiryRow({ inquiry, onPress }: { inquiry: Inquiry; onPress: () => void }) {
  const broker = inquiry.buyerId !== undefined;
  return (
    <StockRow supply={false} kg={inquiry.quantityKg - inquiry.bookedKg} open={inquiry.open} onPress={onPress}
      title={broker ? buyerName(inquiry.buyerCompany) : gradeText(inquiry.grade, true)}
      detail={broker ? about(gradeText(inquiry.grade, true), inquiry.buyerCompany, inquiry.note) : `Asked ${ago(inquiry.createdAt)}`} />
  );
}

const roleName = { both: 'Supplier and buyer', supplier: 'Supplier', buyer: 'Buyer', broker: 'Broker', superadmin: 'Owner', partner: 'Partner' };
export const roleLabel = (p: Person) => roleName[p.role];

export function PersonRow({ person, onPress }: { person: Person; onPress: () => void }) {
  const tint = person.role === 'supplier' || person.role === 'both' ? [color.supplySoft, color.supplyInk] : person.role === 'buyer' ? [color.demandSoft, color.demandInk] : [color.mist, color.peacock];
  const waiting = person.status === 'pending';
  return (
    <Press onPress={onPress} give={0.985} style={styles.row}>
      <View style={[styles.initial, { backgroundColor: tint[0] }]}><T size={21} weight="bold" tone={tint[1]}>{person.company[0]}</T></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T size={18} weight="semibold" numberOfLines={1}>{person.company}</T>
        <T size={15} tone={color.inkSoft} numberOfLines={1}>{roleLabel(person)}, {person.city}</T>
      </View>
      {waiting && <View style={styles.review}><T size={15} weight="semibold" tone={color.white}>Review</T></View>}
      {person.status === 'blocked' && <T size={15} tone={color.danger}>Blocked</T>}
      {person.status === 'rejected' && <T size={15} tone={color.danger}>Rejected</T>}
    </Press>
  );
}

export function List({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ gap: 8 }, style]}>{children}</View>;
}

export function Empty({ supply, title, body }: { supply?: boolean; title: string; body: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 36, paddingHorizontal: 20, gap: 4 }}>
      <View style={{ marginBottom: 10 }}><Sack size={54} fill={supply === undefined ? '#B9CFCD' : supply ? color.supply : '#F0407F'} shade={supply === undefined ? '#6E8E8E' : supply ? '#A86400' : '#8A0E44'} /></View>
      <T size={20} weight="semibold" style={{ textAlign: 'center' }}>{title}</T>
      <T size={16} tone={color.inkSoft} style={{ textAlign: 'center', maxWidth: 290 }}>{body}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, paddingLeft: 8, paddingRight: 14, backgroundColor: color.white, borderRadius: 18 },
  amount: { width: 72, height: 62, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, paddingTop: 4 },
  initial: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  review: { backgroundColor: color.peacock, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 6 },
});
