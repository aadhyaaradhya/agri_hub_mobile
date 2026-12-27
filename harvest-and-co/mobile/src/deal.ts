import type { Booking, BrokerDeal, Money, Payment, Terms } from './api/types';
import { indiaDate } from './format';

/**
 * The same sums as api/Deals.cs, for two uses only: showing the result while a booking is being filled in,
 * and the sample data. Everything saved is worked out by the server.
 */
export function sums(b: Pick<Booking, 'quantityKg' | 'buyPricePerKg' | 'sellPricePerKg' | 'buyerBrokeragePerKg' | 'supplierBrokeragePerKg' | 'gstPercent' | 'brokerageGstPercent'>) {
  const goods = (price: number) => Math.round(b.quantityKg * price * (100 + b.gstPercent)) / 100;
  const brokerage = (perKg: number) => Math.round(b.quantityKg * perKg * (100 + b.brokerageGstPercent)) / 100;
  return {
    buyerTotal: goods(b.sellPricePerKg) + brokerage(b.buyerBrokeragePerKg),
    supplierTotal: goods(b.buyPricePerKg) - brokerage(b.supplierBrokeragePerKg),
    earning: b.quantityKg * (b.sellPricePerKg - b.buyPricePerKg + b.buyerBrokeragePerKg + b.supplierBrokeragePerKg),
  };
}

type Stored = Omit<Booking, 'quantityKg'> & { bookedOn: string; dispatchedOn: string | null; deliveredOn: string | null; transport: string | null; payments: Payment[] };

export function dealView(quantityKg: number, d: Stored): BrokerDeal {
  const totals = sums({ ...d, quantityKg });
  const paid = (side: string) => d.payments.filter((p) => p.side === side).reduce((sum, p) => sum + p.amount, 0);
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
  const add = (pick: (d: BrokerDeal) => number) => deals.reduce((sum, d) => sum + pick(d), 0);
  const receive = (d: BrokerDeal) => d.buyerTotal - d.buyerPaid;
  const pay = (d: BrokerDeal) => d.supplierTotal - d.supplierPaid;
  return {
    heldForSuppliers: add((d) => Math.min(Math.max(0, d.buyerPaid - d.supplierPaid), pay(d))),
    toReceive: add(receive), receiveOverdue: add((d) => (d.buyerDueOn && d.buyerDueOn < today ? receive(d) : 0)),
    toPay: add(pay), payOverdue: add((d) => (d.supplierDueOn && d.supplierDueOn < today ? pay(d) : 0)),
    earnedOnClosed: add((d) => (d.stage === 'closed' ? d.earning : 0)), earningOnRunning: add((d) => (d.stage === 'closed' ? 0 : d.earning)),
  };
}
