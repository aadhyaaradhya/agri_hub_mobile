import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, type PriceChange } from '../api';
import { day, indiaDate, rupees } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { buzz, T, useOnEdit } from '../ui/basics';

/** Runs a sheet's action: busy state, error text, buzz, then closes the sheet if asked to. */
export function useAction(close?: () => void) {
  const { act } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useOnEdit(() => setError(null));
  // The button only turns off on the next frame, so a quick double tap needs stopping here.
  const running = useRef(false);
  const run = async (name: string, work: () => Promise<unknown>, done: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    setError(null);
    try { await act(work, done); buzz(); if (close) close(); else setBusy(null); } catch (e) { setError((e as Error).message); setBusy(null); } finally { running.current = false; }
  };
  return { busy, error, run };
}

export const decimalText = (t: string, digits: number) => {
  const [whole, ...rest] = t.replace(/[^\d.]/g, '').split('.');
  return rest.length ? `${whole}.${rest.join('').slice(0, digits)}` : whole;
};

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <T size={16} tone={color.inkSoft}>{label}</T>
      <T size={17} weight="medium" style={{ flex: 1, textAlign: 'right' }}>{value}</T>
    </View>
  );
}

const priceNames: Record<string, string> = { askingPricePerKg: 'Supplier asks', negotiatedPricePerKg: 'Negotiated price', buyerPricePerKg: 'Buyer offers', buyPricePerKg: 'You buy at', sellPricePerKg: 'You sell at', 'quote.pricePerKg': 'Your quote' };

/** How the prices of these records moved, newest first. Shows nothing until a price has changed. */
export function PriceHistory({ ids }: { ids: string[] }) {
  // The lists are new after every action, which is when a price may have moved.
  const { offers, inquiries, matches } = useSession();
  const [changes, setChanges] = useState<PriceChange[]>([]);
  useEffect(() => {
    let here = true;
    Promise.all(ids.map((id) => api.priceHistory(id))).then((all) => { if (here) setChanges(all.flat().filter((c) => priceNames[c.field]).sort((a, b) => b.at.localeCompare(a.at))); }).catch(() => {});
    return () => { here = false; };
  }, [ids.join(), offers, inquiries, matches]);
  if (!changes.length) return null;
  const price = (p: number | null) => (p === null ? 'none' : rupees(p));
  return (
    <View>
      <T size={20} weight="bold">Price history</T>
      {changes.map((c, i) => <Fact key={i} label={`${day(indiaDate((Date.now() - Date.parse(c.at)) / 86_400_000))}, ${priceNames[c.field].toLowerCase()}`} value={`${price(c.from)} → ${price(c.to)}`} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  fact: { flexDirection: 'row', alignItems: 'baseline', gap: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: color.line },
});
