import { indiaDate } from '../format';
import type { Api, Audience, Grade, Language, Person, RateCard, RateLine, RateReport, RateSource } from './types';
import texts from './whatsapp.json';

/** Invented rates for the preview. The real rules are in api/Rates.cs. */
const words = texts.words as Record<string, Record<Language, string>>;
const plain = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
export const rateText = (l: RateLine, language: Language) => `${words[l.product][language]}${l.purity === null ? '' : ` ${l.purity}%`} ₹${plain(l.low)}${l.high > l.low ? `-${plain(l.high)}` : ''}${l.sources ? '' : ` (${words.estimate[language]})`}`;

const grades: [Grade, number][] = [
  [{ product: 'husk', purity: 98, mesh: null }, 508], [{ product: 'husk', purity: 95, mesh: null }, 489], [{ product: 'husk', purity: 85, mesh: null }, 431],
  [{ product: 'powder', purity: 95, mesh: null }, 528], [{ product: 'seed', purity: null, mesh: null }, 138],
];
type Stored = RateCard & { audience: Audience };
const cards: Stored[] = [];
for (let back = 88; back >= 1; back--) {
  const date = indiaDate(back);
  if (new Date(date).getUTCDay() === 0) continue; // no rate on Sundays
  const t = 88 - back;
  cards.unshift({
    date, publishedAt: `${date}T05:30:00Z`, audience: 'everyone',
    lines: grades.map(([g, base], i) => {
      const middle = Math.round(base * (1 + 0.025 * Math.sin(t / 13 + i / 5) + 0.007 * Math.sin(t / 2.3 + i) + 0.0004 * t));
      const spread = Math.max(1, Math.round(middle * (0.009 + 0.004 * Math.sin(t / 5 + i))));
      return { product: g.product, purity: g.purity, middle, low: middle - spread, high: middle + spread, sources: g.product === 'husk' ? 5 : 3 };
    }),
  });
}
const sources: RateSource[] = [
  { id: 'r1', name: 'Asha, Unjha mill', phone: '9700000001', whatsApp: true, language: 'gu' }, { id: 'r2', name: 'Bharatbhai', phone: '9700000002', whatsApp: true, language: 'gu' },
  { id: 'r3', name: 'Chetan, Sidhpur', phone: '9700000003', whatsApp: true, language: 'gu' }, { id: 'r4', name: 'Devji, by phone', phone: null, whatsApp: false, language: 'gu' },
];
const last = (product: string, purity: number | null) => cards[0].lines.find((l) => l.product === product && l.purity === purity)!.middle;
let nextReport = 10;
type Dated = RateReport & { on?: string };
const report = (sourceId: string, purity: number, pricePerKg: number, counted = true): Dated => ({ on: indiaDate(), id: `rr${nextReport++}`, sourceId, product: 'husk', purity, pricePerKg, counted });
let reports: Dated[] = [
  report('r1', 98, last('husk', 98) + 4), report('r1', 95, last('husk', 95) + 2), report('r2', 98, last('husk', 98) - 3), report('r2', 95, last('husk', 95) + 5), report('r3', 98, (last('husk', 98) + 2) * 10, false),
];

/** For keeping them on the phone. */
export const takeRates = () => ({ cards, sources, reports, nextReport });
export function putRates(kept: ReturnType<typeof takeRates>) {
  cards.splice(0, cards.length, ...kept.cards);
  sources.splice(0, sources.length, ...kept.sources);
  ({ reports, nextReport } = kept);
}

/** Yesterday's answers are not today's rate. */
const todaysReports = () => reports.filter((r) => (r.on ?? indiaDate()) === indiaDate());

