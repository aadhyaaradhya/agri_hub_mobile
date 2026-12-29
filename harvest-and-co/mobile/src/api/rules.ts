import { left as leftToPay, paidBy } from '../deal';
import { indiaDate, shortfall } from '../format';
import type { Booking, DealMode, Grade, MatchStatus, Payment, Product, Quote, Terms } from './types';

/**
 * What the server refuses, for the version that keeps a real book on the phone. The words and limits follow
 * api/*.cs, and tests/same-as-server.ts plays random moves on both to prove they agree.
 * Each rule returns what is wrong, or null.
 */
export type Problem = string | null;
type Deal = Omit<Booking, 'quantityKg'> & { dispatchedOn: string | null; deliveredOn: string | null; payments: Payment[] };
type Match = { status: MatchStatus; quantityKg: number; quote?: Quote | null; deal?: Deal | null };

const places = (n: number, digits: number) => Math.abs(n * 10 ** digits - Math.round(n * 10 ** digits)) < 1e-6;
export const validPrice = (p: number) => Number.isFinite(p) && p > 0 && p <= 100_000 && places(p, 2);
export const validBrokerage = (p: number) => Number.isFinite(p) && p >= 0 && p <= 1000 && places(p, 2);
export const validPhone = (p: string) => /^[6-9]\d{9}$/.test(p);
const PHONE = 'Enter a 10-digit Indian mobile number.';
const MOVED = 'This has already moved on. Close it and look again.';

export function person(p: { name: string; company: string; city: string; phone: string }): Problem {
  if (!validPhone(p.phone)) return PHONE;
  if (!p.name.trim()) return "Enter the contact person's name.";
  if (!p.company.trim()) return 'Enter the company name.';
  if (!p.city.trim()) return 'Enter the city.';
  return [p.name, p.company, p.city].some((x) => x.length > 100) ? 'Keep each field under 100 characters.' : null;
}
export const quantity = (kg: number): Problem => (Number.isInteger(kg) && kg >= 1 && kg <= 10_000_000 ? null : 'Enter a quantity between 1 kg and 10,000 tons.');
export function grade(g: Grade): Problem {
  if (!(['husk', 'powder', 'seed', 'khakha', 'chit'] as Product[]).includes(g.product)) return 'Choose husk, powder, seed, khakha or chit.';
  if (g.purity !== null && !(g.purity >= 1 && g.purity <= 100 && places(g.purity, 1))) return 'Enter a purity between 1 and 100%.';
  if (g.purity === null && (g.product === 'husk' || g.product === 'powder')) return 'Choose the purity.';
  if (g.mesh !== null && g.product !== 'powder') return 'Mesh size is for powder only.';
  return g.mesh !== null && !(Number.isInteger(g.mesh) && g.mesh >= 10 && g.mesh <= 300) ? 'Enter a mesh size between 10 and 300.' : null;
}
export const note = (text: string | null | undefined, most = 200): Problem => ((text ?? '').length > most ? `Keep this under ${most} characters.` : null);
export const stock = (s: { grade: Grade; quantityKg: number; note: string }): Problem => quantity(s.quantityKg) ?? grade(s.grade) ?? note(s.note, 500);
export const keepsBooked = (kg: number, booked: number): Problem => (kg < booked ? `${booked.toLocaleString('en-IN')} kg is already booked.` : null);
export const price = (p: number): Problem => (validPrice(p) ? null : 'Enter a price per kg.');

const active = (m: Match) => m.status !== 'rejected' && m.status !== 'cancelled';
/** A step that only makes sense at one point. `from` null means any time while the match is alive. */
export const step = (m: Match | undefined, from: MatchStatus | null): Problem => (!m ? 'Not found.' : (from ? m.status === from : active(m)) ? null : MOVED);

export function pair(lot: { open: boolean; grade: Grade; supplierId: string } | undefined, wish: { open: boolean; grade: Grade; buyerId: string } | undefined, already: boolean, acceptLower: boolean): Problem {
  if (!lot?.open || !wish?.open) return 'This lot or inquiry is closed.';
  if (lot.supplierId === wish.buyerId) return 'This lot and this inquiry are from the same company.';
  if (lot.grade.product !== wish.grade.product) return 'These are different products.';
  const short = shortfall(lot.grade, wish.grade);
  if (short && !acceptLower) return `${short}.`;
  return already ? 'These two are already matched.' : null;
}

export const prices = (p: { buyPricePerKg?: number | null; sellPricePerKg?: number | null }): Problem =>
  ([p.buyPricePerKg, p.sellPricePerKg].every((x) => x === null || x === undefined || validPrice(x)) ? null : 'Enter the price per kg.');
export const unbooked = (m: Match | undefined): Problem => step(m, null) ?? (m!.status === 'booked' ? 'This deal is already booked.' : null);

