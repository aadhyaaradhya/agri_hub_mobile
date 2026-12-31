/**
 * Makes the same random moves, sensible and hostile, in the version that keeps its book on the phone and on the
 * real server, and compares everything after each one. SERVER is a server in Development with an empty store.
 */
import { demoApi, startBook } from '../src/api/demo';
import { httpApi } from '../src/api/http';
import { gstCheckDigit, indiaDate } from '../src/format';
import { disk } from './stubs/file-system';
import { kept } from './stubs/async-storage';
import type { Api, BrokerMatch, Grade } from '../src/api/types';

const url = process.env.SERVER ?? 'http://127.0.0.1:5080';
const rounds = Number(process.env.ROUNDS ?? 12), moves = Number(process.env.MOVES ?? 150), firstSeed = Number(process.env.SEED ?? 1);
let seed = 1;
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(list: T[]): T => list[Math.floor(random() * list.length)];
/** Even rounds are mostly sensible, so deals get to the end. Odd rounds are hostile. */
let sense = 0.8;
const often = <T,>(good: () => T, bad: T[]): T => (random() < sense ? good() : pick(bad));

let serial = Date.now() % 10_000;
const phone = () => `9${String(100_000_000 + (serial++ * 7919) % 899_999_999)}`;
const gst = () => { const n = serial++; const first = `24AB${String.fromCharCode(65 + (n % 26))}${String.fromCharCode(65 + (Math.floor(n / 26) % 26))}K${String(n % 10_000).padStart(4, '0')}${String.fromCharCode(65 + (Math.floor(n / 676) % 26))}1Z`; return first + gstCheckDigit(first); };
const login = async (number: string) => { const api = httpApi(url); await api.verify(number, (await api.requestOtp(number)).devCode!); return api; };

type Pair = [local: string, server: string];
const known: Record<'suppliers' | 'buyers' | 'lots' | 'wishes' | 'matches', Pair[]> = { suppliers: [], buyers: [], lots: [], wishes: [], matches: [] };
let booked = 0, closed = 0, moved = 0;
let done = 0, refused = 0, differences = 0;
const words = new Map<string, number>();

async function both(name: string, on: (api: Api, side: 0 | 1) => Promise<unknown>, local: Api, server: Api, shown: unknown) {
  const run = async (api: Api, side: 0 | 1) => { try { await on(api, side); return null; } catch (e) { return (e as Error).message; } };
  const a = await run(local, 0), b = await run(server, 1);
  if (!a !== !b) { differences++; console.log(`DIFFERENT ${name} ${JSON.stringify(shown)}\n   phone:  ${a ?? 'accepted'}\n   server: ${b ?? 'accepted'}`); return false; }
  if (a) refused++; else { done++; words.set(name, (words.get(name) ?? 0) + 1); }
  return !a;
}

async function learn(local: Api, server: Api) {
  const add = async (where: keyof typeof known, list: (api: Api) => Promise<{ id: string }[]>) => {
    const [l, s] = await Promise.all([list(local), list(server)]);
    const newL = l.map((x) => x.id).filter((x) => !known[where].some((k) => k[0] === x)), newS = s.map((x) => x.id).filter((x) => !known[where].some((k) => k[1] === x));
    if (newL.length !== newS.length || newL.length > 1) { differences++; console.log('DIFFERENT number of', where, newL.length, newS.length); return; }
    if (newL.length) known[where].push([newL[0], newS[0]]);
  };
  await add('suppliers', async (a) => (await a.people()).filter((p) => p.role !== 'buyer'));
  await add('buyers', async (a) => (await a.people()).filter((p) => p.role !== 'supplier'));
  await add('lots', (a) => a.offers()); await add('wishes', (a) => a.inquiries()); await add('matches', (a) => a.brokerMatches());
}