function lines(): RateLine[] {
  const groups = new Map<string, RateReport[]>();
  for (const r of todaysReports()) if (r.counted) groups.set(`${r.product} ${r.purity}`, [...(groups.get(`${r.product} ${r.purity}`) ?? []), r]);
  return [...groups.values()].map((g) => {
    const p = g.map((r) => r.pricePerKg).sort((a, b) => a - b);
    const m = p.length >> 1;
    return { product: g[0].product, purity: g[0].purity, low: p[0], high: p[p.length - 1], middle: p.length % 2 ? p[m] : Math.round((p[m - 1] + p[m]) * 50) / 100, sources: g.length };
  }).sort((a, b) => (b.purity ?? 0) - (a.purity ?? 0));
}

type Help = {
  wait: <T>(value: T) => Promise<T>; canSee: (a: Audience) => boolean; ask: (s: RateSource) => void;
  subscribers: () => Person[]; send: (p: Person, date: string, line: (l: Language) => string) => void;
};
type RateApi = Pick<Api, 'rates' | 'rateDesk' | 'addRateSource' | 'removeRateSource' | 'reportRates' | 'confirmReport' | 'removeReport' | 'askForRates' | 'publishRates'>;

export function demoRates({ wait, canSee, ask, subscribers, send }: Help): RateApi {
  const asked = new Set<string>();
  const todays = () => cards.find((c) => c.date === indiaDate());
  return {
    rates: () => wait(cards.filter((c) => canSee(c.audience))),
    rateDesk: () => wait({ today: indiaDate(), sourcesNeeded: 3, sources: [...sources], reports: todaysReports(), ready: lines().filter((l) => l.sources >= 3), tooFew: lines().filter((l) => l.sources < 3), published: !!todays(), audience: todays()?.audience ?? null, subscribers: subscribers().length }),
    async addRateSource(body) { sources.push({ ...body, phone: body.phone || null, id: `r${nextReport++}` }); await wait(null); },
    async removeRateSource(id) { sources.splice(sources.findIndex((x) => x.id === id), 1); reports = reports.filter((r) => r.sourceId !== id); await wait(null); },
    async reportRates(sourceId, rates) {
      for (const { grade: g, pricePerKg } of rates) {
        reports = todaysReports().filter((r) => !(r.sourceId === sourceId && r.product === g.product && r.purity === g.purity));
        const usual = cards.find((c) => c.date < indiaDate())?.lines.find((l) => l.product === g.product && l.purity === g.purity)?.middle;
        reports.push({ on: indiaDate(), id: `rr${nextReport++}`, sourceId, product: g.product, purity: g.purity, pricePerKg, counted: !usual || Math.abs(pricePerKg - usual) <= usual * 0.15 });
      }
      await wait(null);
    },
    async confirmReport(id) { reports = reports.map((r) => (r.id === id ? { ...r, counted: true } : r)); await wait(null); },
    async removeReport(id) { reports = reports.filter((r) => r.id !== id); await wait(null); },
    async askForRates() {
      const waiting = sources.filter((x) => x.whatsApp && !asked.has(x.id) && !todaysReports().some((r) => r.sourceId === x.id));
      waiting.forEach((x) => { asked.add(x.id); ask(x); });
      return wait({ asked: waiting.length });
    },
    async publishRates(estimates, audience) {
      const all = [...lines().filter((l) => l.sources >= 3), ...estimates.map(({ grade: g, pricePerKg: p }) => ({ product: g.product, purity: g.purity, low: p, middle: p, high: p, sources: 0 }))];
      if (all.length === 0) throw new Error('A rate needs 3 sources, or your own estimate.');
      const old = todays();
      if (old) cards.splice(cards.indexOf(old), 1);
      cards.unshift({ date: indiaDate(), lines: all, audience, publishedAt: new Date().toISOString() });
      if (!old) for (const p of subscribers()) if (audience === 'everyone' || (audience === 'suppliers' && p.role === 'supplier')) send(p, indiaDate().slice(8) + '/' + indiaDate().slice(5, 7), (l) => all.map((x) => rateText(x, l)).join(' | '));
      await wait(null);
    },
  };
}
