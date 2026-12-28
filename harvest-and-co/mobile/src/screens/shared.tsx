import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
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

const styles = StyleSheet.create({
  fact: { flexDirection: 'row', alignItems: 'baseline', gap: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: color.line },
});
