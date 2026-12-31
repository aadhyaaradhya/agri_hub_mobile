import { day, gstCheckDigit, indiaDate, isValidGstin, rupees, shortfall } from '../format';
import { dealView, moneyView } from '../deal';
import { demoMessages, say, takeAnswer } from './demoMessages';
import { demoRates, putRates, takeRates } from './demoRates';
import { chooseBook, chosenBook, clearSample, loadLocal, saveLocal, type Book } from './device';
import { differences, isPrice, type Change } from './history';
import * as rules from './rules';
import type { Api, Booking, Contact, BrokerMatch, BuyerMatch, Grade, GradeTotal, Inquiry, MatchStatus, Me, Offer, Payment, Person, Product, Quote, Sample, Wanted } from './types';

/**
 * The app without a server. It holds one of two books: the sample, for trying things out, or the person's own.
 * Changes are kept on this phone only (device.ts).
 * This is NOT where rules are enforced: the real ones live in the .NET API.
 */
export const demoAccounts = [
  { label: 'Broker (you)', phone: '9999900001' },
  { label: 'Supplier', phone: '9800000001' },
  { label: 'Buyer', phone: '9800000004' },
  { label: 'New user', phone: '9800000099' },
];

type StoredOffer = Required<Offer>;
type StoredInquiry = Required<Inquiry>;

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const gst = (first14: string) => first14 + gstCheckDigit(first14);
let nextId = 100;
const id = () => String(nextId++);

const people: Person[] = [
  { id: '1', role: 'supplier', status: 'approved', name: 'Ramesh Patel', company: 'Kesar Husk Traders', city: 'Unjha', gstin: gst('24AAKCK1201F1Z'), phone: '9800000001', createdAt: hoursAgo(700) },
  { id: '2', role: 'supplier', status: 'approved', name: 'Bhavna Shah', company: 'Neelam Agro', city: 'Sidhpur', gstin: gst('24AANCN3382G1Z'), phone: '9800000002', createdAt: hoursAgo(600) },
  { id: '3', role: 'supplier', status: 'approved', name: 'Mahendra Jat', company: 'Marudhar Seeds', city: 'Jalore', gstin: gst('08AAMCM7719H1Z'), phone: '9800000003', createdAt: hoursAgo(500) },
  { id: '4', role: 'buyer', status: 'approved', name: 'Anil Mehta', company: 'Sarita Health Foods', city: 'Ahmedabad', gstin: gst('24AASCS4410J1Z'), phone: '9800000004', createdAt: hoursAgo(420) },
  { id: '5', role: 'buyer', status: 'approved', name: 'Farida Contractor', company: 'Bluewater Exports', city: 'Mumbai', gstin: gst('27AABCB5529K1Z'), phone: '9800000005', createdAt: hoursAgo(300) },
  { id: '6', role: 'buyer', status: 'pending', name: 'Suresh Nair', company: 'Malabar Wellness', city: 'Kochi', gstin: gst('32AAECM6638L1Z'), phone: '9800000006', createdAt: hoursAgo(2) },
  { id: '7', role: 'supplier', status: 'pending', name: 'Jignesh Chaudhary', company: 'Umang Processing', city: 'Mehsana', gstin: gst('24AAFCU7747M1Z'), phone: '9800000007', createdAt: hoursAgo(5) },
];

const offer = (o: Partial<StoredOffer> & { supplierId: string | null; grade: Grade; quantityKg: number; askingPricePerKg: number }): StoredOffer => {
  const p = people.find((x) => x.id === o.supplierId);
  return { id: id(), note: null, open: true, bookedKg: 0, createdAt: new Date().toISOString(), negotiatedPricePerKg: null, certificate: null, supplierCompany: p?.company ?? null, supplierCity: p?.city ?? null, contactName: null, ...o };
};
const inquiry = (i: Partial<StoredInquiry> & { buyerId: string | null; grade: Grade; quantityKg: number }): StoredInquiry => {
  const p = people.find((x) => x.id === i.buyerId);
  return { id: id(), note: null, open: true, bookedKg: 0, createdAt: new Date().toISOString(), buyerPricePerKg: null, buyerCompany: p?.company ?? null, buyerCity: p?.city ?? null, contactName: null, ...i };
};

const g = (product: Product, purity: number | null = null, mesh: number | null = null): Grade => ({ product, purity, mesh });

const offers: StoredOffer[] = [
  offer({ supplierId: '1', grade: g('husk', 98), quantityKg: 20_000, askingPricePerKg: 520, createdAt: hoursAgo(30) }),
  offer({ supplierId: '1', grade: g('powder', 95, 60), quantityKg: 8_000, askingPricePerKg: 545, createdAt: hoursAgo(3) }),
  offer({ supplierId: '2', grade: g('husk', 95), quantityKg: 10_000, askingPricePerKg: 505, negotiatedPricePerKg: 498, createdAt: hoursAgo(26) }),
  offer({ supplierId: '3', grade: g('seed', 99), quantityKg: 15_000, askingPricePerKg: 142.5, createdAt: hoursAgo(50) }),
];
const inquiries: StoredInquiry[] = [
  inquiry({ buyerId: '4', grade: g('husk', 98), quantityKg: 5_000, note: 'Needs a sample first', createdAt: hoursAgo(28) }),
  inquiry({ buyerId: '4', grade: g('powder', 95), quantityKg: 12_000, createdAt: hoursAgo(1) }),
  inquiry({ buyerId: '5', grade: g('husk', 95), quantityKg: 18_000, note: 'For export', createdAt: hoursAgo(20) }),
];

const samples: Sample[] = [
  { id: 's1', offerId: offers[0].id, status: 'received', code: 'K7QM', supplierCourier: null, requestedAt: hoursAgo(27) },
  { id: 's2', offerId: offers[1].id, status: 'requested', code: 'R4HD', supplierCourier: null, requestedAt: hoursAgo(1) },
];

