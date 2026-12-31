/**
 * Uses the app the way a person with a phone does: every form, each compulsory field missing, each optional field
 * empty and filled, wrong entries, double taps, a whole deal in both ways of working, and restarts in between.
 * APP is a web build made with EXPO_PUBLIC_BOOK_ON_WEB=1. ONLY runs some parts, such as 'start my own|add supplier and buyer|rates'.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');

const APP = process.env.APP ?? '/tmp/webt';
const only = process.env.ONLY?.split('|');
const server = http.createServer((q, r) => {
  let f = path.join(APP, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(APP) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(APP, 'index.html');
  r.setHeader('content-type', { '.js': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf' }[path.extname(f)] ?? 'application/octet-stream');
  r.end(fs.readFileSync(f));
}).listen(0);
await new Promise((r) => server.once('listening', r));
const URL_ = `http://localhost:${server.address().port}`;

let passed = 0; const failures = [];
let p, where = '';
const ok = (name, good, more = '') => { if (good) passed++; else { failures.push(`${where}: ${name}`); console.log(`  FAILED ${name} ${more}`); } };
const sleep = (ms) => p.waitForTimeout(ms);
const words = () => p.evaluate(() => document.body.innerText);
const button = (name) => p.getByRole('button', { name, exact: true }).last();
const tap = async (name) => { await button(name).click({ timeout: 5000 }); await sleep(120); };
/** One choice in a row such as Lots, Tons, Kilos. */
const choose = async (name) => { await p.getByRole('radio', { name, exact: true }).or(p.getByRole('tab', { name, exact: true })).or(p.getByRole('button', { name, exact: true })).or(p.getByText(name, { exact: true })).last().click({ timeout: 5000 }); await sleep(150); };
const field = (label) => p.getByLabel(label, { exact: false }).last();
const type = async (label, value) => { await field(label).fill(value, { timeout: 5000 }); await sleep(30); };
const valueOf = (label) => field(label).inputValue();
const grey = async (name) => (await button(name).getAttribute('aria-disabled', { timeout: 5000 })) === 'true' || button(name).isDisabled();
const sees = async (text, wait = 4000) => { const end = Date.now() + wait; for (;;) { if ((await words()).includes(text)) return true; if (Date.now() > end) return false; await sleep(80); } };
const gone = async (name, wait = 4000) => { const end = Date.now() + wait; for (;;) { if (!(await button(name).count())) return true; if (Date.now() > end) return false; await sleep(80); } };
const tab = async (name) => { await p.getByRole('tab', { name: new RegExp('^' + name) }).click({ timeout: 5000 }); await sleep(250); };
const close = async () => {
  const c = p.getByRole('button', { name: 'Close', exact: true });
  await sleep(350); // a sheet that is already sliding away still counts for a moment
  if (await c.count()) await c.last().click({ timeout: 1500 }).catch(() => {});
  for (let i = 0; i < 30 && await c.count(); i++) await sleep(60);
  if (await c.count()) throw new Error('the sheet did not close');
};
const row = async (text) => { await p.getByText(text).last().click({ timeout: 5000 }); await sleep(400); };
const book = async () => JSON.parse(await p.evaluate(() => localStorage.getItem('harvest-book-v1')));
/** Two taps as fast as a finger can, without waiting for the screen to change. */
const twice = async (name) => { const b = await button(name).boundingBox().then((x) => x ?? button(name).scrollIntoViewIfNeeded().then(() => button(name).boundingBox())); await button(name).scrollIntoViewIfNeeded(); const at = await button(name).boundingBox() ?? b; await p.mouse.dblclick(at.x + at.width / 2, at.y + at.height / 2, { delay: 15 }); await sleep(900); };
const fits = async (name) => {
  let wide = await tooWide();
  if (wide.length) { await sleep(700); wide = await tooWide(); } // a sliding marker may still be on its way
  ok(`${name} fits the screen`, wide.length === 0, wide.join(' | '));
};
const tooWide = () => p.evaluate(() => {
    const w = innerWidth, bad = [];
    if (document.documentElement.scrollWidth > w + 1) bad.push('page scrolls sideways');
    for (const e of document.querySelectorAll('div,input')) {
      if (e.children.length || !(e.innerText ?? '').trim()) continue;
      const r = e.getBoundingClientRect();
      if (r.width && r.right > w + 1 && !e.closest('[data-sideways]')) { let q = e, scrolls = false; while ((q = q.parentElement)) if (/auto|scroll/.test(getComputedStyle(q).overflowX) && q.scrollWidth > q.clientWidth) scrolls = true; if (!scrolls) bad.push(e.innerText.slice(0, 40)); }
    }
    return bad;
  });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
