import type { Certificate, Grade, Letterhead } from './api/types';

/**
 * The certificate of analysis: which tests are on it, their limits, and how a result is judged.
 * The list follows the certificate Nehal chose as the format (psyllium husk). api/Certificates.cs knows the same keys.
 */
export type Test = { key: string; name: string; limit: string; method?: string }
  & ({ kind: 'max' | 'min'; value: number | 'purity'; unit: string } | { kind: 'words'; good: string; bad: string });
const max = (key: string, name: string, value: number, unit: string): Test => ({ key, name, kind: 'max', value, unit, limit: `Max ${number(String(value))}${space(unit)}` });
const words = (key: string, name: string, limit: string, good: string, bad: string, method?: string): Test => ({ key, name, kind: 'words', limit, good, bad, method });

export const groups: { title: string; tests: Test[] }[] = [
  { title: 'Physical and chemical', tests: [
    words('appearance', 'Appearance', 'Pale buff coloured husk, odour not marked', 'Passes', 'Does not pass', 'Visual'),
    words('identification', 'Identification (microscope)', 'A: in cresol, polygonal prismatic cells with 4 to 6 straight or slightly wavy walls. B: in alcohol then water, mucilage of the outer epidermal cells swells rapidly and dissolves', 'Passes', 'Does not pass'),
    { key: 'purity', name: 'Purity', kind: 'min', value: 'purity', unit: '%', limit: '' },
    max('totalAsh', 'Total ash', 4, '%'), max('acidAsh', 'Acid insoluble ash', 1, '%'), max('moisture', 'Moisture', 10, '%'), max('extraneous', 'Light extraneous matter', 1, '%'),
    { key: 'swell', name: 'Swell volume', kind: 'min', value: 40, unit: 'ml/g', limit: 'Min 40 ml/g' },
    words('smell', 'Foreign smell or taste', 'None', 'None', 'Found'),
    words('foreign', 'Foreign bodies (stones, glass, metals)', 'None', 'None', 'Found'),
    max('insects', 'Insect fragments including mites', 100, 'per 25 g'),
    words('eggs', 'Eggs, larvae or whole insects', 'Absent', 'Absent', 'Present'),
  ] },
  { title: 'Microbial', tests: [
    max('plateCount', 'Total aerobic plate count', 50_000, 'CFU/g'), max('yeastMould', 'Total yeast and mould count', 1000, 'CFU/g'),
    words('ecoli', 'E. coli', 'Absent in 1 g', 'Absent', 'Present'), words('salmonella', 'Salmonella', 'Absent in 25 g', 'Absent', 'Present'), words('coliform', 'Coliform', 'Absent', 'Absent', 'Present'),
  ] },
  { title: 'Heavy metals', tests: [max('lead', 'Lead (Pb)', 3, 'ppm'), max('arsenic', 'Arsenic (As)', 2, 'ppm'), max('cadmium', 'Cadmium (Cd)', 0.5, 'ppm'), max('mercury', 'Mercury (Hg)', 0.1, 'ppm')] },
  { title: 'Mycotoxins', tests: [words('aflatoxinB1', 'Aflatoxin B1', 'Not detectable', 'Not detected', 'Detected'), words('aflatoxins', 'Aflatoxins B1, B2, G1, G2', 'Not detectable', 'Not detected', 'Detected')] },
];
export const tests = groups.flatMap((g) => g.tests);

function space(unit: string) { return unit === '%' ? '%' : ` ${unit}`; }
function number(text: string) { const [whole, part] = text.split('.'); return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (part === undefined ? '' : `.${part}`); }

export const limitOf = (t: Test, grade: Grade) => (t.kind !== 'words' && t.value === 'purity' ? `Min ${grade.purity ?? ''}%` : t.limit);
export const resultOf = (t: Test, value: string | undefined) => (!value ? 'Not tested'
  : t.kind === 'words' ? (value === 'pass' ? t.good : t.bad) : `${value.startsWith('<') ? 'Less than ' : ''}${number(value.replace('<', ''))}${space(t.unit)}`);

/** 'unclear' is a "less than" figure above the limit: it proves nothing either way. */
export type Verdict = 'none' | 'in' | 'out' | 'unclear';
export function judge(t: Test, value: string | undefined, grade: Grade): Verdict {
  if (!value) return 'none';
  if (t.kind === 'words') return value === 'pass' ? 'in' : 'out';
  const limit = t.value === 'purity' ? grade.purity ?? 0 : t.value, n = Number(value.replace('<', ''));
  if (t.kind === 'min') return n >= limit ? 'in' : 'out';
  return n <= limit ? 'in' : value.startsWith('<') ? 'unclear' : 'out';
}
export function summary(c: Certificate, grade: Grade) {
  const all = tests.map((test) => ({ test, verdict: judge(test, c.results[test.key], grade) }));
  const of = (v: Verdict) => all.filter((x) => x.verdict === v).map((x) => x.test);
  return { within: of('in'), outside: of('out'), unclear: of('unclear'), missing: of('none') };
}