/** Everything a person would see, with ids turned into order numbers and times left out. */
async function picture(api: Api, side: 0 | 1) {
  const nr = (where: keyof typeof known, id: string) => known[where].findIndex((k) => k[side] === id);
  const n = (x: number) => Math.round(x * 100) / 100;
  const [people, offers, wishes, matches, money, market] = await Promise.all([api.people(), api.offers(), api.inquiries(), api.brokerMatches(), api.money(), api.market()]);
  return {
    people: people.map((p) => [p.role, p.status, p.name, p.company, p.city, p.gstin, p.phone, p.earlier ?? []]).sort(),
    offers: offers.map((o) => [nr('lots', o.id), o.grade, o.quantityKg, o.bookedKg, o.askingPricePerKg, o.negotiatedPricePerKg ?? null, o.note, o.open, o.certificate ?? null, o.supplierCompany, o.supplierCity, o.contactName ?? null]).sort((a, b) => Number(a[0]) - Number(b[0])),
    wishes: wishes.map((i) => [nr('wishes', i.id), i.grade, i.quantityKg, i.bookedKg, i.note, i.open, i.buyerCompany, i.buyerCity, i.buyerPricePerKg ?? null, i.contactName ?? null]).sort((a, b) => Number(a[0]) - Number(b[0])),
    matches: matches.map((m) => ({
      nr: nr('matches', m.id), lot: nr('lots', m.offerId), wish: nr('wishes', m.inquiryId), kg: m.quantityKg, status: m.status, who: [m.supplierCompany, m.buyerCompany, m.supplierContact, m.buyerContact, !m.supplierId, !m.buyerId], courier: m.courier, feedback: m.feedback, price: n(m.pricePerKg), mine: [m.buyPricePerKg ?? null, m.sellPricePerKg ?? null], sent: m.sampleSent, sample: m.sample?.status ?? null,
      quote: m.quote && [m.quote.quantityKg, m.quote.pricePerKg, m.quote.brokeragePerKg, n(m.quote.total), m.quote.status],
      deal: m.deal && { ...m.deal, id: undefined, buyerTotal: n(m.deal.buyerTotal), supplierTotal: n(m.deal.supplierTotal), earning: n(m.deal.earning), buyerPaid: n(m.deal.buyerPaid), supplierPaid: n(m.deal.supplierPaid),
        payments: m.deal.payments.map((p) => [p.side, p.amount, p.paidOn, p.reference]).sort() },
    })).sort((a, b) => a.nr - b.nr),
    heading: (await api.me()).letterhead ?? null,
    money: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, n(v)]).sort()),
    market,
  };
}
const flat = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

