import * as Sharing from 'expo-sharing';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { Linking, StyleSheet, Text, View, type TextStyle } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { captureRef } from 'react-native-view-shot';
import { api, isSample, type Audience, type Grade, type Language, type RateCard, type RateInput, type RateLine, type RateSource } from '../api';
import { rateText } from '../api/demoRates';
import words from '../api/whatsapp.json';
import { day, gradeText, indiaDate, rupees } from '../format';
import { useSession } from '../session';
import { color, font } from '../theme';
import { Button, ErrorText, Field, Press, Segments, T } from '../ui/basics';
import { Chip, GradePicker, gradeReady } from '../ui/grades';
import { RateChart, type Point } from '../ui/rateChart';
import { Empty } from '../ui/rows';
import { decimalText, useAction } from './shared';
import { languages } from './WhatsApp';

const order = ['husk', 'powder', 'seed', 'khakha'];
const key = (l: { product: string; purity: number | null }) => `${l.product} ${l.purity}`;
const range = (l: RateLine) => (l.high > l.low ? `${rupees(l.low)}-${rupees(l.high).slice(1)}` : rupees(l.low));
const when = (date: string) => (date === indiaDate() ? 'Today' : date === indiaDate(1) ? 'Yesterday' : day(date));

const title: Record<Language, string> = { gu: 'ઇસબગોલનો ભાવ', hi: 'ईसबगोल का भाव', en: 'Isabgol rate' };
const perKg: Record<Language, string> = { gu: 'પ્રતિ કિલો', hi: 'प्रति किलो', en: 'per kg' };
const months: Record<Language, string[]> = {
  gu: ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
const word = (w: string, l: Language) => (words.words as Record<string, Record<Language, string>>)[w][l];

/** The card people see and share. Only published figures ever reach it. */
export function Card({ card, before, language, by }: { card: RateCard; before?: RateCard; language: Language; by: string }) {
  const own = (bold: boolean): TextStyle => (language === 'gu' ? { fontFamily: bold ? 'AnekGujarati_800ExtraBold' : 'AnekGujarati_500Medium' } : { fontFamily: bold ? font.heavy : font.medium });
  return (
    <View style={styles.card}>
      <Text style={[own(true), { fontSize: 30, lineHeight: 40, color: color.white }]}>{title[language]}</Text>
      <Text style={[own(false), { fontSize: 17, lineHeight: 24, color: color.onPeacockSoft }]}>{Number(card.date.slice(8))} {months[language][Number(card.date.slice(5, 7)) - 1]} {card.date.slice(0, 4)}, {perKg[language]}</Text>
      <View style={{ marginTop: 12 }}>
        {card.lines.map((l) => {
          const old = before?.lines.find((b) => key(b) === key(l));
          const change = old ? Math.round((l.middle - old.middle) * 100) / 100 : 0;
          return (
            <View key={key(l)} style={styles.line}>
              <Text style={[own(false), { fontSize: 19, lineHeight: 27, color: color.white, flex: 1 }]}>{word(l.product, language)}{l.purity === null ? '' : ` ${l.purity}%`}{l.sources ? '' : ` (${word('estimate', language)})`}</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontFamily: font.heavy, fontSize: 24, lineHeight: 30, color: '#FFC44D' }}>{range(l)}</Text>
                {old && <Text style={{ fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.onPeacock }}>{change === 0 ? '=' : change > 0 ? `▲ ${rupees(change)}` : `▼ ${rupees(-change)}`}</Text>}
              </View>
            </View>
          );
        })}
      </View>
      <Text style={[own(false), { fontSize: 15, lineHeight: 22, color: color.onPeacockSoft, marginTop: 10 }]}>{by}{isSample() ? ' (sample, not real rates)' : ''}</Text>
    </View>
  );
}