type StoredMatch = { id: string; offerId: string; inquiryId: string; quantityKg: number; status: MatchStatus; courier: string | null; feedback: string | null; createdAt: string; sentAt: string | null; quote?: Quote | null; deal?: StoredDeal | null; buyPricePerKg?: number | null; sellPricePerKg?: number | null };
type StoredDeal = Omit<Booking, 'quantityKg'> & { bookedOn: string; dispatchedOn: string | null; deliveredOn: string | null; transport: string | null; payments: Payment[] };
const matches: StoredMatch[] = [
  { id: 'm1', offerId: offers[0].id, inquiryId: inquiries[0].id, quantityKg: 5_000, status: 'samplesent', courier: 'By hand', feedback: null, createdAt: hoursAgo(26), sentAt: hoursAgo(4),
    quote: { quantityKg: 5_000, pricePerKg: 536, brokeragePerKg: 0, total: 2_680_000, status: 'sent', validUntil: new Date(Date.now() + 20 * 3_600_000).toISOString() } },
  { id: 'm2', offerId: offers[0].id, inquiryId: inquiries[2].id, quantityKg: 15_000, status: 'matched', courier: null, feedback: null, createdAt: hoursAgo(18), sentAt: null },
  { id: 'm3', offerId: offers[2].id, inquiryId: inquiries[2].id, quantityKg: 3_000, status: 'booked', courier: null, feedback: null, createdAt: hoursAgo(300), sentAt: null,
    deal: { mode: 'trader', buyPricePerKg: 498, sellPricePerKg: 512, buyerBrokeragePerKg: 0, supplierBrokeragePerKg: 0, gstPercent: 5, brokerageGstPercent: 0, buyerTerms: { kind: 'days', days: 7 }, supplierTerms: { kind: 'days', days: 15 },
      bookedOn: indiaDate(12), dispatchedOn: indiaDate(11), deliveredOn: indiaDate(9), transport: 'GJ 02 XX 0000', payments: [{ id: 'p1', side: 'buyer', amount: 1_000_000, paidOn: indiaDate(4), reference: 'NEFT' }] } },
  { id: 'm4', offerId: offers[1].id, inquiryId: inquiries[1].id, quantityKg: 2_000, status: 'booked', courier: null, feedback: null, createdAt: hoursAgo(200), sentAt: null,
    deal: { mode: 'broker', buyPricePerKg: 545, sellPricePerKg: 545, buyerBrokeragePerKg: 1, supplierBrokeragePerKg: 1, gstPercent: 5, brokerageGstPercent: 0, buyerTerms: { kind: 'advance', days: 0 }, supplierTerms: { kind: 'delivery', days: 0 },
      bookedOn: indiaDate(6), dispatchedOn: indiaDate(3), deliveredOn: indiaDate(0), transport: null, payments: [{ id: 'p2', side: 'buyer', amount: 1_146_500, paidOn: indiaDate(5), reference: 'RTGS' }] } },
];
/** One company can sell and buy. */
const can = (p: Person | undefined, side: 'supplier' | 'buyer') => p?.role === side || p?.role === 'both';
const partyRoles: string[] = ['supplier', 'buyer', 'both'];
/** Still being worked out. Once booked, the rest of the same lot can go to the same buyer in another deal. */
const unbooked = (m: StoredMatch) => m.status !== 'booked' && !ended(m);
const ended = (m: StoredMatch) => m.status === 'rejected' || m.status === 'cancelled';
const left = (x: { quantityKg: number; bookedKg: number }) => x.quantityKg - x.bookedKg;
function recount() {
  const booked = matches.filter((m) => m.status === 'booked');
  for (const o of offers) o.bookedKg = booked.filter((m) => m.offerId === o.id).reduce((sum, m) => sum + m.quantityKg, 0);
  for (const i of inquiries) i.bookedKg = booked.filter((m) => m.inquiryId === i.id).reduce((sum, m) => sum + m.quantityKg, 0);
}
function endUnbooked(which: (m: StoredMatch) => boolean) {
  for (const m of matches) if (which(m) && m.status !== 'booked' && !ended(m)) m.status = 'cancelled';
}

recount();

const owner: Me = {
  phone: '9999900001', status: 'approved', roles: ['superadmin', 'broker'], name: 'Nehal', company: 'Harvest & Co.',
  city: null, gstin: null, brokerName: null, brokerCode: 'ISAB01', dealMode: 'trader', whatsApp: true, language: 'gu', dailyRate: true, rejectReason: null,
};
const contacts = new Map<string, Contact>(people.map((p) => [p.phone, { whatsApp: true, dailyRate: true, language: p.gstin.startsWith('24') ? 'gu' : p.gstin.startsWith('08') ? 'hi' : 'en' }]));
contacts.set(owner.phone, { whatsApp: true, language: 'gu', dailyRate: true });

/** Every value that was ever replaced (history.ts). It only grows. */
const history: Change[] = [];
/** Each record as it was last written down. */
let seen = new Map<string, string>();
const tracked = () => ([['supply', offers], ['demand', inquiries], ['match', matches], ['sample', samples]] as const).flatMap(([kind, list]) => list.map((x) => ({ kind, id: x.id, text: JSON.stringify(x) })));
const watch = () => { seen = new Map(tracked().map((x) => [x.id, x.text])); };
function record() {
  const at = new Date().toISOString();
  for (const { kind, id, text } of tracked()) {
    const old = seen.get(id);
    if (old !== undefined && old !== text) for (const d of differences(JSON.parse(old), JSON.parse(text))) history.push({ at, kind, id, ...d });
    seen.set(id, text);
  }
}

/** Everything a person can change, as it is written to the phone. */
const snapshot = () => ({ phone, nextId, people, offers, inquiries, samples, matches, owner, contacts: [...contacts], messages: demoMessages, rates: takeRates(), history });
type Snapshot = ReturnType<typeof snapshot>;
const refill = <T,>(list: T[], from: T[]) => { list.length = 0; for (const x of from) list.push(x); };
function put(s: Snapshot) {
  phone = s.phone; nextId = s.nextId;
  refill(people, s.people); refill(offers, s.offers); refill(inquiries, s.inquiries); refill(samples, s.samples); refill(matches, s.matches); refill(demoMessages, s.messages);
  // A book saved without these must not take them over from the book that was open before.
  Object.assign(owner, { letterhead: null, brokeragePerKg: null }, s.owner);
  contacts.clear();
  for (const [number, contact] of s.contacts) contacts.set(number, contact);
  putRates(s.rates);
  // Books from before 1.7.0 have no history yet.
  refill(history, s.history ?? []);
  watch();
}
let phone = '';
/** The sample as it was before anyone changed it. */
let fresh = '';
let book: Book = 'sample';
const keep = () => { record(); return saveLocal(book, snapshot()); };

/** True while the lists hold the invented companies, so the screens can say so. */
export const isSampleBook = () => book === 'sample';

/** An empty book for real use. It never replaces one that is already there. */
export async function startBook(o: { name: string; company: string; phone: string }) {
  const wrong = rules.person({ ...o, city: '-' });
  if (wrong) throw new Error(wrong);
  if (await loadLocal<Snapshot>('own')) throw new Error('This phone already has a book. Open that one.');
  book = 'own';
  put({ phone: o.phone, nextId: 1, people: [], offers: [], inquiries: [], samples: [], matches: [], owner: { ...owner, ...o, roles: ['broker'], brokerCode: null, dealMode: 'trader', letterhead: null, brokeragePerKg: null },
    contacts: [[o.phone, { whatsApp: false, dailyRate: false, language: 'gu' }]], messages: [], rates: { cards: [], sources: [], reports: [], nextReport: 1 }, history: [] });
  await keep();
  await chooseBook('own');
}

/** Whose book this phone holds, or null when there is none. */
export async function ownBook() {
  const kept = await loadLocal<Snapshot>('own');
  return kept ? { name: kept.owner.name!, company: kept.owner.company! } : null;
}
export async function openOwnBook() {
  const kept = await loadLocal<Snapshot>('own');
  if (!kept) throw new Error('There is no book on this phone yet.');
  book = 'own';
  put({ ...kept, phone: kept.owner.phone });
  await chooseBook('own');
  await keep();
}
export async function openSample() {
  if (book === 'sample') return;
  const kept = await loadLocal<Snapshot>('sample');
  book = 'sample';
  put({ ...(kept ?? (JSON.parse(fresh) as Snapshot)), phone: '' });
  await chooseBook('sample');
}

const FORMAT = 'harvest-and-co-book';
/** The whole book as text. Meant to be read by the server too, when the data moves there. */
export const backupText = () => JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), book: snapshot() });