/** Phones like to type curly quotes, long dashes and accents. The certificate uses plain English letters. */
export const plain = (t: string) => t.normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200d\ufeff]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();

// ---------- The PDF ----------

const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const widthOf = (text: string, size: number, bold: boolean) => { let sum = 0; for (let i = 0; i < text.length; i++) sum += (bold ? BOLD : HELV)[text.charCodeAt(i) - 32] ?? 556; return (sum * size) / 1000; };
/** Breaks between words, and inside a word that is wider than the space. */
export function wrap(text: string, width: number, size: number, bold = false): string[] {
  const lines: string[] = []; let line = '';
  for (let word of text.split(' ')) {
    if (line && widthOf(`${line} ${word}`, size, bold) <= width) { line += ` ${word}`; continue; }
    if (line) lines.push(line);
    while (widthOf(word, size, bold) > width) { let n = word.length; while (n > 1 && widthOf(word.slice(0, n), size, bold) > width) n--; lines.push(word.slice(0, n)); word = word.slice(n); }
    line = word;
  }
  return [...lines, line];
}

const PEACOCK = '0.024 0.255 0.290', INK = '0.043 0.169 0.192', SOFT = '0.306 0.420 0.439', LINE = '0.55 0.66 0.67', TINT = '0.918 0.945 0.941', RED = '0.702 0.149 0.118', WHITE = '1 1 1';
const L = 40, R = 555, TOP = 842, FLOOR = 62;
const dmy = (iso: string) => iso.split('-').reverse().join('/');