function Share({ card, before, by }: { card: RateCard; before?: RateCard; by: string }) {
  const { me, notify } = useSession();
  const [language, setLanguage] = useState<Language>(me?.language ?? 'gu');
  const shot = useRef<ComponentRef<typeof View>>(null);
  const text = `*${title[language]}, ${day(card.date)}*\n${card.lines.map((l) => rateText(l, language)).join('\n')}\n${perKg[language]}\n${by}`;
  const asText = () => {
    if (isSample()) return notify('In the real app this opens WhatsApp');
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() => notify("Couldn't open WhatsApp"));
  };
  const asPicture = async () => {
    if (isSample()) return notify('In the real app this shares the card as a picture');
    try { await Sharing.shareAsync(await captureRef(shot, { format: 'png', quality: 1 }), { mimeType: 'image/png' }); }
    catch { notify("Couldn't share the picture. Try sending it as text."); }
  };
  return (
    <>
      <View ref={shot} collapsable={false}><Card card={card} before={before} language={language} by={by} /></View>
      <Segments value={language} onChange={setLanguage} options={languages} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Share picture" style={{ flex: 1 }} onPress={asPicture} />
        <Button look="quiet" label="Send as text" style={{ flex: 1 }} onPress={asText} />
      </View>
    </>
  );
}

const spans = [{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }];

export function RatesSheet() {
  const { rates, me } = useSession();
  const [chosen, setChosen] = useState<string | null>(null);
  const [span, setSpan] = useState('30');
  const card = rates[0];
  // A grade missing today still has a chart if it was published in the last two weeks.
  const grades = [...new Map(rates.slice(0, 12).reverse().flatMap((c) => c.lines).map((l) => [key(l), l])).values()].sort((a, b) => order.indexOf(a.product) - order.indexOf(b.product) || (b.purity ?? 0) - (a.purity ?? 0));
  const now = grades.find((l) => key(l) === chosen) ?? card?.lines[0];
  const points = useMemo<Point[]>(() => {
    if (!now) return [];
    return rates.filter((c) => c.date >= indiaDate(Number(span))).flatMap((c) => { const line = c.lines.find((l) => key(l) === key(now)); return line ? [{ date: c.date, line }] : []; }).reverse();
  }, [rates, now, span]);
  if (!card || !now) return <Empty title="No rate yet" body="The daily rate appears here once it is published." />;
  return (
    <>
      <Share card={card} before={rates[1]} by={me?.brokerName ?? me?.company ?? me?.name ?? ''} />
      <T size={22} weight="bold" style={{ marginTop: 6 }}>How it has moved</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{grades.map((l) => <Chip key={key(l)} label={gradeText(l)} on={key(l) === key(now)} onPress={() => setChosen(key(l))} />)}</View>
      <Segments value={span} onChange={setSpan} options={spans} />
      {points.length > 1 ? <RateChart key={key(now) + span} points={points} /> : <T size={16} tone={color.inkSoft}>The chart starts once there are two days of rates.</T>}
      {isSample() && <T size={15} tone={color.inkSoft}>Sample figures for the preview, not real market rates.</T>}
      <View>
        {[...points].reverse().slice(0, 7).map((p) => (
          <View key={p.date} style={styles.day}>
            <T size={16} style={{ flex: 1 }}>{when(p.date)}</T>
            <T size={16} tone={color.inkSoft}>{range(p.line)}</T>
            <T size={17} weight="semibold" style={{ width: 82, textAlign: 'right' }}>{rupees(p.line.middle)}</T>
          </View>
        ))}
      </View>
      <T size={15} tone={color.inkSoft}>The rate is the middle of what at least 3 traders and mills reported that day. An estimate is {me?.brokerName ?? 'your'}{me?.brokerName ? "'s" : ''} own view. Your price for a deal can differ.</T>
    </>
  );
}

// ---------- On the home screen ----------

