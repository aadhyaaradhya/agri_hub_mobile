/** The phone dies, fills up, or hands over a damaged file: the book must survive or say so, and never be silently lost. */
import { backupText, demoApi, openOwnBook, openSample, ownBook, readBackup, resetDemo, restoreBackup, startBook } from '../src/api/demo';
import { loadLocal, saveLocal } from '../src/api/device';
import { kept } from './stubs/async-storage';
import { disk, trouble } from './stubs/file-system';
import { gstCheckDigit, indiaDate } from '../src/format';
import { dealView, left } from '../src/deal';
import { certificatePdf, judge, plain, tests, type Print } from '../src/coa';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean) => { if (ok) passed++; else { failed++; console.log('  FAIL', name); } };
const throws = async (work: () => unknown) => { try { await work(); return null; } catch (e) { return (e as Error).message; } };
const calm = () => { trouble.failAt = 0; trouble.step = 0; };
const gst = (n: number) => { const f = `24ABCDE${String(n).padStart(4, '0')}F1Z`; return f + gstCheckDigit(f); };
const person = (n: number, role: 'supplier' | 'buyer') => ({ role, name: `N${n}`, company: `C${n}`, city: 'Unjha', gstin: gst(n), phone: `98${String(n).padStart(8, '0')}`, whatsApp: false, language: 'en' as const, dailyRate: false });

// ---------- Dying at every single step of a save ----------
for (let dieAt = 1; dieAt <= 12; dieAt++) {
  disk.clear(); calm();
  await saveLocal('own', { n: `old ${dieAt}` }); await saveLocal('own', { n: `newer ${dieAt}` });
  trouble.step = 0; trouble.failAt = dieAt;
  const message = await throws(() => saveLocal('own', { n: `newest ${dieAt}` }));
  calm();
  const read = (await loadLocal<{ n: string }>('own'))?.n;
  check(`dying at step ${dieAt} keeps the last or the new book (${read})`, read === `newer ${dieAt}` || read === `newest ${dieAt}`);
  check(`dying at step ${dieAt} is reported`, !!message || read === `newest ${dieAt}`);
  await saveLocal('own', { n: `after ${dieAt}` });
  check(`saving works again after dying at step ${dieAt}`, (await loadLocal<{ n: string }>('own'))?.n === `after ${dieAt}`);
}

// ---------- A damaged file ----------
disk.clear(); kept.clear(); calm();
disk.set('doc/harvest-book-now.json', '{"people":[{"id"'); disk.set('doc/harvest-book-before.json', '{"ok":1}');
check('a cut file falls back to the copy before it', (await loadLocal<{ ok: number }>('own'))?.ok === 1);
disk.set('doc/harvest-book-before.json', '');
check('two damaged files are reported, not treated as empty', !!(await throws(() => loadLocal('own'))));
const damaged = disk.get('doc/harvest-book-now.json');
check('a new book is not started over a damaged one', !!(await throws(() => startBook({ name: 'A', company: 'B', phone: '9811111111' }))) && disk.get('doc/harvest-book-now.json') === damaged);

// ---------- Starting ----------
disk.clear();
const api = demoApi();
await api.restore();
check('a wrong owner number is refused', !!(await throws(() => startBook({ name: 'A', company: 'B', phone: '1234567890' }))));
check('a blank owner name is refused', !!(await throws(() => startBook({ name: '  ', company: 'B', phone: '9811111111' }))));
await startBook({ name: 'Partner', company: 'P & Co', phone: '9811111111' });
check('a second book is refused', !!(await throws(() => startBook({ name: 'X', company: 'Y', phone: '9811111112' }))));
check('the book starts empty', (await api.people()).length + (await api.offers()).length + (await api.inquiries()).length + (await api.messages()).messages.length + (await api.rates()).length === 0);

