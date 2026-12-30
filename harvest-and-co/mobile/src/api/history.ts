/**
 * Every value of a lot, demand, sample or match (with its quote, deal and payments) that was replaced, one line per
 * field. The record itself holds what is true now. Never shortened: how suppliers and buyers bargain is read from it
 * later. The server keeps the same in api/History.cs.
 */
export type Change = { at: string; kind: 'supply' | 'demand' | 'match' | 'sample'; id: string; field: string; from: unknown; to: unknown };

export const isPrice = (field: string) => /pricePerKg$/i.test(field);

/** Worked out from other records, so not something anyone changed. */
const derived = ['bookedKg', 'supplierCompany', 'supplierCity', 'buyerCompany', 'buyerCity'];
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Inside a part of the record the field is named "grade.purity" or "deal.deliveredOn". */
export function differences(from: unknown, to: unknown, field = ''): Pick<Change, 'field' | 'from' | 'to'>[] {
  const [a, b] = [from ?? null, to ?? null];
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  // A quote or deal that is new is written field by field too.
  if (!isObject(a ?? b) || !isObject(b ?? a)) return [{ field, from: a, to: b }];
  const [old, now] = [(a ?? {}) as Record<string, unknown>, (b ?? {}) as Record<string, unknown>];
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => field || !derived.includes(key))
    .flatMap((key) => differences(old[key], now[key], field ? `${field}.${key}` : key));
}
