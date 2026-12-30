import { useState } from 'react';
import { Switch, View } from 'react-native';
import { api, isSample, type Certificate, type Letterhead, type Offer } from '../api';
import { sharePdf } from '../api/pdfFile';
import { certificatePdf, groups, judge, limitOf, plain, resultOf, summary, tests, type Test } from '../coa';
import { gradeText, indiaDate, quantityText } from '../format';
import { useSession } from '../session';
import { brand, color } from '../theme';
import { Button, edited, ErrorText, Field, Segments, T } from '../ui/basics';
import { Chip } from '../ui/grades';
import { decimalText, Fact, useAction } from './shared';

const back2 = (iso: string | null | undefined) => (iso ?? '').split('-').reverse().join('/');
/** 20122026 becomes 20/12/2026 while typing. */
const slashes = (t: string, cuts: number[], most: number) => { const d = t.replace(/\D/g, '').slice(0, most); let out = ''; for (let i = 0; i < d.length; i++) out += (cuts.includes(i) ? '/' : '') + d[i]; return out; };
const iso = (t: string) => t.split('/').reverse().join('-');

/** The lab results of one lot, and the PDF made from them. Opened from the lot and from a deal. */
export function CertificateScreen({ offer: opened, back }: { offer: Offer; back: () => void }) {
  const { offers, me } = useSession();
  const offer = offers.find((o) => o.id === opened.id) ?? opened;
  const [at, setAt] = useState<'view' | 'edit' | 'heading'>('view');
  const c = offer.certificate;
  const leave = <Button look="quiet" label="Back" onPress={() => (at === 'view' || !c ? back() : setAt('view'))} />;
  if (!c || at === 'edit') return <><ResultsForm offer={offer} done={() => setAt('view')} />{leave}</>;
  if (at === 'heading') return <><HeadingForm done={() => setAt('view')} />{leave}</>;
  return <><Ready offer={offer} c={c} head={me?.letterhead ?? null} edit={() => setAt('edit')} heading={() => setAt('heading')} gone={back} />{leave}</>;
}

function Ready({ offer, c, head, edit, heading, gone }: { offer: Offer; c: Certificate; head: Letterhead | null; edit: () => void; heading: () => void; gone: () => void }) {
  const { notify } = useSession();
  const [showMaker, setShowMaker] = useState(false);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useAction(gone);
  const s = summary(c, offer.grade), bad = [...s.outside, ...s.unclear];
  const send = async () => {
    try { await sharePdf(certificatePdf({ certificate: c, grade: offer.grade, head: head!, showMaker, sample: isSample(), issuedOn: indiaDate() }), `COA ${c.batchNo}`); }
    catch { notify("Couldn't share the PDF. Try once more."); }
  };
  return (
    <>
      <View>
        <Fact label="Batch no." value={c.batchNo} />
        <Fact label="Manufacturer" value={c.manufacturer} />
        <Fact label="Tested by" value={c.testedBy ?? 'Manufacturer'} />
        <Fact label="Test date" value={back2(c.testedOn)} />
        <Fact label="Results" value={`${s.within.length} within limits${bad.length ? `, ${bad.length} not` : ''}${s.missing.length ? `, ${s.missing.length} not tested` : ''}`} />
      </View>
      {bad.length > 0 && (
        <View style={{ gap: 4 }}>
          <T size={18} weight="bold" tone={color.danger}>Not within the limits</T>
          {bad.map((t) => <T key={t.key} size={16}>{`${t.name}: ${resultOf(t, c.results[t.key])}. Limit: ${limitOf(t, offer.grade)}`}</T>)}
          <T size={15} tone={color.inkSoft}>The PDF shows this in red. Speak to the buyer before you send it.</T>
        </View>
      )}
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <T size={17} weight="medium" style={{ flex: 1 }}>Show the manufacturer's name</T>
          <Switch accessibilityLabel="Show the manufacturer's name" value={showMaker} onValueChange={setShowMaker} trackColor={{ true: color.peacock, false: color.line }} thumbColor={color.white} />
        </View>
        <T size={15} tone={color.inkSoft}>{showMaker ? 'The buyer sees who made it and could call them directly.' : `The PDF says "Available on request". The batch number${c.reportNo ? ', report number' : ''}${c.testedBy ? ' and laboratory' : ''} still show, so check that they don't give the supplier away.`}</T>
      </View>
      {head ? (
        <>
          <Fact label="Company at the top" value={head.company} />
          <Button label="Send the PDF" onPress={send} />
          <Button look="quiet" label="Change the company at the top" onPress={heading} />
        </>
      ) : <Button label="Add your company heading" onPress={heading} />}
      <Button look="quiet" label="Edit the results" onPress={edit} />
      <ErrorText>{error}</ErrorText>
      {sure ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button look="quiet" label="Keep" style={{ flex: 1 }} disabled={!!busy} onPress={() => setSure(false)} />
          <Button look="danger" label="Remove now" style={{ flex: 1 }} busy={!!busy} onPress={() => run('remove', () => api.setCertificate(offer.id, null), 'Certificate removed')} />
        </View>
      ) : <Button look="danger" label="Remove this certificate" onPress={() => setSure(true)} />}
    </>
  );
}

