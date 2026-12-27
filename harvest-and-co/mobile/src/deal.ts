import type { Booking, BrokerDeal, Money, Payment, Terms } from './api/types';
import { indiaDate } from './format';

/**
 * The same sums as api/Deals.cs, for two uses only: showing the result while a booking is being filled in,
 * and the version that keeps the book on the phone. With a server, everything saved is worked out there.
 * Worked in whole paise: ordinary decimals can end a hair short, and then a fully paid deal never closes.
 */
const paise = (rupees: number) => (Number.isFinite(rupees) ? Math.round(rupees * 100) : 0);
/** kg x price x (100 + percent)%, rounded to the paisa, half away from zero like the server. */
function withTax(kg: number, perKg: number, percent: number) {
  const exact = BigInt(Number.isFinite(kg) ? Math.round(kg) : 0) * BigInt(paise(perKg)) * BigInt(10_000 + paise(percent));
  return Number((exact + 5_000n) / 10_000n);
}
export function sums(b: Pick<Booking, 'quantityKg' | 'buyPricePerKg' | 'sellPricePerKg' | 'buyerBrokeragePerKg' | 'supplierBrokeragePerKg' | 'gstPercent' | 'brokerageGstPercent'>) {
  const goods = (price: number) => withTax(b.quantityKg, price, b.gstPercent);
  const brokerage = (perKg: number) => withTax(b.quantityKg, perKg, b.brokerageGstPercent);
  return {
    buyerTotal: (goods(b.sellPricePerKg) + brokerage(b.buyerBrokeragePerKg)) / 100,
    supplierTotal: (goods(b.buyPricePerKg) - brokerage(b.supplierBrokeragePerKg)) / 100,
    earning: (b.quantityKg * (paise(b.sellPricePerKg) - paise(b.buyPricePerKg) + paise(b.buyerBrokeragePerKg) + paise(b.supplierBrokeragePerKg))) / 100,
  };
}

type Stored = Omit<Booking, 'quantityKg'> & { bookedOn: string; dispatchedOn: string | null; deliveredOn: string | null; transport: string | null; payments: Payment[] };

export const paidBy = (d: { payments: Payment[] }, side: string) => d.payments.reduce((sum, p) => sum + (p.side === side ? paise(p.amount) : 0), 0) / 100;
export const left = (quantityKg: number, d: Omit<Booking, 'quantityKg'> & { payments: Payment[] }, side: 'buyer' | 'supplier') =>
  (paise(sums({ ...d, quantityKg })[side === 'buyer' ? 'buyerTotal' : 'supplierTotal']) - paise(paidBy(d, side))) / 100;

export function dealView(quantityKg: number, d: Stored): BrokerDeal {
  const totals = sums({ ...d, quantityKg });
  const paid = (side: string) => paidBy(d, side);
  const dueOn = (t: Terms) => {
    if (t.kind === 'advance') return d.bookedOn;
    if (!d.deliveredOn || t.kind === 'delivery') return d.deliveredOn;
    return new Date(Date.parse(d.deliveredOn) + t.days * 86_400_000).toISOString().slice(0, 10);
  };
  const buyerPaid = paid('buyer');
  const supplierPaid = paid('supplier');
  const settled = buyerPaid >= totals.buyerTotal && supplierPaid >= totals.supplierTotal;
  return { ...d, ...totals, buyerPaid, supplierPaid, buyerDueOn: dueOn(d.buyerTerms), supplierDueOn: dueOn(d.supplierTerms), stage: d.deliveredOn ? (settled ? 'closed' : 'delivered') : d.dispatchedOn ? 'dispatched' : 'booked' };
}

export function moneyView(deals: BrokerDeal[]): Money {
  const today = indiaDate();
  const add = (pick: (d: BrokerDeal) => number) => deals.reduce((sum, d) => sum + paise(pick(d)), 0) / 100;
  const receive = (d: BrokerDeal) => d.buyerTotal - d.buyerPaid;
  const pay = (d: BrokerDeal) => d.supplierTotal - d.supplierPaid;
  return {
    heldForSuppliers: add((d) => Math.min(Math.max(0, d.buyerPaid - d.supplierPaid), pay(d))),
    toReceive: add(receive), receiveOverdue: add((d) => (d.buyerDueOn && d.buyerDueOn < today ? receive(d) : 0)),
    toPay: add(pay), payOverdue: add((d) => (d.supplierDueOn && d.supplierDueOn < today ? pay(d) : 0)),
    earnedOnClosed: add((d) => (d.stage === 'closed' ? d.earning : 0)), earningOnRunning: add((d) => (d.stage === 'closed' ? 0 : d.earning)),
  };
}