export type Print = { certificate: Certificate; grade: Grade; head: Letterhead; /** False keeps the manufacturer's name off the page. */ showMaker: boolean; sample: boolean; issuedOn: string };
/** Plain text is enough: every character is an English letter, so one character is one byte. */
export function certificatePdf({ certificate: c, grade, head, showMaker, sample, issuedOn }: Print): string {
  const pages: string[][] = []; let page: string[] = [], y = 0;
  const put = (text: string, x: number, at: number, size: number, bold = false, tone = INK) => page.push(`BT /F${bold ? 2 : 1} ${size} Tf ${tone} rg ${x.toFixed(1)} ${at.toFixed(1)} Td (${text.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&')}) Tj ET`);
  const box = (x: number, at: number, w: number, h: number, fill?: string) => page.push(fill ? `${fill} rg ${x} ${at.toFixed(1)} ${w} ${h.toFixed(1)} re f` : `0.6 w ${LINE} RG ${x} ${at.toFixed(1)} ${w} ${h.toFixed(1)} re S`);
  const newPage = () => {
    page = []; pages.push(page);
    const name = wrap(head.company, 480, 18, true), more = [head.address, [head.phone && `Phone ${head.phone}`, head.email, head.gstin && `GSTIN ${head.gstin}`].filter(Boolean).join('   ')].filter(Boolean).flatMap((t) => wrap(t, 480, 9));
    const h = 26 + name.length * 21 + more.length * 12;
    box(0, TOP - h, 595, h, PEACOCK);
    let at = TOP - 31; for (const t of name) { put(t, L, at, 18, true, WHITE); at -= 21; } at += 5; for (const t of more) { put(t, L, at, 9, false, WHITE); at -= 12; }
    y = TOP - h - 30;
    if (sample) { put('SAMPLE ONLY. INVENTED DATA, NOT A REAL CERTIFICATE.', L, y + 6, 10, true, RED); y -= 14; }
  };
  const need = (h: number) => { if (y - h < FLOOR) newPage(); };
  /** One line of a table: text, where it starts, how wide, bold, colour. */
  const row = (cells: { text: string; w: number; bold?: boolean; tone?: string }[], fill?: string) => {
    const lines = cells.map((x) => wrap(x.text, x.w - 10, 9, x.bold)), h = Math.max(...lines.map((l) => l.length)) * 11 + 6;
    need(h);
    let x = L;
    cells.forEach((cell, i) => { if (fill) box(x, y - h, cell.w, h, fill); box(x, y - h, cell.w, h); lines[i].forEach((t, n) => put(t, x + 5, y - 12 - n * 11, 9, cell.bold, cell.tone)); x += cell.w; });
    y -= h;
  };
  const paragraph = (text: string, bold = false, tone = INK) => { for (const t of wrap(text, R - L, 9.5, bold)) { need(13); put(t, L, y - 10, 9.5, bold, tone); y -= 13; } y -= 6; };

  newPage();
  put('Certificate of analysis', (595 - widthOf('Certificate of analysis', 17, true)) / 2, y, 17, true, PEACOCK); y -= 18;
  const tester = c.testedBy ?? (showMaker ? `${c.manufacturer} (own laboratory)` : "Manufacturer's own laboratory");
  const facts: [string, string, string, string][] = [
    ['Product name', `Psyllium Husk ${grade.purity}%`, 'Batch no.', c.batchNo],
    ['Botanical name', 'Plantago ovata', 'Mfg month', c.mfgMonth ? dmy(c.mfgMonth) : 'Not stated'],
    ['Manufacturer', showMaker ? c.manufacturer : 'Available on request', 'Exp. month', c.expMonth ? dmy(c.expMonth) : 'Not stated'],
    ['Country of origin', 'India', 'Batch size', `${number(String(c.batchKg))} kg`],
    ['Tested by', tester, 'Test date', dmy(c.testedOn)],
    ['Test report no.', c.reportNo ?? 'Not stated', 'Date of issue', dmy(issuedOn)],
  ];
  for (const [a, b, d, e] of facts) row([{ text: a, w: 95, bold: true }, { text: b, w: 220 }, { text: d, w: 80, bold: true }, { text: e, w: 120 }]);
  y -= 12;
  const W = [150, 70, 175, 120];
  const heading = () => row(['Parameter', 'Method', 'Limit', 'Result'].map((text, i) => ({ text, w: W[i], bold: true })), TINT);
  heading();
  for (const g of groups) {
    if (y - 60 < FLOOR) { newPage(); heading(); }
    row([{ text: g.title, w: R - L, bold: true }], TINT);
    for (const t of g.tests) {
      const v = judge(t, c.results[t.key], grade), limit = limitOf(t, grade);
      if (y - wrap(limit, W[2] - 10, 9).length * 11 - 20 < FLOOR) { newPage(); heading(); }
      row([{ text: t.name, w: W[0] }, { text: t.method ?? c.method, w: W[1] }, { text: limit, w: W[2] },
        { text: resultOf(t, c.results[t.key]) + (v === 'out' ? ' (outside limit)' : v === 'unclear' ? ' (not shown to be within limit)' : ''), w: W[3], bold: v === 'out' || v === 'unclear', tone: v === 'out' || v === 'unclear' ? RED : v === 'none' ? SOFT : INK }]);
    }
  }
  y -= 12;
  need(150);
  paragraph('Storage condition: store in tightly sealed containers in a cool, dry area. Protect from insect infestation and excess moisture.');
  const s = summary(c, grade), bad = s.outside.length + s.unclear.length;
  if (bad) paragraph(`Not within the limits shown: ${[...s.outside, ...s.unclear].map((t) => t.name).join(', ')}.`, true, RED);
  else paragraph(s.missing.length ? 'Every test that was carried out is within the limits shown. Tests marked "Not tested" have no result.' : 'All results are within the limits shown.', true);
  paragraph(`The results are taken from the test report of the batch named above, tested by ${c.testedBy ?? 'the manufacturer'}. They describe the sample that was tested. The original report is available on request.`);
  y -= 34;
  page.push(`0.6 w ${LINE} RG ${L} ${y.toFixed(1)} m ${L + 190} ${y.toFixed(1)} l S`);
  for (const t of wrap(`For ${head.company}`, R - L, 9.5, true)) { put(t, L, y - 13, 9.5, true); y -= 13; }
  put('Authorised signature', L, y - 13, 9, false, SOFT);

  pages.forEach((p, i) => { page = p; put(`Batch ${c.batchNo}`, L, 34, 8, false, SOFT); const t = `Page ${i + 1} of ${pages.length}`; put(t, R - widthOf(t, 8, false), 34, 8, false, SOFT); });

  // Object 1 is the catalog, 2 the page list, 3 and 4 the fonts, 5 the title, then two for each page.
  const text = (t: string) => t.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
    ...['Helvetica', 'Helvetica-Bold'].map((f) => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`), `<< /Title (Certificate of analysis ${text(c.batchNo)}) /Author (${text(head.company)}) >>`,
    ...pages.flatMap((p, i) => { const body = p.join('\n'); return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`]; })];
  let out = '%PDF-1.4\n'; const starts: number[] = [];
  objects.forEach((o, i) => { starts.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const table = out.length;
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}