// ---------- Twice at the same moment ----------
const same = person(1, 'supplier');
const twice = await Promise.allSettled([api.addPerson(same), api.addPerson(same), api.addPerson(same)]);
check('three taps on Add supplier make one supplier', twice.filter((t) => t.status === 'fulfilled').length === 1 && (await api.people()).length === 1);
await api.addPerson(person(2, 'buyer'));
const [s, b] = [(await api.people()).find((p) => p.role === 'supplier')!, (await api.people()).find((p) => p.role === 'buyer')!];
const husk = { product: 'husk' as const, purity: 98, mesh: null };
await api.addOffer({ supplierId: s.id, grade: husk, quantityKg: 1000, askingPricePerKg: 100, note: '' });
await api.addInquiry({ buyerId: b.id, grade: husk, quantityKg: 1000, note: '' });
const pair = { offerId: (await api.offers())[0].id, inquiryId: (await api.inquiries())[0].id, quantityKg: 1000, acceptLowerGrade: false };
check('two taps on Match make one match', (await Promise.allSettled([api.addMatch(pair), api.addMatch(pair)])).filter((t) => t.status === 'fulfilled').length === 1);
const m = (await api.brokerMatches())[0].id;
await api.skipSample(m);
const terms = { kind: 'delivery' as const, days: 0 };
const deal = { quantityKg: 1000, mode: 'trader' as const, buyPricePerKg: 100, sellPricePerKg: 110, buyerBrokeragePerKg: 0, supplierBrokeragePerKg: 0, gstPercent: 0, brokerageGstPercent: 0, buyerTerms: terms, supplierTerms: terms };
check('two taps on Book make one deal', (await Promise.allSettled([api.book(m, deal), api.book(m, deal)])).filter((t) => t.status === 'fulfilled').length === 1);
const pay = { side: 'buyer' as const, amount: 110_000, paidOn: indiaDate(), reference: '', aheadOfBuyer: false };
check('two taps on Save payment record it once', (await Promise.allSettled([api.addPayment(m, pay), api.addPayment(m, pay)])).filter((t) => t.status === 'fulfilled').length === 1 && (await api.brokerMatches())[0].deal!.buyerPaid === 110_000);

// ---------- Paise ----------
const small = { ...deal, quantityKg: 1, buyPricePerKg: 0.8, sellPricePerKg: 0.8, bookedOn: '2026-01-01', dispatchedOn: '2026-01-01', deliveredOn: '2026-01-01', transport: null, payments: [0.1, 0.7].flatMap((amount, i) => [{ id: `b${i}`, side: 'buyer' as const, amount, paidOn: '2026-01-01', reference: null }, { id: `s${i}`, side: 'supplier' as const, amount, paidOn: '2026-01-01', reference: null }]) };
check('10 paise and 70 paise settle 80 paise', dealView(1, small).stage === 'closed' && left(1, small, 'buyer') === 0);

// ---------- The lab certificate ----------
const coa = { batchNo: 'B1', manufacturer: 'C1', testedBy: null, reportNo: null, testedOn: indiaDate(), mfgMonth: '2026-01', expMonth: '2028-12', batchKg: 1000, method: 'USP', results: { purity: '98.4', lead: '<3' } };
const lotId = (await api.offers())[0].id;
const older = backupText();
check('a book from before certificates still opens', (() => { const x = JSON.parse(older); for (const o of x.book.offers) delete o.certificate; delete x.book.owner.letterhead; return readBackup(JSON.stringify(x)).lots === 1; })());
await api.setCertificate(lotId, coa);
await api.setLetterhead({ company: 'P & Co', address: '', phone: '', email: '', gstin: '' });
check('the certificate and heading are kept', JSON.stringify((await api.offers())[0].certificate) === JSON.stringify(coa) && (await api.me()).letterhead?.company === 'P & Co');
check('a lot with a certificate stays husk', !!(await throws(() => api.updateOffer(lotId, { grade: { product: 'seed', purity: 98, mesh: null }, quantityKg: 1000, askingPricePerKg: 100, note: '' }))));
const other: Omit<Print, 'certificate'> = { grade: husk, head: { company: 'P (and) Co \\ X', address: '', phone: '', email: '', gstin: '' }, showMaker: false, sample: false, issuedOn: indiaDate() };
const pdf = (c: object, more = {}) => certificatePdf({ ...other, certificate: { ...coa, manufacturer: 'SecretMaker', ...c }, ...more });
check('every byte of the PDF is a plain letter, so its table of positions is right', /^[\x0a\x20-\x7e]*$/.test(pdf({})) && [...pdf({}).matchAll(/^(\d{10}) 00000 n $/gm)].every((x, i) => pdf({}).startsWith(`${i + 1} 0 obj`, Number(x[1]))));
check('the maker stays off the page unless chosen', !pdf({}).includes('SecretMaker') && pdf({}, { showMaker: true }).includes('SecretMaker'));
check('an empty test is never shown as passed', pdf({}).includes('(Not tested)') && !pdf({}).includes('All results are within') && !pdf({}).includes('outside limit'));
check('a failed test is named', pdf({ results: { purity: '97.9', ecoli: 'fail', lead: '<5' } }).includes('Not within the limits shown: Purity, E. coli, Lead'));
check('an invented certificate says so', pdf({}, { sample: true }).includes('SAMPLE ONLY') && !pdf({}).includes('SAMPLE ONLY'));
const by = (key: string, value: string) => judge(tests.find((t) => t.key === key)!, value, husk);
check('exactly on the limit is within it', by('purity', '98') === 'in' && by('purity', '97.99') === 'out' && by('moisture', '10') === 'in' && by('moisture', '10.01') === 'out' && by('lead', '<3') === 'in' && by('lead', '<3.1') === 'unclear' && by('swell', '39.9') === 'out');
check('curly quotes, dashes and accents become plain', plain('  Café “A” – B’s ') === 'Cafe "A" - B\'s');