const owner = await login('9999900001');
for (let round = 0; round < rounds; round++) {
  seed = firstSeed + round * 7919;
  sense = round % 2 ? 0.75 : 0.98;
  for (const list of Object.values(known)) list.length = 0;
  disk.clear(); kept.clear();
  const me = phone(), company = `Broker ${round}`;
  const server = await login(me);
  await server.register({ role: 'broker', name: 'Tester', company, gstin: gst(), city: 'Unjha', brokerCode: '', whatsApp: false, language: 'en', dailyRate: false });
  await owner.decide((await owner.people()).find((p) => p.phone === me)!.id, true);
  const local = demoApi();
  await startBook({ name: 'Tester', company, phone: me });

  const grade = (): Grade => often(() => { const product = pick(['husk', 'husk', 'powder', 'seed', 'khakha', 'chit'] as const); return { product, purity: product === 'husk' || product === 'powder' ? pick([98, 95, 85, 99.5]) : pick([null, 90]), mesh: product === 'powder' ? pick([null, 40, 60]) : null }; },
    [{ product: 'husk', purity: null, mesh: null }, { product: 'husk', purity: 101, mesh: null }, { product: 'husk', purity: 0, mesh: null }, { product: 'husk', purity: 98.55, mesh: null }, { product: 'seed', purity: null, mesh: 40 }, { product: 'powder', purity: 95, mesh: 5 }, { product: 'gold' as never, purity: 98, mesh: null }]);
  const kg = () => often(() => pick([1, 250, 1_000, 5_000, 10_000, 12_345, 30_000]), [0, -5, 10_000_001]);
  const price = () => often(() => pick([505, 498.35, 511.25, 0.01, 100_000, 142.5, 333.33]), [0, -1, 100_000.01, 5.555]);
  const lead = () => often(() => pick(['Ramesh', ' Patel & Sons ', 'રમેશ']), [null, '', '   ', 'x'.repeat(101), 'x'.repeat(100)]);
  const text = (most: number) => often(() => pick(['', 'ok', 'સરસ ગુણવત્તા 👍', '<b>x</b>', "O'Brien; drop table"]), ['x'.repeat(most + 1), 'x'.repeat(most)]);
  const id = (where: keyof typeof known): Pair => (known[where].length && random() < 0.95 ? pick(known[where]) : ['nope', '00000000-0000-0000-0000-000000000000']);

  for (let move = 0; move < moves; move++) {
    const kind = pick(['person', 'role', 'edit', 'edit', 'remove', 'editLot', 'editLot', 'coa', 'coa', 'coa', 'uncoa', 'heading', 'editWish', 'editWish', 'lot', 'lot', 'wish', 'wish', 'nameLot', 'nameLot', 'nameWish', 'nameWish', 'match', 'match', 'match', 'prices', 'prices', 'buyers', 'ask', 'got', 'send', 'skip', 'skip', 'verdict', 'quote', 'book', 'book', 'book', 'dispatch', 'dispatch', 'deliver', 'deliver', 'pay', 'pay', 'pay', 'pay', 'unpay', 'cancel', 'price', 'closeLot', 'closeWish', 'brokerage']);
    let ok = false; let m = id('matches');
    // Usually a match on which this move makes sense.
    const fits: Record<string, (x: BrokerMatch) => boolean> = {
      skip: (x) => x.status === 'matched', send: (x) => x.status === 'matched' && x.sample?.status === 'received', got: (x) => x.sample?.status === 'requested', verdict: (x) => x.status === 'samplesent', book: (x) => x.status === 'approved' && !!x.supplierId && !!x.buyerId, quote: (x) => x.status === 'matched' || x.status === 'approved',
      dispatch: (x) => !!x.deal && !x.deal.dispatchedOn, deliver: (x) => !!x.deal?.dispatchedOn && !x.deal.deliveredOn, pay: (x) => !!x.deal && x.deal.stage !== 'closed', unpay: (x) => !!x.deal?.payments.length, cancel: (x) => x.status !== 'cancelled',
    };
    if (fits[kind] && random() < sense) { const good = (await local.brokerMatches()).filter(fits[kind]); if (good.length) m = known.matches.find((k) => k[0] === pick(good).id) ?? m; }
    if (kind === 'person' || move < 4) {
      const used = (await local.people())[0];
      const b = { role: move < 4 ? (move % 2 ? 'buyer' as const : 'supplier' as const) : pick(['supplier', 'buyer', 'both', 'both', 'broker' as never, 'superadmin' as never] as const), name: move < 4 ? 'Raj' : often(() => ' Raj ', ['', '   ', 'x'.repeat(101)]), company: move < 4 ? `Co ${move}` : often(() => `Co ${move}`, ['', '  ']), city: move < 4 ? 'Unjha' : often(() => 'Unjha', ['']),
        phone: move < 4 ? phone() : often(() => (random() < 0.3 ? used!.phone : phone()), ['1234567890', '98765', '', me, used?.phone ?? '']), gstin: move < 4 ? gst() : often(gst, ['', '24ABCDE1234F1Z5', used?.gstin ?? '']), whatsApp: false, language: 'en' as const, dailyRate: false };
      ok = await both('person', (a) => a.addPerson(b), local, server, b);
    } else if (kind === 'edit') { const s = id(pick(['suppliers', 'buyers'] as const)), all = await local.people(), now = all.find((p) => p.id === s[0]);
      const b = { name: often(() => 'New Contact', ['', 'x'.repeat(101)]), company: often(() => (random() < 0.5 ? now?.company ?? 'X' : ` Renamed ${move} `), ['  ']), city: 'Sidhpur', phone: often(() => (random() < 0.5 ? now?.phone ?? phone() : phone()), ['12345', all[0]?.phone ?? '']), gstin: often(() => (random() < 0.6 ? now?.gstin ?? gst() : gst()), ['', all[0]?.gstin ?? '']), whatsApp: random() < 0.5, language: 'gu' as const, dailyRate: false };
      ok = await both(kind, (a, i) => a.updatePerson(s[i], b), local, server, b);
    } else if (kind === 'remove') { const s = id(pick(['suppliers', 'buyers'] as const)); if (random() < 0.4) ok = await both(kind, (a, i) => a.removePerson(s[i]), local, server, s);
    } else if (kind === 'editLot') { const l = id('lots'), now = (await local.offers()).find((x) => x.id === l[0]), b = { grade: random() < 0.6 && now ? now.grade : grade(), quantityKg: random() < 0.3 && now ? Math.max(1, now.bookedKg - pick([0, 1])) : kg(), askingPricePerKg: price(), note: text(500), contactName: lead() }; ok = await both(kind, (a, i) => a.updateOffer(l[i], b), local, server, b);
    } else if (kind === 'coa') { const l = id('lots');
      const n = (good: string[]) => often(() => pick(good), ['', '-1', '1e3', '<', '1,5', '101', '<101', '1.2345', ' 5', '9999999999', 'pass']), w = () => often(() => pick(['pass', 'fail']), ['yes', '']);
      const all: Record<string, () => string> = { purity: () => n(['99.4', '98', '100']), moisture: () => n(['6.85', '<10', '12']), plateCount: () => n(['<4827', '60000', '0']), lead: () => n(['<3', '0.05', '<5']), swell: () => n(['72', '40.5']), salmonella: w, appearance: w, ...(random() < sense ? {} : { gold: w }) };
      const results = Object.fromEntries(Object.entries(all).filter(() => random() < 0.5).map(([k, f]) => [k, f()]));
      const b = { batchNo: often(() => ' GK/26-139 ', ['', '  ', 'x'.repeat(41), 'બેચ']), manufacturer: often(() => "O'Brien (P) Ltd", ['', 'x'.repeat(101), 'કેસર']), testedBy: often(() => pick([null, 'Lab \\ One', ' ']), ['x'.repeat(101), 'é']), reportNo: often(() => pick([null, 'R-1', '']), ['x'.repeat(41)]),
        testedOn: often(() => indiaDate(pick([0, 1, 400])), [indiaDate(-1), '', '2026-02-31', '2026-13-01', '31/12/2026', '2026-1-1']), mfgMonth: often(() => pick([null, '2026-01']), ['2026-13', '', '2026']), expMonth: often(() => pick([null, '2029-01', '2026-01']), ['2025-12', '2026-00']), batchKg: kg(), method: often(() => 'USP', ['', 'x'.repeat(21), '≥']), results };
      ok = await both(kind, (a, i) => a.setCertificate(l[i], b), local, server, b);
    } else if (kind === 'uncoa') { const l = id('lots'); if (random() < 0.4) ok = await both(kind, (a, i) => a.setCertificate(l[i], null), local, server, l);
    } else if (kind === 'heading') { const b = { company: often(() => ' Harvest & Co. ', ['', ' ', 'x'.repeat(101), 'હાર્વેસ્ટ']), address: often(() => pick(['', 'Unjha']), ['x'.repeat(201)]), phone: often(() => '+91 98', ['x'.repeat(41)]), email: often(() => '', ['x'.repeat(101), '“a”']), gstin: often(() => '', ['x'.repeat(16)]) }; ok = await both(kind, (a) => a.setLetterhead(b), local, server, b);
    } else if (kind === 'editWish') { const l = id('wishes'), now = (await local.inquiries()).find((x) => x.id === l[0]), b = { grade: random() < 0.6 && now ? now.grade : grade(), quantityKg: random() < 0.3 && now ? Math.max(1, now.bookedKg - pick([0, 1])) : kg(), note: text(500), buyerPricePerKg: random() < 0.3 ? null : price(), contactName: lead() }; ok = await both(kind, (a, i) => a.updateInquiry(l[i], b), local, server, b);
    } else if (kind === 'role') { const s = id(pick(['suppliers', 'buyers'] as const)), r = pick(['supplier', 'buyer', 'both', 'both', 'broker' as never]);
      ok = await both(kind, (a, i) => a.setPersonRole(s[i], r), local, server, r);
    } else if (kind === 'lot') { const s = random() < 0.2 ? [undefined, undefined] : id('suppliers'), b = { grade: grade(), quantityKg: kg(), askingPricePerKg: price(), note: text(500), contactName: lead() }; ok = await both(kind, (a, i) => a.addOffer({ ...b, supplierId: s[i] }), local, server, b);
    } else if (kind === 'wish') { const s = random() < 0.2 ? [undefined, undefined] : id('buyers'), b = { grade: grade(), quantityKg: kg(), note: text(500), buyerPricePerKg: random() < 0.3 ? null : price(), contactName: lead() }; ok = await both(kind, (a, i) => a.addInquiry({ ...b, buyerId: s[i] }), local, server, b);
    } else if (kind === 'nameLot') { let l = id('lots'); const s = id(random() < 0.95 ? 'suppliers' : 'buyers');
      if (random() < 0.8) { const good = (await local.offers()).filter((x) => x.open && x.supplierId === null); if (good.length) l = known.lots.find((k) => k[0] === pick(good).id) ?? l; } ok = await both(kind, (a, i) => a.setSupplier(l[i], s[i]), local, server, [l, s]);
    } else if (kind === 'nameWish') { let l = id('wishes'); const s = id(random() < 0.95 ? 'buyers' : 'suppliers');
      if (random() < 0.8) { const good = (await local.inquiries()).filter((x) => x.open && x.buyerId === null); if (good.length) l = known.wishes.find((k) => k[0] === pick(good).id) ?? l; } ok = await both(kind, (a, i) => a.setBuyer(l[i], s[i]), local, server, [l, s]);
    } else if (kind === 'match') { let l = id('lots'); const w = id('wishes'), lower = random() < 0.6; let q = kg();
      if (random() < sense) { const c = (await local.candidates(w[0]).catch(() => [])).filter((x) => x.fits); if (c.length) { const best = pick(c); l = known.lots.find((k) => k[0] === best.offer.id) ?? l; const want = (await local.inquiries()).find((x) => x.id === w[0])!; q = Math.max(1, Math.min(best.leftKg, want.quantityKg - want.bookedKg, pick([1_000, 7_000, 12_345]))); } } ok = await both(kind, (a, i) => a.addMatch({ offerId: l[i], inquiryId: w[i], quantityKg: q, acceptLowerGrade: lower }), local, server, { q, lower });
    } else if (kind === 'prices') { const now = (await local.brokerMatches()).find((x) => x.id === m[0]); const b = { quantityKg: random() < 0.7 && now ? now.quantityKg : kg(), buyPricePerKg: random() < 0.2 ? null : price(), sellPricePerKg: random() < 0.2 ? null : price() }; ok = await both(kind, (a, i) => a.setPrices(m[i], b), local, server, b);
    } else if (kind === 'buyers') { const l = id('lots'); const [x, y] = await Promise.all([local.buyersFor(l[0]).catch(() => null), server.buyersFor(l[1]).catch(() => null)]); const say = (all: typeof x) => JSON.stringify(all?.map((w) => [known.wishes.findIndex((k) => k.includes(w.inquiry.id)), w.leftKg, w.fits, w.reason])); if (say(x) !== say(y)) { console.log('DIFFERENT buyers', say(x), say(y)); process.exitCode = 1; }
    } else if (kind === 'ask') { const l = id('lots'); ok = await both(kind, (a, i) => a.askForSample(l[i]), local, server, l);
    } else if (kind === 'got') { const at = m; ok = await both(kind, async (a, i) => { const s = (await a.brokerMatches()).find((x) => x.id === at[i])?.sample; if (!s) throw new Error('none'); await a.markSampleReceived(s.id); }, local, server, at);
    } else if (kind === 'send') { const c = text(200); ok = await both(kind, (a, i) => a.sendSample(m[i], c), local, server, c.length);
    } else if (kind === 'skip') ok = await both(kind, (a, i) => a.skipSample(m[i]), local, server, m);
    else if (kind === 'verdict') { const y = random() < 0.7, f = text(500); ok = await both(kind, (a, i) => a.answerSample(m[i], y, f), local, server, y);
    } else if (kind === 'quote') { const q = { pricePerKg: price(), brokeragePerKg: often(() => pick([0, 1, 1.5]), [-1, 1001]), validHours: often(() => 24, [0, 721]) }; ok = await both(kind, (a, i) => a.sendQuote(m[i], q), local, server, q);
    } else if (kind === 'book') {
      const now = (await local.brokerMatches()).find((x) => x.id === m[0]); const broker = random() < 0.4, buy = price();
      const t = () => often(() => pick([{ kind: 'advance' as const, days: 0 }, { kind: 'delivery' as const, days: 0 }, { kind: 'days' as const, days: 15 }]), [{ kind: 'days', days: 0 }, { kind: 'days', days: 181 }]);
      const b = { quantityKg: random() < 0.7 && now ? now.quantityKg : kg(), mode: broker ? 'broker' as const : 'trader' as const, buyPricePerKg: buy, sellPricePerKg: broker && random() < 0.9 ? buy : price(), buyerBrokeragePerKg: broker ? pick([1, 1.25, 0]) : often(() => 0, [1]), supplierBrokeragePerKg: broker ? pick([1, 0.35]) : 0, gstPercent: often(() => pick([5, 0, 12.5]), [-1, 41]), brokerageGstPercent: broker ? pick([18, 0]) : 0, buyerTerms: t(), supplierTerms: t() };
      ok = await both(kind, (a, i) => a.book(m[i], b), local, server, b);
    } else if (kind === 'dispatch') { const d = { transport: text(200), withoutAdvance: random() < 0.5 }; ok = await both(kind, (a, i) => a.dispatch(m[i], d), local, server, d);
    } else if (kind === 'deliver') ok = await both(kind, (a, i) => a.markDelivered(m[i]), local, server, m);
    else if (kind === 'pay') {
      const d = (await server.brokerMatches()).find((x) => x.id === m[1])?.deal, side = pick(['buyer', 'supplier'] as const);
      const left = d ? Math.round((side === 'buyer' ? d.buyerTotal - d.buyerPaid : d.supplierTotal - d.supplierPaid) * 100) / 100 : 100;
      const b = { side, amount: often(() => pick([left, left, left, Math.max(0.01, Math.floor(left * 33) / 100), 0.1, 0.7]), [0, -5, left + 0.01, 1.005]), paidOn: often(() => indiaDate(pick([0, 1, 40])), [indiaDate(-1)]), reference: text(100), aheadOfBuyer: random() < 0.7 };
      ok = await both(kind, (a, i) => a.addPayment(m[i], b), local, server, b);
    } else if (kind === 'unpay') { const at = Math.floor(random() * 3); ok = await both(kind, async (a, i) => { const all = [...((await a.brokerMatches()).find((x) => x.id === m[i])?.deal?.payments ?? [])].sort((x, y) => flat([x.side, x.amount, x.paidOn, x.reference]) < flat([y.side, y.amount, y.paidOn, y.reference]) ? -1 : 1); if (!all[at]) throw new Error('none'); await a.removePayment(m[i], all[at].id); }, local, server, at);
    } else if (kind === 'cancel') { if (random() < 0.25) ok = await both(kind, (a, i) => a.cancelMatch(m[i]), local, server, m);
    } else if (kind === 'price') { const l = id('lots'), p = random() < 0.2 ? null : price(); ok = await both(kind, (a, i) => a.setNegotiatedPrice(l[i], p), local, server, p);
    } else if (kind === 'closeLot') { if (random() < 0.12) { const l = id('lots'); ok = await both(kind, (a, i) => a.closeOffer(l[i]), local, server, l); }
    } else if (kind === 'closeWish') { if (random() < 0.12) { const l = id('wishes'); ok = await both(kind, (a, i) => a.closeInquiry(l[i]), local, server, l); }
    } else if (kind === 'brokerage') { const p = often(() => pick([1, 1.5, 0]), [-1, 1001, 1.555]); ok = await both(kind, (a) => a.setMyBrokerage(p), local, server, p); }
    if (ok) await learn(local, server);
    const [a, b] = [await picture(local, 0), await picture(server, 1)];
    for (const part of Object.keys(a) as (keyof typeof a)[]) if (flat(a[part]) !== flat(b[part])) {
      differences++; const x = flat(a[part]), y = flat(b[part]); let at = 0; while (x[at] === y[at]) at++;
      console.log(`DIFFERENT ${part} after ${kind}, round ${round}, move ${move}\n   phone:  …${x.slice(Math.max(0, at - 90), at + 90)}\n   server: …${y.slice(Math.max(0, at - 90), at + 90)}`);
    }
    if (differences >= 6) { console.log('Stopping after six differences.'); process.exit(1); }
  }
  for (const where of ['lots', 'wishes', 'matches'] as const) for (const pair of known[where]) {
    // Prices that changed in one step have no order among themselves.
    const [x, y] = (await Promise.all([local.priceHistory(pair[0]), server.priceHistory(pair[1])])).map((all) => all.map((c) => flat([c.field, c.from, c.to])).sort().join());
    if (x) moved++;
    if (x !== y) { differences++; console.log(`DIFFERENT price history of ${where} in round ${round}\n   phone:  ${x}\n   server: ${y}`); }
  }
  for (const x of await local.brokerMatches()) if (x.deal) { booked++; if (x.deal.stage === 'closed') closed++; }
}
console.log(`Deals: ${booked} booked, ${closed} finished and fully paid. ${moved} price histories compared`);
console.log(`${rounds * moves} moves: ${done} accepted by both, ${refused} refused by both, ${differences} differences`);
console.log('Accepted:', Object.fromEntries(words));
process.exit(differences ? 1 : 0);