export function RateTeaser({ onRates, onDesk }: { onRates: () => void; onDesk?: () => void }) {
  const { rates, desk } = useSession();
  const card = rates[0];
  const answered = desk ? new Set(desk.reports.map((r) => r.sourceId)).size : 0;
  if (!card && !desk) return null;
  return (
    <View style={styles.teaser}>
      {card && (
        <Press onPress={onRates} give={0.985} accessibilityLabel="See the isabgol rate" style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <T size={19} weight="bold">Isabgol rate</T>
            <T size={15} tone={color.inkSoft}>{when(card.date)}{isSample() ? ', sample' : ''}</T>
          </View>
          {card.lines.slice(0, 3).map((l) => {
            const old = rates[1]?.lines.find((b) => key(b) === key(l));
            const change = old ? Math.round((l.middle - old.middle) * 100) / 100 : 0;
            return (
              <View key={key(l)} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                <T size={17} style={{ flex: 1 }}>{gradeText(l)}</T>
                {change !== 0 && <T size={15} weight="medium" tone={color.inkSoft}>{change > 0 ? `▲ ${rupees(change)}` : `▼ ${rupees(-change)}`}</T>}
                <T size={19} weight="heavy">{range(l)}</T>
              </View>
            );
          })}
        </Press>
      )}
      {desk && onDesk && (desk.published
        ? <Button look="quiet" label="Correct today's rate" onPress={onDesk} />
        : <Button label={desk.sources.length ? `Prepare today's rate (${answered} of ${desk.sources.length})` : "Start a daily rate"} onPress={onDesk} />)}
    </View>
  );
}

// ---------- The broker's desk ----------

const audiences: { value: Audience; label: string }[] = [{ value: 'everyone', label: 'Everyone' }, { value: 'suppliers', label: 'Suppliers' }, { value: 'broker', label: 'Only me' }];
const audienceHint: Record<Audience, string> = {
  everyone: 'Buyers will also see the market range, so they can compare it with your quote.',
  suppliers: 'Buyers will not see it, in the app or on WhatsApp.',
  broker: 'Saved for your own charts. Nobody is told.',
};