// ---------- Nothing that was replaced is forgotten ----------
type Kept = { kind: string; id: string; field: string; from: unknown; to: unknown };
const past = () => (JSON.parse(backupText()) as { book: { history: Kept[] } }).book.history;
const move = (kind: string, field: string) => past().filter((c) => c.kind === kind && c.field === field).map((c) => [c.from, c.to]);
const wishId = (await api.inquiries())[0].id;
for (const p of [145, 142, 142]) await api.updateOffer(lotId, { grade: husk, quantityKg: 1000, askingPricePerKg: p, note: '' });
for (const p of [138, 140.5, null]) await api.updateInquiry(wishId, { grade: husk, quantityKg: 1000, note: '', buyerPricePerKg: p });
check('every asking price is kept, and saving the same one adds nothing', JSON.stringify(move('supply', 'askingPricePerKg')) === '[[100,145],[145,142]]');
check("every buyer's price is kept", JSON.stringify((await api.priceHistory(wishId)).map((c) => [c.from, c.to])) === '[[null,138],[138,140.5],[140.5,null]]');
check("a wrong buyer's price is refused and not written down", !!(await throws(() => api.updateInquiry(wishId, { grade: husk, quantityKg: 1000, note: '', buyerPricePerKg: -1 }))) && move('demand', 'buyerPricePerKg').length === 3);
await api.dispatch(m, { transport: 'GJ 02', withoutAdvance: false }); await api.markDelivered(m);
await api.removePayment(m, (await api.brokerMatches())[0].deal!.payments[0].id); await api.addPayment(m, pay);
check('each step of a deal is kept', JSON.stringify(move('match', 'status')) === '[["matched","approved"],["approved","booked"]]' && move('match', 'deal.sellPricePerKg')[0][1] === 110 && move('match', 'deal.transport').length === 1 && move('match', 'deal.deliveredOn').length === 1);
check('a payment that was removed is still on record', JSON.stringify(move('match', 'deal.payments').map(([a, b]) => [(a as unknown[] ?? []).length, (b as unknown[]).length])) === '[[0,0],[0,1],[1,0],[0,1]]');
check('what the app works out by itself is not', !past().some((c) => /bookedKg|Company|City/.test(c.field)));
check('a book from before the history still opens, and starts one', (() => { const x = JSON.parse(backupText()); delete x.book.history; for (const i of x.book.inquiries) delete i.buyerPricePerKg; return readBackup(JSON.stringify(x)).demands === 1; })());