/** Checks every record, because one wrong value would only show up later, as a screen that no longer opens. */
function wellFormed(s: Snapshot): boolean {
  const text = (x: unknown): x is string => typeof x === 'string';
  const filled = (x: unknown) => text(x) && x !== '';
  const maybe = (x: unknown) => x === null || x === undefined || text(x);
  const amount = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  const date = (x: unknown) => text(x) && !Number.isNaN(Date.parse(x));
  const lists = [s.people, s.offers, s.inquiries, s.samples, s.matches, s.contacts, s.messages, s.rates.cards, s.rates.sources, s.rates.reports];
  if (!lists.every(Array.isArray) || !Number.isInteger(s.nextId) || !amount(s.rates.nextReport)) return false;
  if (!rules.validPhone(s.owner.phone) || !filled(s.owner.name) || !filled(s.owner.company) || !s.owner.roles.includes('broker')) return false;
  // Every record has its own id, below the counter for the next one, and points only at records in the file.
  const ids = [...s.people, ...s.offers, ...s.inquiries, ...s.matches].map((x) => x.id);
  if (!ids.every(filled) || new Set(ids).size !== ids.length || ids.some((x) => Number(x) >= s.nextId)) return false;
  const has = (list: { id: string }[]) => { const known = new Set(list.map((x) => x.id)); return (x: string) => known.has(x); };
  const person = has(s.people), lot = has(s.offers), wish = has(s.inquiries);
  // A lot or demand has its party, or else the name of whoever it came through.
  const party = (id: string | null, company: string | null, contact: unknown) => maybe(contact) && (id === null ? company === null && filled(contact) : person(id) && filled(company));
  const named = new Set([...s.offers.filter((o) => o.supplierId !== null), ...s.inquiries.filter((i) => i.buyerId !== null)].map((x) => x.id));
  const phones = new Set(s.contacts.map(([number, c]) => (typeof c.whatsApp === 'boolean' && ['en', 'gu', 'hi'].includes(c.language) ? number : '')));
  const gradeOk = (x: Grade) => rules.grade(x) === null;
  const termsOk = (x: { kind: string; days: number }) => ['advance', 'delivery', 'days'].includes(x.kind) && amount(x.days);
  const dealOk = (d: StoredDeal) => (d.mode === 'trader' || d.mode === 'broker') && [d.buyPricePerKg, d.sellPricePerKg, d.buyerBrokeragePerKg, d.supplierBrokeragePerKg, d.gstPercent, d.brokerageGstPercent].every(amount)
    && termsOk(d.buyerTerms) && termsOk(d.supplierTerms) && date(d.bookedOn) && [d.dispatchedOn, d.deliveredOn].every((x) => x === null || date(x)) && maybe(d.transport)
    && d.payments.every((p) => filled(p.id) && (p.side === 'buyer' || p.side === 'supplier') && amount(p.amount) && date(p.paidOn) && maybe(p.reference));
  return phones.has(s.owner.phone) && (!s.owner.letterhead || rules.letterhead(s.owner.letterhead) === null)
    && s.people.every((p) => partyRoles.includes(p.role) && ['approved', 'pending', 'rejected'].includes(p.status) && [p.name, p.company, p.city, p.gstin, p.phone].every(filled) && phones.has(p.phone) && date(p.createdAt) && (p.earlier === undefined || p.earlier.every((e) => filled(e.company) && filled(e.gstin) && date(e.until))))
    && s.offers.every((o) => party(o.supplierId, o.supplierCompany, o.contactName) && gradeOk(o.grade) && amount(o.quantityKg) && amount(o.askingPricePerKg) && amount(o.bookedKg) && (o.negotiatedPricePerKg === null || amount(o.negotiatedPricePerKg)) && (!o.certificate || rules.certificate(o.certificate, o.grade) === null) && typeof o.open === 'boolean' && maybe(o.note) && date(o.createdAt))
    && s.inquiries.every((i) => party(i.buyerId, i.buyerCompany, i.contactName) && gradeOk(i.grade) && amount(i.quantityKg) && amount(i.bookedKg) && rules.maybePrice(i.buyerPricePerKg) === null && typeof i.open === 'boolean' && maybe(i.note) && date(i.createdAt))
    && s.samples.every((x) => filled(x.id) && lot(x.offerId) && ['requested', 'sent', 'received'].includes(x.status) && filled(x.code) && date(x.requestedAt))
    && s.matches.every((m) => lot(m.offerId) && wish(m.inquiryId) && ['matched', 'samplesent', 'approved', 'rejected', 'booked', 'cancelled'].includes(m.status) && amount(m.quantityKg) && [m.buyPricePerKg, m.sellPricePerKg].every((x) => x === undefined || x === null || amount(x)) && date(m.createdAt) && (m.sentAt === null || date(m.sentAt)) && maybe(m.courier) && maybe(m.feedback)
      && (m.deal ? dealOk(m.deal) && named.has(m.offerId) && named.has(m.inquiryId) : m.status !== 'booked') && (!m.quote || (amount(m.quote.pricePerKg) && amount(m.quote.brokeragePerKg) && amount(m.quote.total) && date(m.quote.validUntil))))
    && s.messages.every((m) => [m.id, m.text, m.to].every(text) && Array.isArray(m.buttons) && Array.isArray(m.keys) && date(m.createdAt))
    && s.rates.sources.every((x) => filled(x.id) && filled(x.name)) && s.rates.reports.every((r) => filled(r.id) && amount(r.pricePerKg))
    && s.rates.cards.every((c) => date(c.date) && c.lines.every((l) => [l.low, l.middle, l.high].every(amount)))
    && (s.history === undefined || (Array.isArray(s.history) && s.history.every((c) => date(c.at) && [c.kind, c.id, c.field].every(filled) && (!isPrice(c.field) || [c.from, c.to].every((x) => x === null || amount(x))))));
}

/** Reads a backup without changing anything, so the person can see what is in it first. */
export function readBackup(text: string) {
  try {
    const b = JSON.parse(text) as { format: string; version: number; savedAt: string; book: Snapshot };
    const s = b.book;
    if (b.format !== FORMAT || b.version !== 1 || !wellFormed(s)) throw new Error();
    return { savedAt: b.savedAt, company: s.owner.company!, people: s.people.length, lots: s.offers.length, demands: s.inquiries.length, deals: s.matches.filter((m) => m.status === 'booked').length, book: s };
  } catch {
    throw new Error("This isn't a Harvest & Co. backup, or the file is damaged. Nothing was changed.");
  }
}
export type Backup = ReturnType<typeof readBackup>;
export async function restoreBackup(b: Backup) {
  book = 'own';
  put({ ...b.book, phone: b.book.owner.phone });
  await keep();
  await chooseBook('own');
}

/** Forgets what was entered on this phone and goes back to the sample data. */
export async function resetDemo() { await openSample(); put(JSON.parse(fresh)); await clearSample(); }

/** Saves after every action, also one that ends in an error message. */
export function demoApi(): Api {
  const api = memoryApi() as unknown as Record<string, (...a: never[]) => Promise<unknown>>;
  const refuse = checks as Record<string, ((...a: never[]) => rules.Problem) | undefined>;
  // One change at a time, each checked just before it is made, so a double tap can't do anything twice.
  let turn: Promise<unknown> = Promise.resolve();
  for (const [name, call] of Object.entries(api)) {
    if (name === 'restore') continue;
    const check = refuse[name];
    if (!check) { api[name] = async (...a) => { try { return await call(...a); } finally { await keep(); } }; continue; }
    api[name] = (...a) => {
      const mine = turn.then(async () => {
        const wrong = check(...a);
        if (wrong) throw new Error(wrong);
        try { return await call(...a); } finally { await keep(); }
      });
      turn = mine.catch(() => {});
      return mine;
    };
  }
  return api as unknown as Api;
}