async function phone(saved, size = { width: 390, height: 800 }) {
  const c = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true });
  if (saved) await c.addInitScript((s) => { if (!localStorage.length) for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, saved);
  p = await c.newPage();
  p.on('pageerror', (e) => ok('no crash', false, e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load/.test(m.text())) ok('no error in the console', false, m.text().slice(0, 200)); });
  await p.goto(URL_);
  await p.waitForFunction(() => document.body.innerText.length > 40, null, { timeout: 20000 });
  await sleep(500);
}
const shot = async (name) => { if (process.env.SHOTS) { await sleep(500); await p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };
const keep = () => p.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
const restart = async () => { await p.reload(); await p.waitForFunction(() => document.body.innerText.length > 40); await sleep(700); };
async function part(name, work) {
  if (only && !only.some((o) => name.includes(o))) return;
  where = name; const before = failures.length;
  try { await work(); } catch (e) { ok('finished', false, `${e.message.split('\n').slice(0, 3).join(' ')}\n  on screen: ${(await words().catch(() => '')).slice(-600).replace(/\n/g, ' / ')}`); }
  console.log(`${failures.length === before ? 'ok    ' : 'FAILED'} ${name}`);
  await p?.context().close(); 
}

const lots = async () => (await book()).offers, wishes = async () => (await book()).inquiries, deals = async () => (await book()).matches;
let empty, people, stocked;

await part('start my own book', async () => {
  await phone();
  await tap('Start my own book');
  const all = { 'Your name': 'Nehal', 'Company name': 'Harvest & Co.', 'Your mobile number': '9811111111' };
  ok('grey while empty', await grey('Start with an empty book'));
  for (const missing of Object.keys(all)) {
    for (const [k, v] of Object.entries(all)) await type(k, k === missing ? '' : v);
    ok(`grey without ${missing}`, await grey('Start with an empty book'));
    if (missing !== 'Your mobile number') { await type(missing, '     '); ok(`grey when ${missing} is only spaces`, await grey('Start with an empty book')); }
  }
  for (const [k, v] of Object.entries(all)) await type(k, v);
  await type('Your mobile number', '98111'); ok('grey with half a number', await grey('Start with an empty book'));
  await type('Your mobile number', '1234567890'); await tap('Start with an empty book'); await sleep(600);
  ok('a number no mobile can have is refused', (await words()).includes('Start your own book'));
  await type('Your mobile number', '98-111 11111'); await type('Your mobile number', '9811111111');
  await twice('Start with an empty book');
  ok('home opens', await sees('Add supply'));
  const b = await book(); ok('nothing invented inside', b.people.length === 0 && !b.offers.length && !b.inquiries.length && !b.matches.length, JSON.stringify(Object.keys(b)));
  for (const t of ['Supply', 'Demand', 'Deals', 'Parties', 'Home']) { await tab(t); await fits(`empty ${t}`); }
  await tap('Add supply'); ok('supply opens with no parties yet', await sees('Lead contact name') && await sees('Still needed: lead contact name, purity, asking price')); await close();
  await tap('Add demand'); ok('demand too', await sees('Lead contact name') && await sees('Still needed: lead contact name, purity')); await close();
  empty = await keep();
});

const person = { 'Mobile number': '9812345678', 'GST number': '24ABCDE1234F1Z6', 'Company name': 'Shree Supplier', 'Contact person': 'Raj', City: 'Unjha' };
const fill = async (o) => { for (const [k, v] of Object.entries(o)) await type(k, v); };
await part('add supplier and buyer', async () => {
  await phone(empty); await tab('Parties');
  await tap('Add a party');
  for (const missing of Object.keys(person)) {
    await fill({ ...person, [missing]: '' });
    ok(`grey without ${missing}`, await grey('Add supplier'));
    ok(`says ${missing} is missing`, (await words()).includes('Still needed'));
    await type(missing, '   '); ok(`grey when ${missing} is only spaces`, await grey('Add supplier'));
  }
  await fill(person);
  for (const bad of ['24ABCDE1234F1Z5', '24ABCDE1234F1Z', '99ABCDE1234F1Z6', '000000000000000', 'ABCDEFGHIJKLMNO']) { await type('GST number', bad); ok(`GST ${bad} refused`, await grey('Add supplier')); }
  await type('GST number', '24abcde1234f1z6'); await field('City').click(); await sleep(100); ok('small letters are accepted, and shown as capitals after leaving the box', (await valueOf('GST number')) === '24ABCDE1234F1Z6' && !(await grey('Add supplier')));
  await type('Mobile number', '1111111111'); ok('says why the button is grey', await grey('Add supplier') && await sees('starts with 6, 7, 8 or 9'));
  ok('impossible mobile refused', (await book()).people.length === 0);
  await type('Mobile number', person['Mobile number']);
  await type('Company name', 'x'.repeat(300)); ok('long name is cut at 100', (await valueOf('Company name')).length <= 100);
  await type('Company name', person['Company name']);
  await fits('add person'); await twice('Add supplier');
  ok('two quick taps add one supplier', (await book()).people.length === 1, String((await book()).people.length));
  await tap('Add a party'); await fill({ ...person, 'Mobile number': '9812345699', 'Company name': 'Copy' });
  ok('same GST number: says who has it and offers no second record', await grey('Add supplier') && await sees('Shree Supplier already has this GST number'));
  await type('GST number', '29AAGCB7383J1Z4'); ok('correcting it clears the message and frees the button', !(await words()).includes('already has this GST number') && !(await grey('Add supplier')));
  await close();
  await tap('Add a party'); await p.getByText('Buyer', { exact: true }).last().click();
  await fill({ 'Mobile number': '9812345679', 'GST number': '27AABCB5512K1ZS', 'Company name': '<b>Mumbai</b> & "Sons" \u0a88\u0ab8\u0aac\u0a97\u0acb\u0ab2 \ud83c\udf3e', 'Contact person': "D'Souza", City: 'Mumbai' });
  await tap('Add buyer'); await sleep(700);
  ok('odd letters shown as typed', await sees('<b>Mumbai</b> & "Sons"'));
  await tap('Add a party'); await p.getByText('Buyer', { exact: true }).last().click();
  await fill({ 'Mobile number': '9812345680', 'GST number': '24AABCT3518Q1ZW', 'Company name': 'T', 'Contact person': 'T', City: 'T' });
  await close();
  await restart(); await tab('Parties'); ok('people are there after a restart', await sees('Shree Supplier'));
  await row('Shree Supplier'); ok('details open', await sees('24ABCDE1234F1Z6')); await fits('person'); await close();
  people = await keep();
});

const buyerName = 'Mumbai';
await part('one company as supplier and buyer', async () => {
  await phone(empty); await tab('Parties'); await tap('Add a party'); await choose('Both');
  await fill({ 'Mobile number': '+91 98123 45678', 'GST number': '24 abcde 1234 f1z6', 'Company name': 'Both Ways', 'Contact person': 'Raj', City: 'Unjha' });
  ok('a pasted number with +91 and spaces is understood', (await valueOf('Mobile number')) === '9812345678'); await fits('add both'); await tap('Add supplier and buyer'); await sleep(700);
  ok('saved as both, GST number cleaned', (await book()).people[0].role === 'both' && (await book()).people[0].gstin === '24ABCDE1234F1Z6');
  await tap('Add a party'); await fill({ 'Mobile number': '9812345678', 'GST number': '29AAGCB7383J1Z4', 'Company name': 'Second Firm', 'Contact person': 'Raj', City: 'Unjha' });
  ok('same mobile, other GST number: allowed and explained', await sees('Also used by Both Ways')); await tap('Add supplier'); await sleep(700); ok('two firms on one mobile', (await book()).people.length === 2);
  await tap('Add a party'); await choose('Buyer'); await fill({ 'Mobile number': '9812345678', 'GST number': '29AAGCB7383J1Z4' });
  ok('offers to make the supplier both', await sees('Second Firm already has this GST number, as a supplier')); { const [a, b] = [await field('GST number').boundingBox(), await button('Make them both').boundingBox()]; ok('the offer stands right under the GST number', b.y > a.y && b.y - a.y < 200, JSON.stringify([a, b])); } await fits('same company again'); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/again.png' }); await tap('Make them both'); await sleep(700); ok('now both, still one record', (await book()).people.length === 2 && (await book()).people[1].role === 'both');
  await row('Second Firm'); await fits('person who is both'); await tap('They only sell'); await sleep(700); ok('and back while unused', (await book()).people[1].role === 'supplier');
  await row('Second Firm'); await tap('They also buy'); await sleep(700);
  const lot = async (who, price) => { await tab('Home'); await tap('Add supply'); await tap(who); await tap('98%'); await type('Asking price', price); await tap('Add supply'); await sleep(700); };
  const want = async (who) => { await tab('Home'); await tap('Add demand'); await tap(who); await tap('98%'); await tap('Add demand'); await sleep(700); };
  await lot('Both Ways', '500'); await want('Both Ways');
  await tab('Demand'); await row('Both Ways'); await tap('Find supply'); ok("a company's own lot is not offered to it", await sees('No other open lot')); await close();
  await lot('Second Firm', '490'); await want('Second Firm');
  // Each sells to the other, in two deals each way, all open at once.
  const deal = async (buyer, seller, tons) => {
    await tab('Demand'); await row(buyer); await tap('Find supply'); await sleep(400); await p.getByText(seller).last().click(); await sleep(200); await choose('Tons').catch(() => {}); await type('Quantity', String(tons)); await tap('Save, not final yet'); await sleep(800);
    await p.getByText(/8% husk|Husk 98%|husk/i).first().click(); await sleep(400); await type('You sell at', '510'); await tap('Lock the deal'); await sleep(900); await close();
  };
  for (const [b, s] of [['Both Ways', 'Second Firm'], ['Both Ways', 'Second Firm'], ['Second Firm', 'Both Ways'], ['Second Firm', 'Both Ways']]) await deal(b, s, 4);
  const booked = (await deals()).filter((m) => m.status === 'booked');
  ok('four deals running, two each way, same two lots', booked.length === 4 && new Set(booked.map((m) => m.offerId)).size === 2 && (await lots()).every((l) => l.bookedKg === 8000), JSON.stringify(booked.map((m) => [m.offerId, m.inquiryId, m.quantityKg])));
  await tab('Parties'); for (const f of ['Suppliers', 'Buyers']) { await choose(f); ok(`both are under ${f}`, await sees('Both Ways') && await sees('Second Firm')); }
  await row('Both Ways'); ok('both accounts and the difference', await sees('What they sold') && await sees('What they bought') && await sees('Both together, they owe you')); await fits('two accounts'); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/accounts.png' }); ok('a used side stays', !(await button('They only sell').count()) && !(await button('They only buy').count()));
  await close(); await restart(); await tab('Parties'); ok('kept after a restart', (await sees('Supplier and buyer')) && (await book()).people.every((x) => x.role === 'both'));
});

await part('a message goes away once corrected', async () => {
  await phone(people); await tab('Home'); await tap('Add supply'); await tap('Shree Supplier'); await tap('98%'); await type('Asking price', '500'); await type('Quantity', '99999'); await tap('Add supply'); await sleep(500);
  ok('refused with a reason', await sees('Enter a quantity between')); await type('Quantity', '1'); ok('gone after the correction', !(await words()).includes('Enter a quantity between')); await tap('Add supply'); await sleep(700); ok('and it saves', (await lots()).length === 1);
});

await part('add supply', async () => {
  await phone(people); await tap('Add supply');
  ok('grey at first and says why', await grey('Add supply') && await sees('Still needed: supplier or lead contact name, purity, asking price'));
  await tap('Shree Supplier'); await tap('98%'); await type('Asking price', '500');
  ok('ready with compulsory fields only', !(await grey('Add supply')));
  await tap('Shree Supplier'); ok('a chosen supplier can be taken off again, and then a contact is needed', await grey('Add supply') && await sees('Still needed: supplier or lead contact name')); await type('Lead contact name', '   '); ok('not only spaces', await grey('Add supply')); await type('Lead contact name', 'Ramesh'); ok('a contact is enough', !(await grey('Add supply'))); await tap('Shree Supplier'); ok('and chosen again', !(await field('Lead contact name').count()));
  await tap('More'); ok('plus adds a lot', (await valueOf('Quantity')) === '2'); await tap('Less'); await tap('Less'); await tap('Less'); ok('never below zero', (await valueOf('Quantity')) === '0'); ok('grey at zero', await grey('Add supply'));
  for (const [q, bad] of [['', 1], ['0', 1], ['0.00001', 1], ['.', 1], ['1..5', 0], ['-3', 0], ['abc', 1], ['1', 0]]) { await type('Quantity', q); ok(`quantity "${q}" ${bad ? 'refused' : 'is made clean'}`, (await grey('Add supply')) === !!bad, await valueOf('Quantity')); }
  for (const [q, bad] of [['', 1], ['0', 1], ['0.00', 1], ['.', 1], ['12.345', 0]]) { await type('Asking price', q); ok(`price "${q}"`, (await grey('Add supply')) === !!bad); }
  ok('price keeps two decimals', (await valueOf('Asking price')) === '12.34');
  await tap('98%'); await tap('Other'); ok('other purity needs a number', await grey('Add supply'));
  for (const [q, bad] of [['0', 1], ['101', 1], ['999', 1], ['97.5', 0], ['100', 0]]) { await type('Purity', q); ok(`purity ${q}`, (await grey('Add supply')) === !!bad); }
  await tap('98%');
  await type('Quantity', '9999999999'); await type('Asking price', '99999999'); await fits('very big numbers'); await tap('Add supply'); await sleep(500);
  ok('absurd quantity refused with a reason', (await lots()).length === 0 && !(await gone('Add supply', 200)));
  await type('Quantity', '1'); await choose('Tons'); ok('1 lot becomes 10 tons', (await valueOf('Quantity')) === '10'); await choose('Kilos'); ok('and 10,000 kilos', (await valueOf('Quantity')) === '10000'); await choose('Lots');
  await type('Asking price', '500'); await fits('add supply');
  await twice('Add supply'); ok('two quick taps add one lot', (await lots()).length === 1, String((await lots()).length));
  const first = (await lots())[0]; ok('saved as typed', first.quantityKg === 10000 && first.askingPricePerKg === 500 && first.grade.purity === 98 && !first.note, JSON.stringify(first));
  // Every type, with every optional field filled.
  for (const [kind, purity, mesh] of [['Seed', null, null], ['Seed', '99%', null], ['Khakha', null, null], ['Chit', null, null], ['Powder', '95%', '80'], ['Powder', '95%', null]]) {
    await tab('Home'); await tap('Add supply'); await tap('Shree Supplier');
    if (!(await button(kind).count())) { ok(`${kind} can be chosen`, false); await close(); continue; }
    await tap(kind); if (purity) await tap(purity); if (mesh && await button(mesh).count()) await tap(mesh);
    await type('Asking price', '120.50'); await type('Other details', "  Crop 2026, 25 kg bags <i> ' \" ; DROP TABLE  "); const n = (await lots()).length;
    ok(`${kind} ${purity ?? 'without purity'} ready`, !(await grey('Add supply'))); await tap('Add supply'); await sleep(700); ok(`${kind} saved`, (await lots()).length === n + 1);
  }
  ok('note trimmed', (await lots()).some((l) => l.note === "Crop 2026, 25 kg bags <i> ' \" ; DROP TABLE"));
  await tab('Supply'); await fits('supply'); await row('Shree Supplier'); await sleep(200);
  ok('lot opens', await sees('Find buyer')); ok('one place for the buying price', !(await words()).includes('Negotiated price')); await fits('lot');
  await tap('Close this lot'); await sleep(600); ok('lot closed', (await lots()).filter((l) => !l.open).length === 1, JSON.stringify((await lots()).map((l) => l.open)));
  await close(); await choose('Closed').catch(() => p.getByText('Closed', { exact: true }).last().click()); await fits('closed supply');
  await restart(); ok('all lots kept', (await lots()).length === 7);
});

await part('add demand', async () => {
  await phone(people); await tap('Add demand');
  ok('grey at first and says why', await grey('Add demand') && await sees('Still needed: buyer or lead contact name, purity'));
  await p.getByRole('button', { name: new RegExp(buyerName) }).last().click(); await tap('98%');
  ok('ready with compulsory fields only', !(await grey('Add demand')));
  await type('Quantity', '0'); ok('grey at zero', await grey('Add demand'));
  await type('Quantity', '2.5'); await fits('add demand'); await twice('Add demand');
  ok('two quick taps add one demand', (await wishes()).length === 1); ok('25 tons', (await wishes())[0].quantityKg === 25000);
  await tap('Add demand'); await p.getByRole('button', { name: new RegExp(buyerName) }).last().click(); await tap('Seed'); await type('Other details', 'n'.repeat(700)); ok('details stop at 500', (await valueOf('Other details')).length === 500); await tap('Add demand'); await sleep(700);
  ok('seed without purity, long note', (await wishes()).length === 2);
  await tab('Demand'); await fits('demand'); await row(buyerName); await fits('demand details');
  await tap('Find supply'); ok('no lot yet is said plainly', await sees('No other open lot')); await close(); await row(buyerName); await tap('Close this demand'); await sleep(600);
  ok('demand closed', (await wishes()).filter((x) => !x.open).length === 1);
});

const addLot = async (tons, price, purity = '98%') => { await tab('Home'); await tap('Add supply'); await tap('Shree Supplier'); await tap(purity); await choose('Tons'); await type('Quantity', String(tons)); await type('Asking price', String(price)); await tap('Add supply'); await sleep(700); };
const addWish = async (tons, purity = '98%') => { await tab('Home'); await tap('Add demand'); await p.getByRole('button', { name: new RegExp(buyerName) }).last().click(); await tap(purity); await choose('Tons'); await type('Quantity', String(tons)); await tap('Add demand'); await sleep(700); };
const openDeal = async (segment) => { await close(); await tab('Deals'); if (segment) { await p.getByText(segment, { exact: true }).last().click(); await sleep(200); } await row(buyerName); };
const status = async () => (await deals()).at(-1).status;

await part('party named later', async () => {
  await phone(empty); await tab('Home'); await tap('Add supply'); await tap('98%'); await type('Asking price', '500'); ok('needs a lead contact', await grey('Add supply')); await type('Lead contact name', 'x'.repeat(200)); ok('cut at 100', (await valueOf('Lead contact name')).length === 100); await type('Lead contact name', ' Ramesh Patel '); await field('Lead contact name').scrollIntoViewIfNeeded(); await fits('supply without a party'); await shot('unnamed-add'); await twice('Add supply');
  ok('one lot without a supplier', (await lots()).length === 1 && (await lots())[0].supplierId === null && (await lots())[0].supplierCompany === null && (await lots())[0].contactName === 'Ramesh Patel', JSON.stringify(await lots()));
  await tap('Add demand'); await tap('98%'); await type('Lead contact name', 'Suresh Broker'); await type("Buyer's price", '530'); await tap('Add demand'); await sleep(700); ok('and a demand without a buyer', (await wishes()).length === 1 && (await wishes())[0].buyerId === null);
  await sleep(3400); await fits('home with unnamed entries'); await shot('unnamed-home'); await tab('Supply'); ok('the list goes by the lead contact', await sees('Ramesh Patel') && await sees('no company yet')); await row('Ramesh Patel'); await tap('Edit this lot'); await type('Lead contact name', ''); ok('it can not be emptied', await grey('Save changes') && await sees('Still needed: lead contact name')); await type('Lead contact name', 'Ramesh P'); await tap('Save changes'); await sleep(700); ok('but corrected', (await lots())[0].contactName === 'Ramesh P' && await sees('Ramesh P')); await close(); await fits('unnamed supply');
  await restart(); await tab('Demand'); ok('kept after a restart', await sees('Suresh Broker')); await row('Suresh Broker'); ok('it asks who', await sees('This came through Suresh Broker')); await fits('unnamed demand'); await shot('unnamed-demand');
  await tap('Find supply'); await sleep(500); await p.getByText('Ramesh P').last().click(); await sleep(300); await type('You sell at', '530'); await fits('prices without parties');
  ok('locking waits for both names', await grey('Lock the deal') && await sees("still needed: the supplier's company, the buyer's company") && await sees('This came through Ramesh P')); await twice('Save, not final yet'); ok('bargaining is saved', (await deals()).length === 1 && (await status()) === 'matched');
  await close(); await tab('Deals'); ok('the list says what is next', await sees('Add both companies, then lock the deal')); await fits('unnamed deal in the list'); await shot('unnamed-deals');
  await row('Ramesh P'); ok('both sides say who it came through', await sees('Ramesh P, no company yet') && await sees('Suresh Broker, no company yet')); ok('still waits', await grey('Lock the deal')); await type('You sell at', '535');
  // A new supplier, from inside the deal.
  await tap('Add a new supplier'); ok('needs every detail', await grey('Add supplier')); ok('buyer only is not offered', !(await p.getByText('Buyer', { exact: true }).filter({ visible: true }).count() > 1)); await fill(person); await fits('new supplier in the deal'); await shot('unnamed-new-party'); await twice('Add supplier');
  ok('one supplier, on the lot', (await book()).people.length === 1 && (await lots())[0].supplierCompany === 'Shree Supplier' && (await lots())[0].supplierId === (await book()).people[0].id);
  ok('the price typed before is still there', (await valueOf('You sell at')) === '535'); ok('only the buyer is missing', await grey('Lock the deal') && await sees("still needed: the buyer's company") && !(await words()).includes('This came through Ramesh P')); await shot('unnamed-half');
  // The other side of the same deal can't be the buyer. Another company that only sells becomes both.
  await tap('Add a new buyer'); await type('GST number', person['GST number']); ok('not the same company', await sees('They are the other side of this deal') && await grey('Add buyer') && !(await button('Make them both and use them').count()));
  await fill({ 'Mobile number': '9812345679', 'GST number': '27AABCB5512K1ZS', 'Company name': 'Mumbai Foods', 'Contact person': 'Sam', City: 'Mumbai' }); await tap('Add buyer'); await sleep(900);
  ok('both named', (await wishes())[0].buyerCompany === 'Mumbai Foods' && !(await words()).includes('This came through')); ok('and now it can be locked', !(await grey('Lock the deal'))); await fits('named deal'); await twice('Lock the deal');
  ok('locked once at the last prices', (await deals()).length === 1 && (await status()) === 'booked' && (await deals())[0].deal.sellPricePerKg === 535); ok('the contacts stay on record', await sees('Supply came through') && await sees('Suresh Broker')); await fits('locked deal'); await shot('unnamed-locked'); await close();
  await tab('Parties'); await row('Mumbai Foods'); ok("on the buyer's account", await sees('56,17,500')); await close();
  // From the entry itself, with a party that is already there.
  await tab('Home'); await tap('Add supply'); await type('Lead contact name', 'Lead Two'); await tap('98%'); await type('Asking price', '510'); await tap('Add supply'); await sleep(700); await tab('Supply'); await row('Lead Two'); await shot('unnamed-lot'); await tap('Shree Supplier'); await twice('Save Shree Supplier as supplier');
  ok('named from the lot, which stays open', (await lots())[1].supplierCompany === 'Shree Supplier' && await button('Find buyer').count() === 1 && !(await words()).includes('This came through Ramesh P')); await close();
  await tab('Home'); await tap('Add demand'); await type('Lead contact name', 'Lead Buyer'); await tap('98%'); await tap('Add demand'); await sleep(700); await tab('Demand'); await row('Lead Buyer'); await tap('Add a new buyer'); await type('GST number', '27AABCB5512K1ZS'); await tap('Use this company'); await sleep(900); ok('a known GST number uses the record that is there', (await wishes())[1].buyerCompany === 'Mumbai Foods' && (await book()).people.length === 2); await close();
  await tab('Home'); await tap('Add demand'); await type('Lead contact name', 'Lead Buyer'); await tap('98%'); await tap('Add demand'); await sleep(700); await tab('Demand'); await row('Lead Buyer'); await tap('Add a new buyer'); await type('GST number', person['GST number']); await tap('Make them both and use them'); await sleep(900); ok('a supplier can become the buyer too', (await wishes())[2].buyerCompany === 'Shree Supplier' && (await book()).people[0].role === 'both'); await close();
  await tab('Home'); await tap('Add supply'); await type('Lead contact name', 'Lead Two'); await tap('98%'); await type('Asking price', '1'); await tap('Add supply'); await sleep(700); await tab('Supply'); await row('Lead Two'); await tap('Close this lot'); await sleep(600); ok('an unnamed lot can be closed', !(await lots())[2].open); await restart(); ok('all kept', (await lots()).length === 3 && (await wishes()).length === 3);
});

await part('match supplier to buyer', async () => {
  await phone(people); await addLot(10, 500); await addLot(10, 450, '85%'); await addWish(8);
  stocked = await keep();
  await tab('Demand'); await row(buyerName); await tap('Find supply'); await sleep(500);
  ok('both lots offered, lower one marked', await sees('Shree Supplier') && await sees('85')); await fits('choose a lot');
  await p.getByText('Shree Supplier').first().click(); await sleep(200);
  ok('filled with what the buyer needs and the supplier asks', (await valueOf('Quantity')) === '8' && (await valueOf('You buy at')) === '500' && (await valueOf('You sell at')) === '');
  ok('says what is missing to lock', await grey('Lock the deal') && await sees('still needed: your selling price'));
  for (const q of ['0', '', '9', '11']) { await type('Quantity', q); ok(`quantity "${q}" refused`, await grey('Lock the deal') && await grey('Save, not final yet')); }
  ok('and says why', await sees('Too much')); await type('Quantity', '8');
  await type('You sell at', '490'); ok('a loss is said plainly', await sees('You lose') && await button('Lock the deal at a loss').count() === 1);
  await type('You sell at', '530'); ok('margin shown: 30 a kilo, 2,40,000 in all', await sees('Your margin') && await sees('₹2,40,000') && await sees('₹30 per kg')); await button('Lock the deal').scrollIntoViewIfNeeded(); await shot('prices'); await fits('prices');
  await type('You sell at', ''); await twice('Save, not final yet'); ok('two quick taps make one match, with one price', (await deals()).length === 1 && (await deals())[0].buyPricePerKg === 500 && (await deals())[0].sellPricePerKg === null, JSON.stringify(await deals()));
  await close(); await tab('Deals'); ok('the list says what is next', await sees('Agree the other price') && await sees('Buy ₹500')); await fits('bargaining in the list');
  await openDeal(); await fits('new match'); await type('You buy at', '495.50'); await type('You sell at', '532'); await twice('Save, not final yet'); await restart(); await tab('Deals'); ok('new prices kept after a restart', await sees('Buy ₹495.50, sell ₹532: ₹36.50 per kg margin') && await sees('Lock the deal once both sides agree')); await shot('bargaining');
  await openDeal(); ok('and filled in again', (await valueOf('You buy at')) === '495.5' && (await valueOf('You sell at')) === '532'); await type('You sell at', '528');
  await tap('Cancel match'); ok('asks before cancelling', await button('Keep it').count() > 0); await tap('Keep it'); ok('kept', (await status()) === 'matched');
  await tap('Cancel match'); await tap('Cancel match'); await sleep(600); ok('cancelled', (await status()) === 'cancelled');
  await close(); await tab('Demand'); await row(buyerName); await tap('Find supply'); await sleep(400);
  await p.getByText('Shree Supplier').last().click(); await sleep(200); ok('a lower grade is said again before the prices', await sees('You can still go on if the buyer agrees'));
  await type('You sell at', '480'); await twice('Lock the deal'); await sleep(500); ok('locked at once, one deal, no sample', (await deals()).length === 2 && (await status()) === 'booked' && (await deals()).at(-1).deal.sellPricePerKg === 480);
});

await part('start from the supply', async () => {
  await phone(stocked); await tab('Supply'); await p.getByText('Shree Supplier').last().click(); await sleep(400); await shot('find-buyer'); await tap('Find buyer'); await sleep(500);
  ok('the buyer is offered', await sees('Choose a buyer') && await sees('needs 8 tons')); await fits('choose a buyer'); await p.getByText(buyerName).last().click(); await sleep(200);
  ok('filled in', (await valueOf('Quantity')) === '8' && (await valueOf('You buy at')) === '500'); await type('Quantity', '5'); await type('You sell at', '540'); await twice('Lock the deal'); await sleep(500);
  const d = (await deals()); ok('one deal at both prices', d.length === 1 && d[0].status === 'booked' && d[0].quantityKg === 5000 && d[0].deal.buyPricePerKg === 500 && d[0].deal.sellPricePerKg === 540, JSON.stringify(d));
  await openDeal('Locked'); ok('2,00,000 earned', await sees('₹2,00,000')); ok('prices are fixed now', !(await field('You sell at').count())); await close();
  await tab('Supply'); await p.getByText('Shree Supplier').last().click(); await sleep(400); await tap('Find buyer'); await sleep(400); ok('the rest can go to the same buyer', await sees('needs 3 tons'));
});

await part('correct what was entered', async () => {
  await phone(stocked); await tab('Parties'); await row('Shree Supplier'); await shot('party'); await tap('Edit details'); await fits('edit party'); 
  ok('filled with what is there', (await valueOf('Company name')) === 'Shree Supplier' && (await valueOf('GST number')) === '24ABCDE1234F1Z6' && (await valueOf('Mobile number')) === '9812345678' && !(await grey('Save changes')));
  for (const k of ['Mobile number', 'GST number', 'Company name', 'Contact person', 'City']) { const was = await valueOf(k); await type(k, ''); ok(`${k} can't be emptied`, await grey('Save changes')); await type(k, was); }
  await type('GST number', '27AABCB5512K1ZS'); ok("another party's GST number is refused at once", await grey('Save changes') && await sees("Two parties can't share one")); await type('GST number', '24ABCDE1234F1Z6');
  await type('Contact person', 'Mahesh'); await type('Mobile number', '9898989898'); await type('Company name', 'Shree Supplier LLP'); await shot('edit-party'); await twice('Save changes');
  ok('saved', (await book()).people.some((x) => x.company === 'Shree Supplier LLP' && x.name === 'Mahesh' && x.phone === '9898989898' && !x.earlier));
  await tab('Supply'); ok('the new name is on the lots', await sees('Shree Supplier LLP')); await restart();
  await tab('Supply'); await p.getByText('Shree Supplier LLP').first().click(); await sleep(400); await tap('Edit this lot'); await shot('edit-lot'); await fits('edit lot');
  await tap('Other'); await type('Purity', '97.5'); await choose('Tons'); await type('Quantity', '12'); await type('Asking price', '555.50'); await type('Other details', 'Light colour only\n25 kg bags'); await twice('Save changes');
  let l = (await lots()).find((o) => o.askingPricePerKg === 555.5); ok('lot corrected', l && l.quantityKg === 12000 && l.grade.purity === 97.5 && l.note === 'Light colour only\n25 kg bags', JSON.stringify(l)); ok('still two lots', (await lots()).length === 2);
  await close(); await p.getByText('Shree Supplier LLP').first().click(); await sleep(400); await tap('Edit this lot'); ok('a purity of its own is filled in', (await valueOf('Purity')) === '97.5'); await type('Purity', ''); ok('and compulsory', await grey('Save changes')); await type('Purity', '98'); await tap('Save changes'); await sleep(600);
  await tab('Demand'); await row(buyerName); await tap('Edit this demand'); await fits('edit demand'); await type('Other details', 'Needs white colour, no smell'); await tap('Save changes'); await sleep(600); ok('instruction saved', (await wishes())[0].note === 'Needs white colour, no smell');
  await close(); await row(buyerName); await tap('Find supply'); await sleep(400); ok("the lot's details show while choosing", await sees('25 kg bags')); await p.getByText('₹555.5').last().click(); await sleep(200); await tap('Save, not final yet'); await sleep(700);
  await openDeal(); ok('both details are on the match', await sees('Needs white colour, no smell') && await sees('Light colour only')); await shot('deal-details'); await fits('match with details');
  await type('You sell at', '560'); await tap('Lock the deal'); await sleep(800); await close();
  await tab('Supply'); await p.getByText('Shree Supplier LLP').first().click(); await sleep(400); await tap('Edit this lot'); ok('type is fixed after a deal, and says so', await sees("can't change any more") && !(await button('Seed').count())); await choose('Tons'); await type('Quantity', '7'); ok('not below what is booked', await grey('Save changes') && await sees('8 tons is already booked')); await type('Quantity', '8'); await tap('Save changes'); await sleep(600); ok('down to what is booked', (await lots()).some((o) => o.quantityKg === 8000));
  await close(); await tab('Parties'); await row('Shree Supplier LLP'); ok('a party in use can only be edited', !(await button('Delete this party').count()) && await sees("can't be deleted"));
  await tap('Edit details'); await type('Company name', 'Shree Exports LLP'); await type('GST number', '29AAGCB7383J1Z4'); ok('says the old name stays on record', await sees('stay on record')); await tap('Save changes'); await sleep(700);
  await row('Shree Exports LLP'); ok('the old name and number stay on record', await sees('Shree Supplier LLP, 24ABCDE1234F1Z6')); await shot('party-earlier'); await fits('party with an earlier name'); await close();
  await tap('Add a party'); await fill({ 'Mobile number': '9812345600', 'GST number': '24ABCDE1234F1Z6', 'Company name': 'Wrong Entry', 'Contact person': 'X', City: 'X' }); await tap('Add supplier'); await sleep(700); const n = (await book()).people.length;
  await row('Wrong Entry'); await tap('Delete this party'); await tap('Keep'); ok('kept', (await book()).people.length === n); await tap('Delete this party'); await twice('Delete now'); ok('one deleted, not two', (await book()).people.length === n - 1 && !(await book()).people.some((x) => x.company === 'Wrong Entry'));
  await restart(); await tab('Deals'); await choose('Locked'); ok('the deal is there under the new name', await sees('Shree Exports LLP'));
  await tab('Home'); await tap('Add supply'); await tap('Shree Exports LLP'); await tap('Chit'); await type('Asking price', '30'); await shot('add-supply'); await field('Other details').scrollIntoViewIfNeeded(); await type('Other details', 'Brown colour, 50 kg bags'); await shot('add-supply-details'); await tap('Add supply'); await sleep(700); ok('chit needs no purity', (await lots()).some((o) => o.grade.product === 'chit' && o.grade.purity === null));
});

async function toBooking() { await tab('Demand'); await row(buyerName); await tap('Find supply'); await sleep(400); await p.getByText('Shree Supplier').first().click(); await sleep(200); await tap('Save, not final yet'); await sleep(700); }

await part('price history', async () => {
  await phone(people);
  await addLot(5, 145);
  await tab('Home'); await tap('Add demand'); await p.getByRole('button', { name: new RegExp(buyerName) }).last().click(); await tap('98%'); await type("Buyer's price", '138.505'); ok("buyer's price keeps two decimals", (await valueOf("Buyer's price")) === '138.50'); await fits("demand with the buyer's price"); await shot('demand-price'); await tap('Add demand'); await sleep(700);
  ok("buyer's price saved", (await wishes())[0].buyerPricePerKg === 138.5);
  await tab('Supply'); await row('Shree Supplier'); ok('nothing to show before a price changes', !/price (history|change)/i.test(await words()));
  await tap('Edit this lot'); await type('Asking price', '142'); await tap('Save changes'); await sleep(600);
  await row('Shree Supplier'); ok('the old price is still there', await sees('₹145 → ₹142')); ok('one change needs no more to open', !(await words()).includes('See full price history')); await fits('lot with history'); await close();
  await tab('Demand'); await row(buyerName); ok("buyer's price is shown", await sees('₹138.50 per kg')); await tap('Edit this demand'); ok('and filled in for editing', (await valueOf("Buyer's price")) === '138.5'); await type("Buyer's price", ''); await tap('Save changes'); await sleep(600);
  ok('it can be emptied', (await wishes())[0].buyerPricePerKg === null); await row(buyerName); await tap('Edit this demand'); await type("Buyer's price", '140'); await tap('Save changes'); await sleep(600);
  await row(buyerName); ok('only the last change at first', await sees('none → ₹140') && !(await words()).includes('₹138.50 → none')); await tap('See full price history (2)'); ok('each step is listed after a tap', await sees('₹138.50 → none') && await sees('none → ₹140')); await tap('Show only the last change'); ok('and folds again', !(await words()).includes('₹138.50 → none')); await shot('demand-history');
  await tap('Find supply'); await sleep(500); await p.getByText('Shree Supplier').last().click(); await sleep(300); ok("buyer's price is next to your prices", await sees("Buyer's price")); await fits('find supply with prices');
  await type('You buy at', '141'); await type('You sell at', '143'); await tap('Save, not final yet'); await sleep(900);
  await tab('Deals'); await row('Shree Supplier'); await type('You sell at', '142.5'); await tap('Save, not final yet'); await sleep(900);
  ok('the deal shows the last change', await sees('₹143 → ₹142.50') && !(await words()).includes('₹145 → ₹142')); await p.getByText('Last price change').scrollIntoViewIfNeeded(); await shot('deal-last'); await tap('See full price history (4)'); ok('the deal shows your bargaining and theirs', await sees('₹143 → ₹142.50') && await sees('₹145 → ₹142') && await sees('none → ₹140')); await field('You sell at').scrollIntoViewIfNeeded(); await p.getByText('Price history').scrollIntoViewIfNeeded(); await fits('deal with history'); await shot('deal-history');
  await close(); await restart(); await tab('Supply'); await row('Shree Supplier'); ok('kept after a restart', await sees('₹145 → ₹142'));
});

await part('whole deal as trader', async () => {
  await phone(stocked); await toBooking(); await openDeal();
  await twice('Ask supplier for a sample'); ok('one sample asked for', (await book()).samples.length === 1);
  await restart(); await openDeal(); await tap('I have the sample'); await sleep(500);
  await type('Courier details', 'DTDC 55'); await tap('Sample sent to buyer'); await sleep(500); ok('sent', (await status()) === 'samplesent');
  await type('Feedback', 'Good swell'); await tap('Approve'); await sleep(500); ok('approved', (await status()) === 'approved');
  ok('no quote is offered where nobody could receive it', !(await button('Send a price quote').count()));
  ok('selling price is compulsory', await grey('Lock the deal')); await type('You sell at', '530');
  for (const v of ['', '0']) { await type('You buy at', v); ok(`buying price "${v}" refused`, await grey('Lock the deal')); }
  await type('You buy at', '500'); await tap('Change GST and payment terms'); await fits('terms'); await type('GST on goods', '101'); await tap('Lock the deal'); await sleep(500); ok('GST above 100 refused', (await status()) === 'approved'); await type('GST on goods', '5');
  await p.getByRole('button', { name: 'Other', exact: true }).first().click(); await sleep(200); ok('other terms need days', await grey('Lock the deal')); await type('Days after delivery', '181'); ok('181 days refused', await grey('Lock the deal')); await type('Days after delivery', '45'); ok('45 days fine', !(await grey('Lock the deal')));
  await p.getByRole('button', { name: 'Advance', exact: true }).first().click(); await sleep(150);
  await type('You sell at', '490'); ok('warns about a loss', await sees('You lose')); await type('You sell at', '530'); ok('earning shown', await sees('2,40,000'));
  await twice('Lock the deal'); await sleep(400); let d = (await deals()).at(-1).deal; ok('booked once', (await deals()).filter((m) => m.status === 'booked').length === 1 && d.payments.length === 0, JSON.stringify(d));
  await restart(); await openDeal('Locked'); await fits('deal');
  ok('8 tons at 500 and 530 with 5% GST: 44,52,000 in, 42,00,000 out, 2,40,000 earned', await sees('₹44,52,000') && await sees('₹42,00,000') && await sees('₹2,40,000'), (await words()).slice(-900));
  ok('warns that the advance is unpaid', await sees("hasn't paid in full"));
  await tap('Money received'); await fits('payment'); await type('Amount', '4452001'); ok('over the total refused', await grey('Save')); await type('Amount', '0'); ok('zero refused', await grey('Save')); await type('Amount', ''); ok('empty refused', await grey('Save'));
  await type('Amount', '1000000.55'); await choose('Yesterday').catch(() => p.getByText('Yesterday', { exact: true }).last().click()); await type('Bank reference', 'UTR 1'); await twice('Save');
  d = (await deals()).at(-1).deal; ok('two quick taps save one payment', d.payments.length === 1 && d.payments[0].amount === 1000000.55, JSON.stringify(d.payments));
  await tap('Money paid'); await type('Amount', '2000000'); ok('warns before paying ahead of the buyer', await button('Save anyway').count() === 1); await tap('Back');
  await tap('Money paid'); await type('Amount', '900000'); await tap('Save'); await sleep(600);
  await p.getByLabel(/^Paid /).last().click(); await sleep(200); await twice('Remove, entered by mistake'); ok('wrong payment removed', (await deals()).at(-1).deal.payments.length === 1);
  await tap('Money received'); ok('rest is filled in to the paisa', (await valueOf('Amount')) === '3451999.45', await valueOf('Amount')); await tap('Save'); await sleep(600);
  await type('Transport details', 'GJ02 AB 1234'); await twice('Goods dispatched'); await sleep(300); await tap('Goods delivered').catch(() => {}); await sleep(600);
  d = (await deals()).at(-1).deal; ok('dispatched and delivered', !!d.dispatchedOn && !!d.deliveredOn && d.transport === 'GJ02 AB 1234', JSON.stringify(d));
  ok('no cancel once money has moved', !(await button('Cancel match').count()));
  await tap('Money paid'); await tap('Save'); await sleep(700);
  d = (await deals()).at(-1).deal; ok('finished', d.stage === 'closed' || (await sees('You earned')), d.stage);
  await restart(); await tab('Deals'); await p.getByText('Finished', { exact: true }).last().click(); await sleep(300); ok('under finished after a restart', await sees(buyerName)); await fits('finished');
  await tab('Home'); await p.getByLabel('See your money').click(); await sleep(400); await fits('money'); await close();
  await tab('Parties'); await row('Shree Supplier'); await fits('supplier account'); await close(); await fits('home after a deal');
});

await part('whole deal as broker', async () => {
  await phone(stocked); await tab('Home'); await tap('Your account'); await fits('account');
  await type('Your usual brokerage', '1.5'); await tap('Save my brokerage'); await sleep(500); await close();
  await toBooking(); await openDeal(); await tap('Change GST and payment terms'); await choose('Broker').catch(() => p.getByText('Broker', { exact: true }).last().click()); await sleep(200);
  ok('usual brokerage filled in on both sides', (await valueOf('From buyer')) === '1.5' && (await valueOf('From supplier')) === '1.5');
  await type('Deal price for both sides', '505'); await type('From buyer', '1'); await type('From supplier', '1'); await type('GST on your brokerage', '18'); await fits('broker booking');
  ok('earns one rupee from each side', await sees('16,000')); await tap('Lock the deal'); await sleep(700);
  const d = (await deals()).at(-1).deal; ok('booked as broker', d.mode === 'broker' && d.buyPricePerKg === 505 && d.sellPricePerKg === 505, JSON.stringify(d));
  await openDeal('Locked'); ok('8 tons at 505, ₹1 each side, 18% on brokerage', await sees('₹42,51,440') && await sees('₹42,32,560') && await sees('₹16,000'), (await words()).slice(-900));
  await tap('Cancel match'); await tap('Cancel match'); await sleep(600); ok('booked deal can be cancelled before anything moves', (await status()) === 'cancelled');
  ok('goods free again', (await lots()).every((l) => l.bookedKg === 0));
});

await part('lab certificate', async () => {
  const num = async (name, v) => { await p.getByRole('textbox', { name, exact: true }).fill(v, { timeout: 5000 }); await sleep(30); };
  await phone(stocked); await tab('Supply'); await p.getByText(/Shree Supplier/).last().click(); await sleep(400);
  const first = (await lots()).length; await tap('Add lab certificate'); await fits('certificate form');
  ok('nothing filled, nothing saved', await grey('Save the results'));
  await type('Batch number', 'GK/26-139'); await type('Test date', '20122026'); ok('slashes come by themselves', (await valueOf('Test date')) === '20/12/2026');
  ok('one result is compulsory', await grey('Save the results') && await sees('at least one result')); await num('Purity', '99.4'); ok('now it can be saved', !(await grey('Save the results')));
  await choose('Outside lab'); ok('a lab needs its name', await grey('Save the results')); await type('Laboratory name', 'Good Lab'); ok('lab named', !(await grey('Save the results')));
  await type('Made in', '122026'); await type('Expires', '11'); ok('half a month is refused', await grey('Save the results')); await type('Expires', '112025'); await tap('Save the results'); ok('expiry before making is refused', await sees('before the manufacturing month')); await type('Expires', '112029');
  await type('Test date', '31022026'); await tap('Save the results'); ok('31 February is refused', await sees('Enter the test date.')); await type('Test date', '01012099'); await tap('Save the results'); ok('a future test is refused', await sees("can't be in the future")); await type('Test date', '20122026');
  await num('Moisture', '12'); ok('over the limit is said at once', await sees('Outside the limit. Max 10%')); await num('Moisture', '.5'); ok('and goes away', !(await words()).includes('Outside the limit'));
  await tap('Lead (Pb): less than'); await num('Lead (Pb)', '5'); ok('less than 5 proves nothing', await sees("doesn't prove")); await num('Lead (Pb)', '3');
  await tap('Salmonella: Absent'); await tap('E. coli: Present'); await tap('Coliform: Absent'); await tap('Coliform: Absent');
  await type('Manufacturer', 'કેસર'); await tap('Save the results'); ok('Gujarati letters are explained', await sees('Use English letters')); await type('Manufacturer', 'Kesar\u2019s Mill');
  await twice('Save the results'); const c = (await lots()).find((l) => l.certificate)?.certificate;
  ok('saved as typed', JSON.stringify(c?.results) === JSON.stringify({ purity: '99.4', moisture: '0.5', lead: '<3', salmonella: 'pass', ecoli: 'fail' }) && c.testedBy === 'Good Lab' && c.manufacturer === "Kesar's Mill" && c.mfgMonth === '2026-12' && c.expMonth === '2029-11', JSON.stringify(c));
  ok('no extra lot', (await lots()).length === first); await fits('certificate'); ok('the failed test is shown', await sees('Not within the limits') && await sees('E. coli: Present'));
  ok('no sending without a heading', !(await button('Send the PDF').count())); await tap('Add your company heading'); await fits('heading form'); await type('Company name', ''); ok('a company is compulsory', await grey('Save heading')); await type('Company name', 'Our Trading Co'); await twice('Save heading');
  const send = async () => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), tap('Send the PDF')]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'latin1') }; };
  let f = await send(); ok('a PDF with a safe name', f.name === 'COA-GK-26-139.pdf' && f.text.startsWith('%PDF'), f.name); ok('our company, not the maker', f.text.includes('Our Trading Co') && !f.text.includes("Kesar's Mill") && f.text.includes('Available on request')); ok('the PDF admits the failure', f.text.includes('Not within the limits shown: E. coli')); ok('a real book has no sample stamp', !f.text.includes('SAMPLE ONLY'));
  await p.getByLabel("Show the manufacturer's name").last().click(); await sleep(150); f = await send(); ok('the maker when chosen', f.text.includes("Kesar's Mill"));
  if (process.env.SHOTS) { await p.screenshot({ path: `${process.env.SHOTS}/coa-ready.png` }); fs.writeFileSync(`${process.env.SHOTS}/coa.pdf`, f.text, 'latin1'); }
  await tap('Edit the results'); ok('editing starts from what is there', (await valueOf('Batch number')) === 'GK/26-139' && (await valueOf('Test date')) === '20/12/2026' && (await p.getByRole('textbox', { name: 'Lead (Pb)', exact: true }).inputValue()) === '3'); if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/coa-form.png` });
  await tap('E. coli: Absent'); await tap('Save the results'); await sleep(600); ok('corrected', !(await words()).includes('Not within the limits'));
  await tap('Back'); ok('back at the lot', await button('Edit this lot').count() === 1); await restart(); await tab('Supply'); await p.getByText(/Shree Supplier/).last().click(); await sleep(400); await tap('Lab certificate'); ok('kept after a restart', await sees('GK/26-139'));
  await tap('Remove this certificate'); await tap('Keep'); await tap('Remove this certificate'); await twice('Remove now'); ok('removed', (await lots()).every((l) => !l.certificate)); ok('can be added again', await button('Add lab certificate').count() === 1);
});

await part('certificate from a deal', async () => {
  const num = async (name, v) => { await p.getByRole('textbox', { name, exact: true }).fill(v, { timeout: 5000 }); await sleep(30); };
  await phone(stocked); await toBooking(); await openDeal(); await tap('Add lab certificate'); await type('Batch number', 'D1'); await type('Test date', '20122026'); await num('Purity', '98.5'); await tap('Save the results'); await sleep(600); ok('saved from the deal', (await lots()).some((l) => l.certificate?.batchNo === 'D1')); await tap('Back'); await sleep(300); ok('back at the deal', await button('Lab certificate').count() === 1);
});

await part('buyer rejects the sample', async () => {
  await phone(stocked); await toBooking(); await openDeal(); await tap('Ask supplier for a sample'); await sleep(500); await tap('I have the sample'); await sleep(500); await tap('Sample sent to buyer'); await sleep(500);
  await twice('Reject'); ok('rejected with no reason given', (await status()) === 'rejected'); await close(); await tab('Demand'); ok('demand still open', await sees(buyerName));
});

await part('rates', async () => {
  await phone(people); await tab('Home'); const desk = p.getByRole('button', { name: /rate/i }); await desk.last().click(); await sleep(500); await fits('rates');
  if (!(await sees('Who has answered', 600))) { await p.getByRole('button', { name: /rate/i }).last().click(); await sleep(500); }
  ok('rate desk opens', await sees('Who has answered')); ok('nothing to publish yet', await grey('Publish the rate'));
  for (const [i, n] of ['A', 'B', 'C', 'D', 'E'].entries()) {
    await tap('Add a rate contact'); ok('name is compulsory', await grey('Add contact')); await type('Name', `Trader ${n}`);
    if (i === 0) { await type('Mobile number', '98'); ok('half a number refused', await grey('Add contact')); await type('Mobile number', ''); }
    await twice('Add contact'); await p.getByRole('button', { name: `Enter rates from Trader ${n}` }).click(); await sleep(200);
    ok('rates need one number', await grey('Save rates')); await type('Husk 98%', String(500 + i)).catch(async () => { await p.getByLabel(/98/).last().fill(String(500 + i)); }); await tap('Save rates'); await sleep(500);
    if (await button('Save rates').count()) { await p.getByRole('button', { name: `Enter rates from Trader ${n}` }).click(); await sleep(200); }
  }
  ok('five contacts, five rates', (await sees('from 5 sources', 1500)), (await words()).slice(-500)); await fits('rate desk');
  await tap('Add my own estimate'); ok('estimate needs purity and price', await grey('Add')); await tap('95%'); await type('Your estimate', '480'); await tap('Add'); await sleep(300); ok('marked as estimate', await sees('Shown as your estimate'));
  await twice('Publish the rate'); await sleep(400); await tab('Home'); await fits('home with a rate'); ok('rate on the home screen', await sees('Isabgol rate') && await sees('₹50')); await restart(); ok('rate kept', await sees('Isabgol rate'));
});

await part('backup and restore', async () => {
  await phone(stocked); const before = await book();
  const good = JSON.stringify({ format: 'harvest-and-co-book', version: 1, savedAt: new Date().toISOString(), book: before });
  const load = async (text) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), tap('Restore from a backup file')]); await c.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) }); await sleep(700); };
  await phone();
  for (const [name, text] of [['empty file', ''], ['a photo', '\u0089PNG'], ['half a file', good.slice(0, good.length / 2)], ['another app', '{"format":"x"}'], ['newer version', good.replace('"version":1', '"version":99')]]) { await load(text); ok(`${name} refused`, await button('Restore').count() === 0 && await button('Restore from a backup file').count() === 1); }
  await load(good); ok('says what is inside', await sees('parties: 2') || await sees('parties: 3')); await twice('Restore'); ok('opens', await sees('Add supply')); const after = await book();
  ok('all of it is back', JSON.stringify([after.people, after.offers, after.inquiries, after.matches]) === JSON.stringify([before.people, before.offers, before.inquiries, before.matches]));
  await p.evaluate(() => localStorage.setItem('harvest-book-v1', '{"cut')); await restart();
  ok('a damaged book is never replaced by an empty one', (await p.evaluate(() => localStorage.getItem('harvest-book-v1'))) === '{"cut'); ok('restore is still offered', await button('Restore from a backup file').count() === 1);
});

await part('small old phone', async () => {
  await phone(empty, { width: 320, height: 568 }); await tap('Add supply'); await type('Lead contact name', 'Rameshbhai Patel Trading and Sons of Sidhpur'); await tap('98%'); await type('Asking price', '500'); await tap('Add supply'); await sleep(700); await tab('Supply'); await fits('unnamed at 320'); await row('Rameshbhai Patel'); await fits('unnamed lot at 320'); await tap('Add a new supplier'); await fits('new party at 320'); await p.context().close();
  await phone(stocked, { width: 320, height: 568 }); await toBooking();
  for (const t of ['Home', 'Supply', 'Demand', 'Deals', 'Parties']) { await tab(t); await fits(`${t} at 320`); }
  await tab('Home'); await tap('Add supply'); await fits('supply form at 320'); await tap('Shree Supplier'); await tap('98%'); await type('Asking price', '500'); await tap('Add supply'); await sleep(600); ok('can still save', (await lots()).length === 3);
  await openDeal(); await type('You sell at', '99999.99'); await tap('Change GST and payment terms'); await fits('booking at 320');
});

await part('sample book, all four people', async () => {
  for (const who of ['Broker (you)', 'Supplier', 'Buyer', 'New user']) {
    await phone(); await p.getByText(who, { exact: true }).last().click(); await sleep(1200); await fits(`sample ${who}`);
    const tabs = (await p.getByRole('tab').allInnerTexts()).map((t) => t.split('\n').at(-1)).filter((t) => ['Home', 'Supply', 'Demand', 'Deals', 'Parties', 'Samples', 'Sales', 'Inquiries', 'Lots'].includes(t));
    for (const t of tabs) { await tab(t).catch(() => {}); await fits(`${who} ${t}`); }
    const text = await words();
    if (who === 'Supplier') ok('a supplier never sees a buyer', !/Sarita|Malabar/.test(text));
    if (who === 'Buyer') ok('a buyer never sees a supplier', !/Kesar/.test(text));
    ok(`${who}: own book untouched`, !(await p.evaluate(() => localStorage.getItem('harvest-book-v1'))));
    if (who !== 'New user') await p.context().close();
  }
});

await browser.close(); server.close();
console.log(`\nSCREENS: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log('  ' + f);
process.exit(failures.length ? 1 : 0);