export function RateDeskSheet({ close }: { close: () => void }) {
  const { desk, notify } = useSession();
  const { busy, error, run } = useAction();
  const publish = useAction(close);
  const [entering, setEntering] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [guessing, setGuessing] = useState(false);
  const [estimates, setEstimates] = useState<RateInput[]>([]);
  const [audience, setAudience] = useState<Audience>(desk?.audience ?? 'everyone');
  if (!desk) return null;
  const waiting = desk.sources.filter((x) => x.whatsApp && !desk.reports.some((r) => r.sourceId === x.id)).length;
  const kept = estimates.filter((e) => !desk.ready.some((l) => key(l) === key(e.grade)));
  const addEstimate = (e: RateInput) => { setEstimates([...estimates.filter((x) => key(x.grade) !== key(e.grade)), e]); setGuessing(false); };

  return (
    <>
      <View style={{ gap: 10 }}>
        <T size={20} weight="bold">Who has answered</T>
        {desk.sources.length === 0 && <T size={16} tone={color.inkSoft}>Add 5 or more traders and mills you trust. Only you see their names.</T>}
        {desk.sources.map((x) => {
          const mine = desk.reports.filter((r) => r.sourceId === x.id);
          return (
            <View key={x.id} style={styles.source}>
              <Press give={0.985} accessibilityLabel={`Enter rates from ${x.name}`} onPress={() => setEntering(entering === x.id ? null : x.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T size={17} weight="semibold" numberOfLines={1}>{x.name}</T>
                  <T size={15} tone={color.inkSoft}>{mine.length ? mine.map((r) => `${gradeText(r)} ${rupees(r.pricePerKg)}`).join(', ') : x.whatsApp ? 'No answer yet' : 'Call them, then enter it here'}</T>
                </View>
                <T size={16} weight="semibold" tone={color.peacock}>{entering === x.id ? 'Close' : mine.length ? 'Change' : 'Enter'}</T>
              </Press>
              {mine.filter((r) => !r.counted).map((r) => (
                <View key={r.id} style={styles.odd}>
                  <T size={16}>{gradeText(r)} at {rupees(r.pricePerKg)} is far from the usual rate, so it isn't counted yet.</T>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button look="danger" label="Remove" style={{ flex: 1 }} busy={busy === `x${r.id}`} disabled={!!busy} onPress={() => run(`x${r.id}`, () => api.removeReport(r.id), 'Removed')} />
                    <Button label="It's right" style={{ flex: 1 }} busy={busy === r.id} disabled={!!busy} onPress={() => run(r.id, () => api.confirmReport(r.id), 'Counted')} />
                  </View>
                </View>
              ))}
              {entering === x.id && <EnterRate source={x} />}
            </View>
          );
        })}
        <ErrorText>{error}</ErrorText>
        {waiting > 0 && <Button look="quiet" label={`Ask ${waiting} on WhatsApp`} busy={busy === 'ask'} disabled={!!busy} onPress={() => {
          let asked = 0;
          run('ask', async () => { ({ asked } = await api.askForRates()); }, 'Asked').then(() => { if (!asked) notify('They were already asked today'); });
        }} />}
        {adding ? <AddSource done={() => setAdding(false)} /> : <Button look="quiet" label="Add a rate contact" onPress={() => setAdding(true)} />}
        <T size={15} tone={color.inkSoft}>They are asked on WhatsApp at 9 every morning except Sunday, and can answer like this: 98 520, 95 505.</T>
      </View>

      <View style={{ gap: 10 }}>
        <T size={20} weight="bold">Rate to publish</T>
        {desk.ready.map((l) => <Ready key={key(l)} name={gradeText(l)} value={range(l)} detail={`Middle ${rupees(l.middle)}, from ${l.sources} sources`} />)}
        {kept.map((e) => <Ready key={key(e.grade)} name={gradeText(e.grade)} value={rupees(e.pricePerKg)} detail="Shown as your estimate" onRemove={() => setEstimates(estimates.filter((x) => x !== e))} />)}
        {desk.tooFew.filter((l) => !kept.some((e) => key(e.grade) === key(l))).map((l) => (
          <View key={key(l)} style={[styles.ready, { backgroundColor: color.mist }]}>
            <View style={{ flex: 1 }}>
              <T size={17} weight="semibold" tone={color.inkSoft}>{gradeText(l)}</T>
              <T size={15} tone={color.inkSoft}>{l.sources} of {desk.sourcesNeeded} sources, middle {rupees(l.middle)}</T>
            </View>
            <Press onPress={() => addEstimate({ grade: { product: l.product, purity: l.purity, mesh: null }, pricePerKg: l.middle })} style={styles.use}><T size={16} weight="semibold" tone={color.peacock}>Use as estimate</T></Press>
          </View>
        ))}
        {!desk.ready.length && !kept.length && <T size={16} tone={color.inkSoft}>A grade is ready when {desk.sourcesNeeded} sources have given it, so nobody can work out a single person's price.</T>}
        {guessing ? <Estimate onAdd={addEstimate} onBack={() => setGuessing(false)} /> : <Button look="quiet" label="Add my own estimate" onPress={() => setGuessing(true)} />}
      </View>

      <View style={{ gap: 10 }}>
        <T size={20} weight="bold">Who can see it</T>
        <Segments value={audience} onChange={setAudience} options={audiences} />
        <T size={16} tone={color.inkSoft}>{audienceHint[audience]}</T>
      </View>
      <ErrorText>{publish.error}</ErrorText>
      <Button label={desk.published ? 'Update the rate' : 'Publish the rate'} busy={!!publish.busy} disabled={!desk.ready.length && !kept.length}
        onPress={() => publish.run('publish', () => api.publishRates(kept, audience), desk.published ? 'Rate updated' : 'Rate published')} />
      <T size={15} tone={color.inkSoft}>{desk.published ? "Already sent on WhatsApp today, so this only changes the app." : audience === 'broker' ? '' : `Goes on WhatsApp to people who asked for the daily rate (${desk.subscribers} in all).`}</T>
    </>
  );
}

function Ready({ name, value, detail, onRemove }: { name: string; value: string; detail: string; onRemove?: () => void }) {
  return (
    <View style={styles.ready}>
      <View style={{ flex: 1 }}>
        <T size={17} weight="semibold">{name}</T>
        <T size={15} tone={color.inkSoft}>{detail}</T>
      </View>
      <T size={20} weight="heavy">{value}</T>
      {onRemove && <Press onPress={onRemove} style={styles.use}><T size={16} weight="medium" tone={color.danger}>Remove</T></Press>}
    </View>
  );
}

/** The usual grades in one go: fill in what was said and leave the rest empty. */
const usual: Grade[] = [
  { product: 'husk', purity: 99, mesh: null }, { product: 'husk', purity: 98, mesh: null }, { product: 'husk', purity: 95, mesh: null }, { product: 'husk', purity: 85, mesh: null },
  { product: 'powder', purity: 95, mesh: null }, { product: 'seed', purity: null, mesh: null },
];

function EnterRate({ source }: { source: RateSource }) {
  const { desk } = useSession();
  const { busy, error, run } = useAction();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries((desk?.reports ?? []).filter((r) => r.sourceId === source.id).map((r) => [key(r), String(r.pricePerKg)])));
  const rates = usual.filter((g) => Number(values[key(g)]) > 0).map((g) => ({ grade: g, pricePerKg: Number(values[key(g)]) }));
  return (
    <Animated.View entering={FadeIn.duration(180)} style={{ gap: 12, paddingBottom: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {usual.map((g) => <Field key={key(g)} label={gradeText(g)} prefix="₹" keyboardType="decimal-pad" value={values[key(g)] ?? ''} onChangeText={(t) => setValues({ ...values, [key(g)]: decimalText(t, 2) })} maxLength={8} style={{ width: '47%', flexGrow: 1 }} />)}
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label="Save rates" busy={!!busy} disabled={!rates.length} onPress={() => run('save', () => api.reportRates(source.id, rates), 'Rates saved')} />
      <Button look="danger" label="Remove this contact" disabled={!!busy} onPress={() => run('gone', () => api.removeRateSource(source.id), `${source.name} removed`)} />
    </Animated.View>
  );
}

function Estimate({ onAdd, onBack }: { onAdd: (e: RateInput) => void; onBack: () => void }) {
  const [grade, setGrade] = useState<Grade>({ product: 'husk', purity: null, mesh: null });
  const [price, setPrice] = useState('');
  return (
    <Animated.View entering={FadeIn.duration(180)} style={styles.panel}>
      <GradePicker value={grade} onChange={(g) => setGrade({ ...g, mesh: null })} wanted={false} noMesh tint={color.peacock} ink={color.white} />
      <Field label="Your estimate" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={price} onChangeText={(t) => setPrice(decimalText(t, 2))} maxLength={8} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button look="danger" label="Back" style={{ flex: 1 }} onPress={onBack} />
        <Button label="Add" style={{ flex: 1 }} disabled={!gradeReady(grade) || !Number(price)} onPress={() => onAdd({ grade, pricePerKg: Number(price) })} />
      </View>
    </Animated.View>
  );
}

function AddSource({ done }: { done: () => void }) {
  const { busy, error, run } = useAction(done);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState<Language>('gu');
  const [agreed, setAgreed] = useState(false);
  return (
    <Animated.View entering={FadeIn.duration(180)} style={styles.panel}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={100} />
      <Field label="Mobile number (optional)" prefix="+91" keyboardType="phone-pad" value={phone} onChangeText={(t) => setPhone(t.replace(/\D/g, ''))} maxLength={10} hint="Leave empty if you will call them yourself" />
      {phone.length === 10 && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Chip label={agreed ? 'They agreed to be asked on WhatsApp' : 'Tap if they agreed to be asked on WhatsApp'} on={agreed} onPress={() => setAgreed(!agreed)} /></View>
          {agreed && <Segments value={language} onChange={setLanguage} options={languages} />}
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button look="danger" label="Back" style={{ flex: 1 }} disabled={!!busy} onPress={done} />
        <Button label="Add contact" style={{ flex: 1 }} busy={!!busy} disabled={!name.trim() || (phone.length > 0 && phone.length !== 10)} onPress={() => run('add', () => api.addRateSource({ name, phone, whatsApp: agreed && phone.length === 10, language }), `${name.trim()} added`)} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.peacock, borderRadius: 24, padding: 20 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: color.peacockSoft },
  day: { flexDirection: 'row', alignItems: 'baseline', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line },
  teaser: { backgroundColor: color.white, borderRadius: 20, padding: 16, gap: 14 },
  source: { borderBottomWidth: 1, borderBottomColor: color.line, paddingVertical: 6, gap: 8 },
  odd: { backgroundColor: color.supplySoft, borderRadius: 14, padding: 12, gap: 10 },
  ready: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.goodSoft, borderRadius: 16, padding: 14 },
  use: { minHeight: 44, justifyContent: 'center' },
  panel: { backgroundColor: '#F2F7F6', borderRadius: 20, padding: 16, gap: 14 },
});