// ---------- Supply and demand without a party ----------
{
  const bare = { grade: husk, quantityKg: 2000, note: '' };
  for (const contactName of [undefined, null, '', '  ', 'x'.repeat(101)]) check(`without a company, a lead contact of ${JSON.stringify(contactName)?.slice(0, 9)} is refused`, !!(await throws(() => api.addOffer({ ...bare, askingPricePerKg: 90, contactName }))) && !!(await throws(() => api.addInquiry({ ...bare, contactName }))));
  await api.addOffer({ ...bare, askingPricePerKg: 90, contactName: ' Ramesh ' }); await api.addInquiry({ ...bare, contactName: 'Suresh' });
  const lot = (await api.offers()).find((o) => o.supplierId === null)!, want = (await api.inquiries()).find((i) => i.buyerId === null)!;
  check('both are kept without a party', !!lot && !!want && lot.supplierCompany === null && want.buyerCompany === null && lot.contactName === 'Ramesh' && want.contactName === 'Suresh');
  check('the lead contact can be corrected but not emptied', !!(await throws(() => api.updateOffer(lot.id, { ...bare, askingPricePerKg: 90, contactName: '' }))) && (await throws(() => api.updateOffer(lot.id, { ...bare, askingPricePerKg: 90, contactName: 'Ramesh Patel' }))) === null && move('supply', 'contactName').some(([a, b]) => a === 'Ramesh' && b === 'Ramesh Patel'));
  check('two unnamed sides are not taken for one company', (await api.candidates(want.id)).some((c) => c.offer.id === lot.id));
  await api.addMatch({ offerId: lot.id, inquiryId: want.id, quantityKg: 2000, acceptLowerGrade: false, buyPricePerKg: 90, sellPricePerKg: 95 });
  const open = (await api.brokerMatches()).find((x) => x.offerId === lot.id)!, now = { ...deal, quantityKg: 2000 };
  const text = backupText();
  check('a backup with unnamed entries opens', readBackup(text).lots === 2);
  const change = (f: (b: any) => void) => { const x = JSON.parse(text); f(x.book); return JSON.stringify(x); };
  check('a lot whose supplier is gone is still refused', !!(await throws(() => readBackup(change((x) => { x.offers.find((o: any) => o.id === lot.id).supplierId = '9999'; })))));
  check('a lot with neither a company nor a contact is refused', !!(await throws(() => readBackup(change((x) => { x.offers.find((o: any) => o.id === lot.id).contactName = null; })))));
  check('and so is a name without a party', !!(await throws(() => readBackup(change((x) => { x.offers.find((o: any) => o.id === lot.id).supplierCompany = 'X'; })))));
  check('and a booked deal without one', !!(await throws(() => readBackup(change((x) => { Object.assign(x.offers.find((o: any) => o.id !== lot.id), { supplierId: null, supplierCompany: null, supplierCity: null, contactName: 'X' }); })))));
  check('locking needs the supplier', /Add the supplier/.test((await throws(() => api.book(open.id, now))) ?? ''));
  check('a buyer who only buys can\'t be the supplier', !!(await throws(() => api.setSupplier(lot.id, b.id))));
  await api.setSupplier(lot.id, s.id);
  check('and the buyer', /Add the buyer/.test((await throws(() => api.book(open.id, now))) ?? ''));
  check('two taps name the buyer once', (await Promise.allSettled([api.setBuyer(want.id, b.id), api.setBuyer(want.id, b.id)])).filter((t) => t.status === 'fulfilled').length === 1);
  check('once named it stays', !!(await throws(() => api.setSupplier(lot.id, s.id))));
  await api.book(open.id, now);
  check('then it locks, with both names', (await api.brokerMatches()).some((x) => x.id === open.id && x.status === 'booked' && x.supplierCompany === 'C1' && x.buyerCompany === 'C2' && x.supplierContact === 'Ramesh Patel' && x.buyerContact === 'Suresh'));
  check('naming is in the history', move('supply', 'supplierId').length === 1 && move('demand', 'buyerId').length === 1);
}