const byId = <T extends { id: string }>(list: T[], wanted: string) => list.find((x) => x.id === wanted);
const NONE = 'Not found.';
const sameGrade = (a: Grade, b: Grade) => a.product === b.product && a.purity === b.purity && a.mesh === b.mesh;
/** Nobody named is fine; somebody unknown is not. */
const partyOk = (wanted: string | undefined, side: 'supplier' | 'buyer') => wanted === undefined || people.some((p) => p.id === wanted && can(p, side) && p.status === 'approved');
/** Runs before the change of the same name. Taps by the invented supplier and buyer in the sample pass through the same rules. */
const checks: { [K in keyof Api]?: (...a: Parameters<Api[K]>) => rules.Problem } = {
  addPerson: (b) => (!partyRoles.includes(b.role) ? 'Choose supplier, buyer or both.' : rules.person(b)),
  updatePerson: (personId, b) => (byId(people, personId)?.status !== 'approved' ? NONE : rules.person(b)),
  removePerson: (personId) => (!['approved', 'rejected'].includes(byId(people, personId)?.status ?? '') ? NONE
    : offers.some((o) => o.supplierId === personId) || inquiries.some((i) => i.buyerId === personId) ? "They have supply or demand in your book, so they can't be deleted." : null),
  updateOffer: (offerId, b) => { const o = byId(offers, offerId);
    return !o?.open ? NONE : rules.stock(b) ?? (rules.validPrice(b.askingPricePerKg) ? null : 'Enter the asking price per kg.') ?? rules.keepsBooked(b.quantityKg, o.bookedKg)
      ?? (!sameGrade(o.grade, b.grade) && (samples.some((x) => x.offerId === offerId) || matches.some((m) => m.offerId === offerId && !ended(m))) ? "This lot already has a sample or a match, so its type and purity can't change. Close it and add a new one." : null)
      ?? (o.certificate && b.grade.product !== 'husk' ? 'This lot has a lab certificate, so it stays husk.' : null) ?? rules.contact(b.contactName, o.supplierId, 'supplier'); },
  updateInquiry: (inquiryId, b) => { const i = byId(inquiries, inquiryId);
    return !i?.open ? NONE : rules.stock(b) ?? rules.maybePrice(b.buyerPricePerKg) ?? rules.keepsBooked(b.quantityKg, i.bookedKg)
      ?? (!sameGrade(i.grade, b.grade) && matches.some((m) => m.inquiryId === inquiryId && !ended(m)) ? "This demand already has a match, so its type and purity can't change. Close it and add a new one." : null) ?? rules.contact(b.contactName, i.buyerId, 'buyer'); },
  setPersonRole: (personId, role) => (!partyRoles.includes(role) ? 'Choose supplier, buyer or both.' : byId(people, personId)?.status !== 'approved' ? NONE
    : role === 'buyer' && offers.some((o) => o.supplierId === personId) ? 'They have supply in your book, so they stay a supplier.'
      : role === 'supplier' && inquiries.some((i) => i.buyerId === personId) ? 'They have demand in your book, so they stay a buyer.' : null),
  decide: (personId) => { const p = byId(people, personId); return !p ? NONE : p.status !== 'pending' ? 'This request has already been decided.' : null; },
  addOffer: (b) => rules.stock(b) ?? (rules.validPrice(b.askingPricePerKg) ? null : 'Enter the asking price per kg.') ?? (partyOk(b.supplierId, 'supplier') ? null : 'Choose one of your approved suppliers.') ?? (phone === owner.phone ? rules.contact(b.contactName, b.supplierId, 'supplier') : null),
  addInquiry: (b) => rules.stock(b) ?? rules.maybePrice(b.buyerPricePerKg) ?? (partyOk(b.buyerId, 'buyer') ? null : 'Choose one of your approved buyers.') ?? (phone === owner.phone ? rules.contact(b.contactName, b.buyerId, 'buyer') : null),
  setSupplier: (offerId, personId) => { const o = byId(offers, offerId);
    return !o?.open ? NONE : o.supplierId !== null ? 'This lot already has a supplier.' : !personId || !partyOk(personId, 'supplier') ? 'Choose one of your approved suppliers.'
      : matches.some((m) => m.offerId === offerId && !ended(m) && byId(inquiries, m.inquiryId)!.buyerId === personId) ? 'They are the buyer in a match with this lot.' : null; },
  setBuyer: (inquiryId, personId) => { const i = byId(inquiries, inquiryId);
    return !i?.open ? NONE : i.buyerId !== null ? 'This demand already has a buyer.' : !personId || !partyOk(personId, 'buyer') ? 'Choose one of your approved buyers.'
      : matches.some((m) => m.inquiryId === inquiryId && !ended(m) && byId(offers, m.offerId)!.supplierId === personId) ? 'They are the supplier in a match with this demand.' : null; },
  setNegotiatedPrice: (offerId, price) => (!byId(offers, offerId) ? NONE : price === null ? null : rules.price(price)),
  setCertificate: (offerId, c) => { const o = byId(offers, offerId); return !o ? NONE : c ? rules.certificate(c, o.grade) : o.certificate ? null : NONE; },
  setLetterhead: (h) => rules.letterhead(h),
  closeOffer: (offerId) => (byId(offers, offerId) ? null : NONE),
  closeInquiry: (inquiryId) => (byId(inquiries, inquiryId) ? null : NONE),
  addMatch: (b) => rules.pair(byId(offers, b.offerId), byId(inquiries, b.inquiryId), matches.some((m) => m.offerId === b.offerId && m.inquiryId === b.inquiryId && unbooked(m)), b.acceptLowerGrade) ?? rules.quantity(b.quantityKg) ?? rules.prices(b),
  setPrices: (matchId, b) => rules.unbooked(byId(matches, matchId)) ?? rules.quantity(b.quantityKg) ?? rules.prices(b),
  askForSample: (offerId) => (!byId(offers, offerId)?.open ? NONE : samples.some((x) => x.offerId === offerId) ? 'You already asked for a sample of this lot.' : null),
  markSampleSent: (sampleId, courier) => { const x = byId(samples, sampleId); return !x ? NONE : x.status !== 'requested' ? 'This sample is already marked as sent.' : rules.note(courier); },
  markSampleReceived: (sampleId) => (byId(samples, sampleId) ? null : NONE),
  sendSample: (matchId, courier) => rules.step(byId(matches, matchId), 'matched') ?? (samples.some((x) => x.offerId === matchOf(matchId).offerId && x.status === 'received') ? null : "You don't have a sample of this lot yet.") ?? rules.note(courier),
  skipSample: (matchId) => rules.step(byId(matches, matchId), 'matched'),
  answerSample: (matchId, _approve, feedback) => rules.step(byId(matches, matchId), 'samplesent') ?? rules.note(feedback, 500),
  sendQuote: (matchId, q) => rules.step(byId(matches, matchId), null) ?? (matchOf(matchId).status !== 'booked' && !buyerOf(matchId) ? 'Add the buyer first. A quote needs someone to receive it.' : null) ?? rules.quote(matchOf(matchId), q),
  answerQuote: (matchId) => { const m = byId(matches, matchId); return !m?.quote ? NONE : m.status === 'booked' || ended(m) || m.quote.status === 'accepted' || m.quote.status === 'declined' ? 'This quote is no longer open.' : null; },
  book: (matchId, b) => rules.unbooked(byId(matches, matchId)) ?? rules.named(byId(offers, matchOf(matchId).offerId)!.supplierId, byId(inquiries, matchOf(matchId).inquiryId)!.buyerId) ?? rules.quantity(b.quantityKg) ?? rules.booking(matchOf(matchId), b),
  dispatch: (matchId, d) => rules.step(byId(matches, matchId), 'booked') ?? rules.dispatch(matchOf(matchId), d),
  markDelivered: (matchId) => rules.step(byId(matches, matchId), 'booked') ?? (matchOf(matchId).deal!.dispatchedOn ? null : 'Mark it as dispatched first.'),
  addPayment: (matchId, p) => rules.step(byId(matches, matchId), 'booked') ?? rules.payment(matchOf(matchId), p),
  removePayment: (matchId, paymentId) => rules.step(byId(matches, matchId), 'booked') ?? (matchOf(matchId).deal!.payments.some((p) => p.id === paymentId) ? null : 'That payment is already removed.'),
  cancelMatch: (matchId) => rules.step(byId(matches, matchId), null) ?? rules.cancel(matchOf(matchId)),
  setMyBrokerage: (perKg) => (rules.validBrokerage(perKg) ? null : 'Enter the brokerage per kg.'),
  setUsualBrokerage: (perKg) => (rules.validBrokerage(perKg) ? null : 'Enter the brokerage per kg.'),
  addRateSource: (b) => rules.rateSource(b, takeRates().sources.map((x) => x.phone)),
  reportRates: (_sourceId, list) => rules.rates(list) ?? (list.length ? null : 'Enter at least one rate.'),
  publishRates: (estimates) => rules.rates(estimates),
};

