import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, demoAccounts, openOwnBook, openSample, ownBook, resetDemo, restoreBackup, startBook, type Backup } from '../api';
import { canKeepBook, pickBackup } from '../api/backupFile';
import { day, mobileDigits } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, T, useOnEdit } from '../ui/basics';

/** The first screen of the version without a server: the person's own book, or the sample. */
export function LocalStart() {
  const { setMe } = useSession();
  const [mine, setMine] = useState<{ name: string; company: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [step, setStep] = useState<'choose' | 'new'>('choose');
  const [form, setForm] = useState({ name: '', company: '', phone: '' });
  const [found, setFound] = useState<Backup | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useOnEdit(() => setError(null));

  useEffect(() => { ownBook().then(setMine).catch((e: Error) => setError(e.message)).finally(() => setChecked(true)); }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const enter = async () => setMe(await api.me());
  if (!checked) return null;

  if (found) return (
    <View style={{ gap: 14 }}>
      <T size={24} weight="bold">Restore this backup?</T>
      <T size={17}>{found.company}, saved on {day(found.savedAt)}. It holds parties: {found.people}, lots: {found.lots}, demands: {found.demands}, booked deals: {found.deals}.</T>
      {mine && <T size={17} tone={color.danger}>It replaces the book that is on this phone now.</T>}
      <ErrorText>{error}</ErrorText>
      <Button label={mine ? 'Replace and restore' : 'Restore'} busy={busy} onPress={() => run(async () => { await restoreBackup(found); await enter(); })} />
      <Press style={styles.link} disabled={busy} onPress={() => { setFound(null); setError(null); }}><T size={16} weight="medium" tone={color.peacock}>Back</T></Press>
    </View>
  );

  if (step === 'new') return (
    <View style={{ gap: 14 }}>
      <T size={24} weight="bold">Start your own book</T>
      <Field label="Your name" autoComplete="name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} maxLength={100} />
      <Field label="Company name" value={form.company} onChangeText={(company) => setForm({ ...form, company })} maxLength={100} />
      <Field label="Your mobile number" prefix="+91" keyboardType="phone-pad" maxLength={17} value={form.phone} onChangeText={(t) => setForm({ ...form, phone: mobileDigits(t) })} hint="Your data moves to this number when the server is ready" />
      <ErrorText>{error}</ErrorText>
      <Button label="Start with an empty book" busy={busy} disabled={!form.name.trim() || !form.company.trim() || form.phone.length !== 10}
        onPress={() => run(async () => { await startBook({ name: form.name.trim(), company: form.company.trim(), phone: form.phone }); await enter(); })} />
      <Press style={styles.link} disabled={busy} onPress={() => { setStep('choose'); setError(null); }}><T size={16} weight="medium" tone={color.peacock}>Back</T></Press>
    </View>
  );

  return (
    <View style={{ gap: 14 }}>
      {canKeepBook && (
        <>
          {mine
            ? <Button label={`Open ${mine.company}`} busy={busy} onPress={() => run(async () => { await openOwnBook(); await enter(); })} />
            : <Button label="Start my own book" busy={busy} disabled={!!error} onPress={() => setStep('new')} />}
          <Button label="Restore from a backup file" look="quiet" disabled={busy} onPress={() => run(async () => setFound(await pickBackup()))} />
          <T size={15} tone={color.inkSoft}>Your book is kept on this phone only. Uninstalling the app erases it, so send yourself a backup every day.</T>
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <T size={18} weight="bold" style={{ marginTop: 6 }}>{canKeepBook ? 'Or try it with sample data' : 'Try it with sample data'}</T>
      {!canKeepBook && <T size={15} tone={color.inkSoft}>For testing only. What you enter stays in this browser.</T>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {demoAccounts.map((a) => (
          <Press key={a.phone} disabled={busy} style={styles.chip} onPress={() => run(async () => { await openSample(); setMe(await api.verify(a.phone, (await api.requestOtp(a.phone)).devCode!)); })}>
            <T size={16} weight="medium" tone={color.peacock}>{a.label}</T>
          </Press>
        ))}
      </View>
      <Press disabled={busy} style={styles.link} onPress={() => { if (sure) run(async () => { await resetDemo(); setSure(false); }); else setSure(true); }}>
        <T size={15} weight="medium" tone={color.inkSoft}>{sure ? 'Tap again to erase your changes to the sample' : 'Start the sample again'}</T>
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: color.mist },
  link: { minHeight: 44, justifyContent: 'center' },
});