// ---------- Going back and forth ----------
const before = JSON.stringify((JSON.parse(backupText()) as { book: unknown }).book);
await openSample();
check('the sample is a different book', (await api.verify('9999900001', (await api.requestOtp('9999900001')).devCode!)).name === 'Nehal' && (await api.people()).length > 2);
check('the heading does not follow into another book', !(await api.me()).letterhead);
await api.setLetterhead({ company: 'Sample heading', address: '', phone: '', email: '', gstin: '' }); await api.setMyBrokerage(7);
await resetDemo();
await openOwnBook();
check('the own book is exactly as it was after using and resetting the sample', JSON.stringify((JSON.parse(backupText()) as { book: unknown }).book) === before);
check('its owner is named on the first screen', (await ownBook())?.company === 'P & Co');

// ---------- Backups ----------
const good = backupText();
const back = readBackup(good);
check('a backup says what is in it', back.people === 2 && back.deals === 2 && back.company === 'P & Co');
disk.clear(); kept.clear();
await restoreBackup(readBackup(good));
check('restoring on an empty phone brings everything back', JSON.stringify((JSON.parse(backupText()) as { book: unknown }).book) === before);
const hostile = (change: (b: any) => void) => { const x = JSON.parse(good); change(x.book); return JSON.stringify(x); };
const bad: [string, string][] = [
  ['nothing', ''], ['text', 'hello'], ['null', 'null'], ['a list', '[]'], ['a cut file', good.slice(0, -50)], ['another app', '{"format":"x","version":1}'], ['a newer version', good.replace('"version":1', '"version":2')],
  ['a missing person', hostile((x) => { x.people = []; })], ['a lot that is gone', hostile((x) => { x.offers = []; })], ['people as text', hostile((x) => { x.people = 'x'; })],
  ['a person without a name', hostile((x) => { delete x.people[0].company; })], ['an amount as text', hostile((x) => { x.matches[0].deal.payments[0].amount = '1'; })],
  ['an unknown status', hostile((x) => { x.matches[0].status = 'boom'; })], ['a deal without prices', hostile((x) => { x.matches[0].deal.sellPricePerKg = null; })], ['a booked match without a deal', hostile((x) => { x.matches[0].deal = null; })],
  ['the same id twice', hostile((x) => { x.people.push({ ...x.people[0] }); })], ['an id counter that goes back', hostile((x) => { x.nextId = 1; })], ['no contact settings', hostile((x) => { x.contacts = []; })], ['a damaged certificate', hostile((x) => { x.offers[0].certificate.results = { purity: 'x' }; })], ['a certificate without results', hostile((x) => { delete x.offers[0].certificate.results; })], ['a wrong heading', hostile((x) => { x.owner.letterhead = { company: 5 }; })], ['a wrong grade', hostile((x) => { x.offers[0].grade = null; })], ['a wrong date', hostile((x) => { x.people[0].createdAt = 5; })], ['a damaged history', hostile((x) => { x.history[0].at = 'x'; })], ["a buyer's price as text", hostile((x) => { x.inquiries[0].buyerPricePerKg = '5'; })],
];
for (const [name, text] of bad) check(`a backup with ${name} is refused`, !!(await throws(() => readBackup(text))));
check('and the book is untouched by all of that', JSON.stringify((JSON.parse(backupText()) as { book: unknown }).book) === before);

// ---------- Years of use ----------
for (let i = 10; i < 510; i++) await api.addPerson(person(i, i % 2 ? 'buyer' : 'supplier'));
const all = await api.people(), sellers = all.filter((p) => p.role === 'supplier'), buyers = all.filter((p) => p.role === 'buyer');
for (let i = 0; i < 1500; i++) {
  await api.addOffer({ supplierId: sellers[i % sellers.length].id, grade: husk, quantityKg: 10_000, askingPricePerKg: 500, note: 'n'.repeat(100) });
  await api.addInquiry({ buyerId: buyers[i % buyers.length].id, grade: husk, quantityKg: 10_000, note: '' });
}
const size = disk.get('doc/harvest-book-now.json')!.length;
const t0 = performance.now(); await api.addOffer({ supplierId: sellers[0].id, grade: husk, quantityKg: 5, askingPricePerKg: 5, note: '' }); const one = performance.now() - t0;
console.log(`  500 people, 3,000 entries: ${(size / 1e6).toFixed(2)} MB, one more entry takes ${one.toFixed(0)} ms here`);
check('one more entry stays quick', one < 250);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