export function quote(m: Match, q: { pricePerKg: number; brokeragePerKg: number; validHours: number }): Problem {
  if (m.status === 'booked') return 'This deal is already booked.';
  if (!validPrice(q.pricePerKg)) return 'Enter a price per kg.';
  if (!validBrokerage(q.brokeragePerKg)) return 'Enter the brokerage per kg.';
  return q.validHours >= 1 && q.validHours <= 720 ? null : 'A quote can stay open for up to 30 days.';
}

const terms = (t: Terms) => t.kind === 'advance' || t.kind === 'delivery' || (t.kind === 'days' && Number.isInteger(t.days) && t.days >= 1 && t.days <= 180);
const percent = (p: number) => Number.isFinite(p) && p >= 0 && p <= 40 && places(p, 2);
export function booking(m: Match, b: Booking): Problem {
  if (!(['trader', 'broker'] as DealMode[]).includes(b.mode)) return 'Choose trader or broker.';
  if (!validPrice(b.buyPricePerKg) || !validPrice(b.sellPricePerKg)) return 'Enter the price per kg.';
  if (!validBrokerage(b.buyerBrokeragePerKg) || !validBrokerage(b.supplierBrokeragePerKg)) return 'Enter the brokerage per kg.';
  if (b.mode === 'trader' && b.buyerBrokeragePerKg + b.supplierBrokeragePerKg !== 0) return 'A trader earns on the price, not brokerage.';
  if (b.mode === 'broker' && b.buyPricePerKg !== b.sellPricePerKg) return 'As a broker, both sides deal at the same price.';
  if (b.supplierBrokeragePerKg >= b.buyPricePerKg) return 'The brokerage is more than the price.';
  if (!percent(b.gstPercent)) return 'Enter the GST rate, from 0 to 40%.';
  if (!percent(b.brokerageGstPercent)) return 'Enter the GST rate on brokerage, from 0 to 40%.';
  if (!terms(b.buyerTerms) || !terms(b.supplierTerms)) return 'Choose the payment terms, up to 180 days.';
  const q = m.quote;
  return q?.status === 'accepted' && (q.pricePerKg !== b.sellPricePerKg || q.brokeragePerKg !== b.buyerBrokeragePerKg || q.quantityKg !== b.quantityKg)
    ? 'The buyer accepted a different price or quantity. Send a new quote to change that.' : null;
}

export function dispatch(m: Match, d: { transport: string; withoutAdvance: boolean }): Problem {
  if (m.deal!.dispatchedOn) return 'This is already dispatched.';
  if ((d.transport ?? '').length > 200) return 'Keep the transport details under 200 characters.';
  return m.deal!.buyerTerms.kind === 'advance' && leftToPay(m.quantityKg, m.deal!, 'buyer') > 0 && !d.withoutAdvance
    ? "The buyer agreed to pay in advance and hasn't paid in full." : null;
}

export function payment(m: Match, p: { side: string; amount: number; paidOn: string; reference: string; aheadOfBuyer: boolean }): Problem {
  if (p.side !== 'buyer' && p.side !== 'supplier') return 'Choose buyer or supplier.';
  const rest = leftToPay(m.quantityKg, m.deal!, p.side);
  if (!Number.isFinite(p.amount) || p.amount <= 0 || !places(p.amount, 2)) return 'Enter the amount.';
  if (Math.round(p.amount * 100) > Math.round(rest * 100)) return `Only ₹${rest.toLocaleString('en-IN')} is left to pay.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.paidOn) || Number.isNaN(Date.parse(p.paidOn))) return 'Choose the payment date.';
  if (p.paidOn > indiaDate()) return "The payment date can't be in the future.";
  if ((p.reference ?? '').length > 100) return 'Keep the reference under 100 characters.';
  return p.side === 'supplier' && Math.round((paidBy(m.deal!, 'supplier') + p.amount) * 100) > Math.round(paidBy(m.deal!, 'buyer') * 100) && !p.aheadOfBuyer
    ? "The buyer's money for this hasn't arrived yet." : null;
}

export const cancel = (m: Match): Problem => (m.deal && m.status === 'booked' && (m.deal.dispatchedOn || m.deal.payments.length > 0)
  ? "Goods or money have already moved on this deal, so it can't be cancelled." : null);

export function rateSource(s: { name: string; phone: string; whatsApp: boolean }, known: (string | null)[]): Problem {
  if (!s.name.trim() || s.name.trim().length > 100) return 'Enter a name.';
  if (s.phone && !validPhone(s.phone)) return PHONE;
  if (!s.phone && s.whatsApp) return 'Add their mobile number to ask them on WhatsApp.';
  return s.phone && known.includes(s.phone) ? 'This number is already on your list.' : null;
}
export function rates(list: { grade: Grade; pricePerKg: number }[]): Problem {
  for (const r of list) { const wrong = grade(r.grade); if (wrong) return wrong; if (!validPrice(r.pricePerKg)) return 'Enter a rate per kg.'; }
  return list.length > 30 ? 'That is too many rates at once.' : null;
}