/** Whose name stands at the top. Kept for the next certificate. */
function HeadingForm({ done }: { done: () => void }) {
  const { me } = useSession();
  const { busy, error, run } = useAction(done);
  const [h, setH] = useState<Letterhead>(me?.letterhead ?? { company: me?.company ?? brand, address: me?.city ?? '', phone: me?.phone ? `+91 ${me.phone}` : '', email: '', gstin: me?.gstin ?? '' });
  const set = (part: Partial<Letterhead>) => setH({ ...h, ...part });
  return (
    <>
      <T size={16} tone={color.inkSoft}>This stands at the top of every certificate you send. Use a company you may sign for.</T>
      <Field label="Company name" value={h.company} onChangeText={(company) => set({ company })} maxLength={100} />
      <Field label="Address (optional)" value={h.address} onChangeText={(address) => set({ address })} maxLength={200} />
      <Field label="Phone (optional)" keyboardType="phone-pad" value={h.phone} onChangeText={(phone) => set({ phone })} maxLength={40} />
      <Field label="Email (optional)" keyboardType="email-address" autoCapitalize="none" value={h.email} onChangeText={(email) => set({ email })} maxLength={100} />
      <Field label="GST number (optional)" autoCapitalize="characters" value={h.gstin} onChangeText={(gstin) => set({ gstin })} maxLength={15} />
      <ErrorText>{error}</ErrorText>
      <Button label="Save heading" busy={!!busy} disabled={!h.company.trim()} onPress={() => run('save', () => api.setLetterhead({ company: plain(h.company), address: plain(h.address), phone: plain(h.phone), email: plain(h.email), gstin: plain(h.gstin).toUpperCase() }), 'Heading saved')} />
    </>
  );
}