function memoryApi(): Api {
  let code = '';
  const newestFirst = <T extends { createdAt: string }>(list: T[]) => [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const isBroker = () => phone === owner.phone;
  const self = () => people.find((p) => p.phone === phone);
  const whoAmI = (): Me => {
    if (isBroker()) return { ...owner, ...contacts.get(owner.phone)! };
    const p = self();
    const blank = { ...(contacts.get(phone) ?? { whatsApp: false, language: null, dailyRate: false }), phone, brokerCode: null, dealMode: null, rejectReason: null };
    return p
      ? { ...blank, status: p.status, roles: p.role === 'both' ? ['supplier', 'buyer'] : [p.role], name: p.name, company: p.company, city: p.city, gstin: p.gstin, brokerName: p.role === 'broker' ? null : owner.name }
      : { ...blank, status: 'new', roles: [], name: null, company: null, city: null, gstin: null, brokerName: null };
  };
  const wait = <T,>(value: T) => new Promise<T>((done) => setTimeout(() => done(value), 220));
  const checkGst = (gstin: string, except?: string) => {
    if (!isValidGstin(gstin)) throw new Error("That GST number isn't valid. Check all 15 characters.");
    if (people.some((p) => p.gstin === gstin && p.id !== except)) throw new Error('This GST number is already registered.');
  };

  return {
    requestOtp() {
      code = String(Math.floor(100_000 + Math.random() * 900_000));
      return wait({ devCode: code });
    },
    async verify(p, entered) {
      await wait(null);
      if (entered !== code) throw new Error('That code is wrong or has expired. Check it, or request a new one.');
      phone = p;
      return whoAmI();
    },
    async restore() {
      fresh = JSON.stringify(snapshot());
      if ((await chosenBook()) === 'own') {
        const mine = await loadLocal<Snapshot>('own');
        if (mine) { book = 'own'; put(mine); return phone ? whoAmI() : null; }
      }
      const kept = await loadLocal<Snapshot>('sample');
      if (!kept) return null;
      try { put(kept); } catch { await resetDemo(); }
      return phone ? whoAmI() : null;
    },
    async signOut() { phone = ''; },
    async deleteAccount() { await wait(null); throw new Error("This version has no account to delete. Uninstalling the app erases everything on this phone, so take a backup first."); },
    me: () => wait(whoAmI()),
    async register(body) {
      await wait(null);
      checkGst(body.gstin);
      if (body.role !== 'broker' && body.brokerCode !== owner.brokerCode) throw new Error('No broker has that code. Ask your broker for the right one.');
      const { brokerCode: _, whatsApp, language, dailyRate, ...details } = body;
      contacts.set(phone, { whatsApp, language, dailyRate });
      people.push({ id: id(), status: 'pending', phone, createdAt: new Date().toISOString(), ...details });
      tell(self()!, 'account_waiting', () => [body.name, body.company, owner.name!]);
      tell(null, 'approval_needed', () => [body.company, body.city]);
      return whoAmI();
    },
    people: () => wait(newestFirst(people).map((p) => ({ ...p, ...contacts.get(p.phone) }))),
    async addPerson(body) {
      await wait(null);
      // A mobile number may repeat: one person can run several companies.
      checkGst(body.gstin);
      const { whatsApp, language, dailyRate, ...typed } = body;
      const details = { ...typed, name: body.name.trim(), company: body.company.trim(), city: body.city.trim() };
      const person: Person = { id: id(), status: 'approved', createdAt: new Date().toISOString(), ...details };
      people.push(person);
      if (body.phone !== owner.phone) contacts.set(body.phone, { whatsApp, language, dailyRate });
      tell(person, 'account_added', () => [body.name, owner.name!, body.company]);
      return person;
    },
    async updatePerson(personId, body) {
      await wait(null);
      checkGst(body.gstin, personId);
      const p = byId(people, personId)!;
      const { whatsApp, language, dailyRate, phone: number, gstin } = body;
      const [name, company, city] = [body.name.trim(), body.company.trim(), body.city.trim()];
      // Booked deals were made under the old name and number, so those stay on record.
      const traded = matches.some((m) => m.status === 'booked' && (buyerOf(m.id)?.id === personId || supplierOf(m.id)?.id === personId));
      if (traded && (company !== p.company || gstin !== p.gstin)) p.earlier = [...(p.earlier ?? []), { company: p.company, gstin: p.gstin, until: indiaDate() }];
      const old = p.phone;
      Object.assign(p, { name, company, city, gstin, phone: number });
      forgetContact(old);
      if (number !== owner.phone) contacts.set(number, { whatsApp, language, dailyRate });
      for (const o of offers) if (o.supplierId === personId) Object.assign(o, { supplierCompany: company, supplierCity: city });
      for (const i of inquiries) if (i.buyerId === personId) Object.assign(i, { buyerCompany: company, buyerCity: city });
    },
    async removePerson(personId) { const [gone] = people.splice(people.findIndex((p) => p.id === personId), 1); forgetContact(gone.phone); await wait(null); },
    async updateOffer(offerId, { grade, quantityKg, askingPricePerKg, note, contactName }) { Object.assign(byId(offers, offerId)!, { grade, quantityKg, askingPricePerKg, note: note?.trim() || null, contactName: contactName?.trim() || null }); await wait(null); },
    async updateInquiry(inquiryId, { grade, quantityKg, note, buyerPricePerKg, contactName }) { Object.assign(byId(inquiries, inquiryId)!, { grade, quantityKg, note: note?.trim() || null, buyerPricePerKg: buyerPricePerKg ?? null, contactName: contactName?.trim() || null }); await wait(null); },
    async setPersonRole(personId, role) { byId(people, personId)!.role = role; await wait(null); },
    async useCompany() { return wait(whoAmI()); },
    async decide(personId, approve, reason) {
      await wait(null);
      const person = people.find((p) => p.id === personId)!;
      person.status = approve ? 'approved' : 'rejected';
      tell(person, approve ? 'account_approved' : 'account_rejected', () => [person.name, approve ? owner.name! : reason || '-']);
    },
    offers: () => wait(newestFirst(isBroker() ? offers : offers.filter((o) => o.supplierId === self()?.id)
      .map(({ negotiatedPricePerKg: _n, supplierCompany: _c, supplierCity: _t, supplierId: _s, contactName: _w, ...own }) => own as StoredOffer))),
    async addOffer({ supplierId, ...body }) { const o = offer({ ...body, note: body.note?.trim() || null, contactName: (isBroker() && body.contactName?.trim()) || null, supplierId: supplierId ?? self()?.id ?? null }); offers.push(o); noteSupply(o, isBroker()); await wait(null); },
    async setSupplier(offerId, personId) { const o = byId(offers, offerId)!, p = personOf(personId)!; Object.assign(o, { supplierId: p.id, supplierCompany: p.company, supplierCity: p.city }); noteSupply(o, true); await wait(null); },
    async setNegotiatedPrice(offerId, price) { offers.find((o) => o.id === offerId)!.negotiatedPricePerKg = price; await wait(null); },
    async closeOffer(offerId) { offers.find((o) => o.id === offerId)!.open = false; endUnbooked((m) => m.offerId === offerId); await wait(null); },
    inquiries: () => wait(newestFirst(isBroker() ? inquiries : inquiries.filter((i) => i.buyerId === self()?.id)
      .map(({ buyerCompany: _c, buyerCity: _t, buyerId: _b, buyerPricePerKg: _p, contactName: _w, ...own }) => own as StoredInquiry))),
    async addInquiry({ buyerId, ...body }) { const i = inquiry({ ...body, buyerPricePerKg: isBroker() ? body.buyerPricePerKg ?? null : null, note: body.note?.trim() || null, contactName: (isBroker() && body.contactName?.trim()) || null, buyerId: buyerId ?? self()?.id ?? null }); inquiries.push(i); noteDemand(i, isBroker()); await wait(null); },
    async setBuyer(inquiryId, personId) { const i = byId(inquiries, inquiryId)!, p = personOf(personId)!; Object.assign(i, { buyerId: p.id, buyerCompany: p.company, buyerCity: p.city }); noteDemand(i, true); await wait(null); },
    async closeInquiry(inquiryId) { inquiries.find((i) => i.id === inquiryId)!.open = false; endUnbooked((m) => m.inquiryId === inquiryId); await wait(null); },
    priceHistory: (recordId) => wait(isBroker() ? history.filter((c) => c.id === recordId && isPrice(c.field)).map(({ at, field, from, to }) => ({ at, by: null, field, from: from as number | null, to: to as number | null })) : []),
    market() {
      const order: Product[] = ['husk', 'powder', 'seed', 'khakha', 'chit'];
      const totals = new Map<string, GradeTotal>();
      const add = (grade: Grade, side: 'supplyKg' | 'demandKg', kg: number) => {
        const key = `${grade.product} ${grade.purity}`;
        if (!totals.has(key)) totals.set(key, { product: grade.product, purity: grade.purity, supplyKg: 0, demandKg: 0 });
        totals.get(key)![side] += kg;
      };
      for (const o of offers) if (o.open) add(o.grade, 'supplyKg', left(o));
      for (const i of inquiries) if (i.open) add(i.grade, 'demandKg', left(i));
      const grades = [...totals.values()].filter((t) => t.supplyKg + t.demandKg > 0)
        .sort((a, b) => order.indexOf(a.product) - order.indexOf(b.product) || (b.purity ?? 0) - (a.purity ?? 0));
      return wait({ supplyKg: grades.reduce((sum, t) => sum + t.supplyKg, 0), demandKg: grades.reduce((sum, t) => sum + t.demandKg, 0), grades });
    },
    candidates(inquiryId) {
      const { grade: wanted, buyerId } = inquiries.find((i) => i.id === inquiryId)!;
      const gap = (o: StoredOffer) => Math.abs((o.grade.purity ?? 0) - (wanted.purity ?? 0));
      const price = (o: StoredOffer) => o.negotiatedPricePerKg ?? o.askingPricePerKg;
      return wait(offers
        .filter((o) => o.open && left(o) > 0 && (buyerId === null || o.supplierId !== buyerId) && o.grade.product === wanted.product && !matches.some((m) => m.offerId === o.id && m.inquiryId === inquiryId && unbooked(m)))
        .map((o) => { const reason = shortfall(o.grade, wanted); return { offer: o as Offer, leftKg: left(o), fits: !reason, reason }; })
        .sort((a, b) => Number(b.fits) - Number(a.fits) || gap(a.offer as StoredOffer) - gap(b.offer as StoredOffer) || price(a.offer as StoredOffer) - price(b.offer as StoredOffer)));
    },
    buyersFor(offerId) {
      const { grade: have, supplierId } = offers.find((o) => o.id === offerId)!;
      const gap = (w: Wanted) => Math.abs((w.inquiry.grade.purity ?? 0) - (have.purity ?? 0));
      return wait(inquiries
        .filter((i) => i.open && i.quantityKg > i.bookedKg && (supplierId === null || i.buyerId !== supplierId) && i.grade.product === have.product && !matches.some((m) => m.offerId === offerId && m.inquiryId === i.id && unbooked(m)))
        .map((i): Wanted => { const reason = shortfall(have, i.grade); return { inquiry: i, leftKg: i.quantityKg - i.bookedKg, fits: !reason, reason }; })
        .sort((a, b) => Number(b.fits) - Number(a.fits) || gap(a) - gap(b)));
    },
    brokerMatches: () => wait(newestFirst(matches).map((m): BrokerMatch => {
      const o = offers.find((x) => x.id === m.offerId)!;
      const i = inquiries.find((x) => x.id === m.inquiryId)!;
      return { ...m, sampleSent: !!m.sentAt, quote: m.quote ?? null, deal: m.deal ? dealView(m.quantityKg, m.deal) : null, supplierId: o.supplierId, buyerId: i.buyerId, supplierCompany: o.supplierCompany, buyerCompany: i.buyerCompany, supplierContact: o.contactName ?? null, buyerContact: i.contactName ?? null, grade: o.grade, wantedGrade: i.grade, pricePerKg: o.negotiatedPricePerKg ?? o.askingPricePerKg, sample: samples.find((x) => x.offerId === o.id) ?? null };
    })),
    buyerMatches: () => wait(newestFirst(matches).filter((m) => (m.sentAt || m.quote || m.deal) && inquiries.find((i) => i.id === m.inquiryId)!.buyerId === self()?.id).map((m): BuyerMatch => ({
      quote: m.quote ?? null, deal: buyerDeal(m), id: m.id, inquiryId: m.inquiryId, quantityKg: m.quantityKg, status: m.status, courier: m.courier, feedback: m.feedback, sentAt: m.sentAt ?? m.createdAt,
      grade: offers.find((o) => o.id === m.offerId)!.grade, code: m.sentAt ? samples.find((x) => x.offerId === m.offerId)!.code! : null,
    }))),
    async addMatch({ offerId, inquiryId, quantityKg, buyPricePerKg = null, sellPricePerKg = null }) {
      await wait(null);
      checkQuantity(offerId, inquiryId, quantityKg);
      const added = { id: id(), offerId, inquiryId, quantityKg, status: 'matched' as const, courier: null, feedback: null, createdAt: new Date().toISOString(), sentAt: null, buyPricePerKg, sellPricePerKg };
      matches.push(added);
      return { id: added.id };
    },
    async setPrices(matchId, { quantityKg, buyPricePerKg, sellPricePerKg }) {
      await wait(null);
      const m = matchOf(matchId);
      checkQuantity(m.offerId, m.inquiryId, quantityKg);
      Object.assign(m, { quantityKg, buyPricePerKg, sellPricePerKg });
    },
    samples: () => wait(isBroker() ? [...samples] : samples.flatMap((x) => {
      const o = offers.find((y) => y.id === x.offerId)!;
      return o.supplierId === self()?.id ? [{ id: x.id, offerId: x.offerId, status: x.status, requestedAt: x.requestedAt, grade: o.grade, lotKg: o.quantityKg }] : [];
    })),
    async askForSample(offerId) { samples.push({ id: id(), offerId, status: 'requested', code: Math.random().toString(36).slice(2, 6).toUpperCase(), supplierCourier: null, requestedAt: new Date().toISOString() }); const o = offers.find((x) => x.id === offerId)!, p = personOf(o.supplierId); if (p) tell(p, 'sample_needed', (w) => [p.name, w.grade(o.grade), w.kg(o.quantityKg), owner.name!], undefined, samples[samples.length - 1].id); await wait(null); },
    async markSampleSent(sampleId, courier) { const x = samples.find((y) => y.id === sampleId)!; Object.assign(x, { status: 'sent', supplierCourier: courier || null }); const o = offers.find((y) => y.id === x.offerId)!; tell(null, 'sample_coming', (w) => [o.supplierCompany!, w.grade(o.grade)]); await wait(null); },
    async markSampleReceived(sampleId) { samples.find((x) => x.id === sampleId)!.status = 'received'; await wait(null); },
    async sendSample(matchId, courier) { Object.assign(matchOf(matchId), { status: 'samplesent', courier: courier.trim() || null, sentAt: new Date().toISOString() }); toBuyer(matchId, 'sample_sent', (p, g, kg, notGiven) => [p.name, codeOf(matchId), g, kg, courier.trim() || notGiven]); await wait(null); },
    async skipSample(matchId) { matchOf(matchId).status = 'approved'; await wait(null); },
    async answerSample(matchId, approve, feedback) { Object.assign(matchOf(matchId), { status: approve ? 'approved' : 'rejected', feedback: feedback?.trim() || null }); if (!isBroker()) toBroker(matchId, approve ? 'sample_approved' : 'sample_rejected', (p, g) => [p.company, codeOf(matchId), g]); await wait(null); },
    async book(matchId, { quantityKg, ...terms }) {
      await wait(null);
      const m = matchOf(matchId);
      checkQuantity(m.offerId, m.inquiryId, quantityKg);
      toBuyer(matchId, 'order_booked', (p, g) => [p.name, g, quantityKg]);
      toSupplier(matchId, 'lot_booked', (p, g) => [p.name, g, quantityKg]);
      Object.assign(m, { status: 'booked', quantityKg, deal: { ...terms, bookedOn: indiaDate(), dispatchedOn: null, deliveredOn: null, transport: null, payments: [] } });
      recount();
    },
    async setCertificate(offerId, c) {
      const t = (x: string | null) => x?.trim() || null;
      byId(offers, offerId)!.certificate = c && { ...c, batchNo: c.batchNo.trim(), manufacturer: c.manufacturer.trim(), testedBy: t(c.testedBy), reportNo: t(c.reportNo), method: c.method.trim(), results: { ...c.results } };
      await wait(null);
    },
    async setLetterhead(h) { owner.letterhead = { company: h.company.trim(), address: h.address.trim(), phone: h.phone.trim(), email: h.email.trim(), gstin: h.gstin.trim() }; await wait(null); },
    async setWhatsApp(contact) { contacts.set(phone, contact); await wait(null); },
    ...demoRates({
      wait,
      canSee: (audience) => isBroker() || audience === 'everyone' || (audience === 'suppliers' && can(self(), 'supplier')),
      ask: (source) => say({ name: source.name, role: 'source' }, source.language, 'rate_ask', () => [source.name, owner.name!], {}),
      subscribers: () => people.filter((p, i) => people.findIndex((q) => q.phone === p.phone && q.status === 'approved') === i && p.status === 'approved' && contacts.get(p.phone)?.dailyRate && contacts.get(p.phone)?.whatsApp),
      send: (person, date, line) => { const { language } = contacts.get(person.phone)!; say({ name: person.company, role: person.role }, language, 'daily_rate', () => [date, line(language), owner.name!], {}); },
    }),
    messages: () => wait({ connected: false, messages: [...demoMessages].reverse() }),
    async setDealMode(mode) { owner.dealMode = mode; await wait(null); },
    async setMyBrokerage(perKg) { owner.brokeragePerKg = perKg; await wait(null); },
    // Partners and blocking need the server: one phone has only one person.
    admin: () => wait({ brokeragePerKg: owner.brokeragePerKg ?? 1, partners: [], users: [], log: [] }),
    async setUsualBrokerage(perKg) { owner.brokeragePerKg = perKg; await wait(null); },
    async addPartner() { throw new Error('Partners need the server version of the app.'); },
    async removePartner() { throw new Error('Partners need the server version of the app.'); },
    async setBlocked() { throw new Error('Blocking needs the server version of the app.'); },
    async sendQuote(matchId, { validHours, ...q }) {
      const m = matchOf(matchId);
      m.quote = { ...q, quantityKg: m.quantityKg, total: (m.quantityKg * (Math.round(q.pricePerKg * 100) + Math.round(q.brokeragePerKg * 100))) / 100, status: 'sent', validUntil: new Date(Date.now() + validHours * 3_600_000).toISOString() };
      quoteMessage(m);
      await wait(null);
    },
    async answerQuote(matchId, answer) { const q = matchOf(matchId).quote!; q.status = answer; toBroker(matchId, answer === 'accepted' ? 'price_accepted' : answer === 'declined' ? 'price_declined' : 'price_call', (p, g, kg) => [p.company, answer === 'callme' ? p.phone : rupees(q.pricePerKg), g, kg]); await wait(null); },
    async dispatch(matchId, { transport }) { Object.assign(matchOf(matchId).deal!, { dispatchedOn: indiaDate(), transport: transport?.trim() || null }); toBuyer(matchId, 'goods_dispatched', (p, g, kg, notGiven) => [p.name, g, kg, transport?.trim() || notGiven]); await wait(null); },
    async markDelivered(matchId) { const m = matchOf(matchId);
      if (m.deal!.deliveredOn) return;
      m.deal!.deliveredOn = indiaDate();
      const d = dealView(m.quantityKg, m.deal!);
      const paid = d.buyerPaid >= d.buyerTotal;
      toBuyer(matchId, paid ? 'goods_delivered_paid' : 'goods_delivered', (p, g, kg) => [p.name, g, kg, ...(paid ? [] : [day(d.buyerDueOn!)])]);
      if (d.supplierPaid < d.supplierTotal) toSupplier(matchId, 'lot_delivered', (p, g, kg) => [p.name, g, kg, day(d.supplierDueOn!)]);
      await wait(null);
    },
    async addPayment(matchId, { aheadOfBuyer: _, ...payment }) { matchOf(matchId).deal!.payments.unshift({ ...payment, reference: payment.reference?.trim() || null, id: id() }); if (payment.side === 'buyer') toBuyer(matchId, 'payment_received', (p, g, kg) => [p.name, g, kg]); else toSupplier(matchId, 'payment_sent', (p, g, kg) => [p.name, owner.name!, g, kg]); await wait(null); },
    async removePayment(matchId, paymentId) { const d = matchOf(matchId).deal!; d.payments = d.payments.filter((p) => p.id !== paymentId); await wait(null); },
    money: () => wait(moneyView(matches.filter((m) => m.status === 'booked').map((m) => dealView(m.quantityKg, m.deal!)))),
    sales: () => wait(matches.flatMap((m) => {
      const o = offers.find((x) => x.id === m.offerId)!;
      if (m.status !== 'booked' || o.supplierId !== self()?.id) return [];
      const d = dealView(m.quantityKg, m.deal!);
      return [{ id: `d${m.id}`, offerId: o.id, grade: o.grade, quantityKg: m.quantityKg, stage: d.stage === 'closed' ? 'delivered' as const : d.stage, paid: d.supplierPaid >= d.supplierTotal, dueOn: d.supplierDueOn }];
    })),
    async cancelMatch(matchId) { const m = matchOf(matchId); if (m.sentAt || m.quote || m.status === 'booked') toBuyer(matchId, 'order_ended', (p, g, kg) => [p.name, g, kg]); if (m.status === 'booked') toSupplier(matchId, 'lot_freed', (p, g, kg) => [p.name, g, kg]); m.status = 'cancelled'; recount(); await wait(null); },
  };
}

// ---------- WhatsApp messages, as the server would write them ----------

type Say = Parameters<typeof say>[3];
type About = (person: Person, grade: string, quantity: string, notGiven: string) => (string | number)[];
/** A number nobody uses any more. */
function forgetContact(number: string) { if (number !== owner.phone && !people.some((p) => p.phone === number)) contacts.delete(number); }
/** Undefined for a side that isn't named yet: then there is nobody to tell. */
const personOf = (personId: string | null) => people.find((p) => p.id === personId);
function noteSupply(o: StoredOffer, byBroker: boolean) { const p = personOf(o.supplierId); if (p) tell(byBroker ? p : null, byBroker ? 'supply_noted' : 'new_supply', (w) => [byBroker ? p.name : p.company, w.grade(o.grade), w.kg(o.quantityKg)]); }
function noteDemand(i: StoredInquiry, byBroker: boolean) { const p = personOf(i.buyerId); if (p) tell(byBroker ? p : null, byBroker ? 'demand_noted' : 'new_demand', (w) => [byBroker ? p.name : p.company, w.grade(i.grade), w.kg(i.quantityKg)]); }
const codeOf = (matchId: string) => samples.find((x) => x.offerId === matchOf(matchId).offerId)!.code!;

/** To the broker when person is null. */
function tell(person: Person | null, template: string, values: Say, matchId?: string, sampleId?: string) {
  const contact = contacts.get(person?.phone ?? owner.phone);
  if (contact?.whatsApp) say(person ? { name: person.company, role: person.role } : { name: 'You', role: 'broker' }, contact.language, template, values, { matchId, sampleId });
}
function about(matchId: string, to: Person | null | undefined, subject: Person | undefined, template: string, values: About) {
  if (!subject || to === undefined) return;
  const m = matchOf(matchId);
  const o = offers.find((x) => x.id === m.offerId)!;
  tell(to, template, (w) => values(subject, w.grade(o.grade), w.kg(m.quantityKg), w.notGiven).map((v) => (typeof v === 'number' ? w.kg(v) : v)), matchId);
}
const buyerOf = (matchId: string) => personOf(inquiries.find((i) => i.id === matchOf(matchId).inquiryId)!.buyerId);
const supplierOf = (matchId: string) => personOf(offers.find((o) => o.id === matchOf(matchId).offerId)!.supplierId);
const toBuyer = (matchId: string, template: string, values: About) => about(matchId, buyerOf(matchId), buyerOf(matchId), template, values);
const toSupplier = (matchId: string, template: string, values: About) => about(matchId, supplierOf(matchId), supplierOf(matchId), template, values);
const toBroker = (matchId: string, template: string, values: About) => about(matchId, null, buyerOf(matchId), template, values);
const quoteMessage = (m: StoredMatch) => toBuyer(m.id, 'price_quote', (p, grade, kg) => {
  const q = m.quote!;
  const until = new Date(Date.parse(q.validUntil) + 330 * 60_000).toISOString();
  return [p.name, grade, kg, rupees(q.pricePerKg) + (q.brokeragePerKg ? ` + ${rupees(q.brokeragePerKg)}` : ''), rupees(q.total), `${day(until)}, ${until.slice(11, 16)}`];
});

/** In the preview, a tap on a message button answers the way that person would from WhatsApp. */
export async function demoTap(messageId: string, button: number) { answerAs(messageId, button); await keep(); }
function answerAs(messageId: string, button: number) {
  const tapped = takeAnswer(messageId, button);
  if (!tapped) return;
  const { key, matchId, sampleId } = tapped;
  if (key === 'sent') {
    const x = samples.find((y) => y.id === sampleId)!;
    if (x.status !== 'requested') return;
    x.status = 'sent';
    const o = offers.find((y) => y.id === x.offerId)!;
    return tell(null, 'sample_coming', (w) => [o.supplierCompany!, w.grade(o.grade)]);
  }
  const m = matchOf(matchId!);
  if (key === 'approve' || key === 'reject') {
    if (m.status !== 'samplesent') return;
    m.status = key === 'approve' ? 'approved' : 'rejected';
    return toBroker(m.id, key === 'approve' ? 'sample_approved' : 'sample_rejected', (p, grade) => [p.company, codeOf(m.id), grade]);
  }
  const q = m.quote;
  if (!q || m.status === 'booked' || ended(m) || q.status === 'accepted' || q.status === 'declined') return;
  q.status = key === 'accept' ? 'accepted' : key === 'decline' ? 'declined' : 'callme';
  toBroker(m.id, key === 'accept' ? 'price_accepted' : key === 'decline' ? 'price_declined' : 'price_call', (p, grade, kg) => [p.company, key === 'callme' ? p.phone : rupees(q.pricePerKg), grade, kg]);
}

function buyerDeal(m: StoredMatch): BuyerMatch['deal'] {
  if (m.status !== 'booked') return null;
  const d = dealView(m.quantityKg, m.deal!);
  const seesPrice = m.quote?.status === 'accepted';
  return { stage: d.stage === 'closed' ? 'delivered' : d.stage, paid: d.buyerPaid >= d.buyerTotal, dueOn: d.buyerDueOn, transport: d.transport, total: seesPrice ? d.buyerTotal : null, paidAmount: seesPrice ? d.buyerPaid : null };
}

const matchOf = (matchId: string) => matches.find((m) => m.id === matchId)!;
function checkQuantity(offerId: string, inquiryId: string, kg: number) {
  const o = offers.find((x) => x.id === offerId)!;
  const i = inquiries.find((x) => x.id === inquiryId)!;
  if (kg > left(o)) throw new Error(`Only ${left(o).toLocaleString('en-IN')} kg of this lot is left.`);
  if (kg > left(i)) throw new Error(`The buyer needs only ${left(i).toLocaleString('en-IN')} kg more.`);
}

// What was sent before you opened the preview.
toBuyer('m3', 'payment_due', (p, grade, kg) => [p.name, grade, kg, day(indiaDate(2))]);
tell(personOf('1')!, 'sample_needed', (w) => [personOf('1')!.name, w.grade(offers[1].grade), w.kg(offers[1].quantityKg), owner.name!], undefined, 's2');
toBuyer('m1', 'sample_sent', (p, grade, kg) => [p.name, 'K7QM', grade, kg, 'By hand']);
quoteMessage(matchOf('m1'));
tell(null, 'approval_needed', () => ['Malabar Wellness', 'Kochi']);
watch();