function ResultsForm({ offer, done }: { offer: Offer; done: () => void }) {
  const old = offer.certificate;
  const { busy, error, run } = useAction(done);
  const [batchNo, setBatchNo] = useState(old?.batchNo ?? '');
  const [manufacturer, setManufacturer] = useState(old?.manufacturer ?? offer.supplierCompany ?? '');
  const [who, setWho] = useState<'maker' | 'lab'>(old?.testedBy ? 'lab' : 'maker');
  const [lab, setLab] = useState(old?.testedBy ?? '');
  const [reportNo, setReportNo] = useState(old?.reportNo ?? '');
  const [tested, setTested] = useState(back2(old?.testedOn));
  const [mfg, setMfg] = useState(back2(old?.mfgMonth));
  const [exp, setExp] = useState(back2(old?.expMonth));
  const [kg, setKg] = useState(String(old?.batchKg ?? offer.quantityKg));
  const [method, setMethod] = useState(old?.method ?? 'USP');
  const [results, setResults] = useState<Record<string, string>>(old?.results ?? {});
  const set = (key: string, value: string) => { edited(); setResults((r) => { const next = { ...r, [key]: value }; if (!value) delete next[key]; return next; }); };
  // "Less than" without its number yet is not a result.
  const filled = Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.replace(/\.$/, '').replace(/^(<?)\./, (_, less: string) => `${less}0.`)]).filter(([, v]) => v !== '' && v !== '<'));
  const missing = [!batchNo.trim() && 'batch number', !manufacturer.trim() && 'manufacturer', who === 'lab' && !lab.trim() && 'laboratory name', tested.length !== 10 && 'test date', mfg.length > 0 && mfg.length !== 7 && 'full manufacturing month', exp.length > 0 && exp.length !== 7 && 'full expiry month', !(Number(kg) > 0) && 'batch size', !method.trim() && 'test method', !Object.keys(filled).length && 'at least one result'].filter(Boolean);
  const save = () => run('save', () => api.setCertificate(offer.id, {
    batchNo: plain(batchNo), manufacturer: plain(manufacturer), testedBy: who === 'lab' ? plain(lab) : null, reportNo: plain(reportNo) || null, testedOn: iso(tested),
    mfgMonth: mfg ? iso(mfg) : null, expMonth: exp ? iso(exp) : null, batchKg: Number(kg), method: plain(method), results: filled,
  }), 'Certificate saved');
  return (
    <>
      <T size={16} tone={color.inkSoft}>Copy these from the lab report of this lot. Leave a test empty if it isn't on the report; the PDF then says "Not tested".</T>
      <Fact label="Lot" value={`${gradeText(offer.grade)}, ${quantityText(offer.quantityKg)}`} />
      <Field label="Batch number" value={batchNo} onChangeText={setBatchNo} maxLength={40} autoCapitalize="characters" />
      <Field label="Manufacturer" value={manufacturer} onChangeText={setManufacturer} maxLength={100} hint="Who made the husk, as on the report. You choose later if the buyer sees it." />
      <View style={{ gap: 8 }}>
        <T size={15} weight="medium" tone={color.inkSoft}>Who tested it?</T>
        <Segments value={who} onChange={setWho} options={[{ value: 'maker', label: 'Manufacturer' }, { value: 'lab', label: 'Outside lab' }]} />
      </View>
      {who === 'lab' && <Field label="Laboratory name" value={lab} onChangeText={setLab} maxLength={100} />}
      <Field label="Report number (optional)" value={reportNo} onChangeText={setReportNo} maxLength={40} />
      <Field label="Test date" placeholder="DD/MM/YYYY" keyboardType="number-pad" value={tested} onChangeText={(t) => setTested(slashes(t, [2, 4], 8))} maxLength={10} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field label="Made in (optional)" placeholder="MM/YYYY" keyboardType="number-pad" value={mfg} onChangeText={(t) => setMfg(slashes(t, [2], 6))} maxLength={7} style={{ flex: 1 }} />
        <Field label="Expires (optional)" placeholder="MM/YYYY" keyboardType="number-pad" value={exp} onChangeText={(t) => setExp(slashes(t, [2], 6))} maxLength={7} style={{ flex: 1 }} />
      </View>
      <Field label="Batch size" suffix="kg" keyboardType="number-pad" value={kg} onChangeText={(t) => setKg(t.replace(/\D/g, ''))} maxLength={8} />
      <Field label="Test method" value={method} onChangeText={setMethod} maxLength={20} hint="As written on the report, for example USP, IP or BP." />
      {groups.map((g) => (
        <View key={g.title} style={{ gap: 16 }}>
          <T size={20} weight="bold">{g.title}</T>
          {g.tests.map((t) => <Result key={t.key} test={t} offer={offer} value={results[t.key] ?? ''} change={(v) => set(t.key, v)} />)}
        </View>
      ))}
      <ErrorText>{error}</ErrorText>
      {missing.length > 0 ? <T size={15} tone={color.inkSoft}>Still needed: {missing.join(', ')}</T>
        : <T size={15} tone={color.inkSoft}>{`${Object.keys(filled).length} of ${tests.length} tests filled in`}</T>}
      <Button label="Save the results" busy={!!busy} disabled={missing.length > 0} onPress={save} />
    </>
  );
}

function Result({ test: t, offer, value, change }: { test: Test; offer: Offer; value: string; change: (v: string) => void }) {
  const verdict = value === '<' ? 'none' : judge(t, value, offer.grade), limit = limitOf(t, offer.grade);
  const wrong = verdict === 'out' ? 'Outside the limit.' : verdict === 'unclear' ? "This doesn't prove it is within the limit." : null;
  if (t.kind === 'words') return (
    <View style={{ gap: 8 }}>
      <T size={16} weight="medium">{t.name}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip label={t.good} accessibilityLabel={`${t.name}: ${t.good}`} on={value === 'pass'} onPress={() => change(value === 'pass' ? '' : 'pass')} />
        <Chip label={t.bad} accessibilityLabel={`${t.name}: ${t.bad}`} on={value === 'fail'} onPress={() => change(value === 'fail' ? '' : 'fail')} />
      </View>
      {wrong && <T size={15} tone={color.danger}>{wrong}</T>}
    </View>
  );
  const less = value.startsWith('<');
  return (
    <View style={{ gap: 8 }}>
      <Field label={t.name} prefix={less ? 'Less than' : undefined} suffix={t.unit} keyboardType="decimal-pad" value={value.replace('<', '')} onChangeText={(x) => change((less ? '<' : '') + decimalText(x, 3))} maxLength={10}
        hint={wrong ? `${wrong} ${limit}` : limit} hintTone={wrong ? color.danger : color.inkSoft} />
      {t.kind === 'max' && <View style={{ flexDirection: 'row' }}><Chip label="Report says “less than”" accessibilityLabel={`${t.name}: less than`} on={less} onPress={() => change(less ? value.slice(1) : `<${value}`)} /></View>}
    </View>
  );
}
