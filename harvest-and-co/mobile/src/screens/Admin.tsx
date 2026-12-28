import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { api, type AdminPanel } from '../api';
import { ago, mobileDigits } from '../format';
import { color } from '../theme';
import { Button, ErrorText, Field, Press, T } from '../ui/basics';
import { roleLabel } from '../ui/rows';
import { decimalText, useAction } from './shared';

/** For the super admin only. The server refuses everyone else, whatever this screen shows. */
export function AdminSheet() {
  const [panel, setPanel] = useState<AdminPanel | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const [adding, setAdding] = useState(false);
  const [partner, setPartner] = useState({ name: '', phone: '' });
  const [removing, setRemoving] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const load = async () => {
    try { const p = await api.admin(); setPanel(p); setRate(String(p.brokeragePerKg)); setFailed(null); } catch (e) { setFailed((e as Error).message); }
  };
  useEffect(() => { load(); }, []);
  if (failed) return <><ErrorText>{failed}</ErrorText><Button label="Try again" onPress={load} /></>;
  if (!panel) return <ActivityIndicator color={color.peacock} style={{ margin: 30 }} />;
  const change = (name: string, work: () => Promise<unknown>, done: string) => run(name, async () => { await work(); await load(); }, done);
  const wanted = find.trim().toLowerCase();
  const matching = panel.users.filter(({ person: p, broker }) => !wanted || [p.company, p.name, p.phone, p.gstin, p.city, broker].some((x) => x.toLowerCase().includes(wanted)));
  return (
    <>
      <T size={20} weight="bold">Usual brokerage</T>
      <T size={16} tone={color.inkSoft}>Brokers on the app start with this, from the supplier and from the buyer. Each broker can set their own. Booked deals never change.</T>
      <Field label="Usual brokerage" prefix="₹" suffix="per kg" keyboardType="decimal-pad" value={rate} onChangeText={(t) => setRate(decimalText(t, 2))} maxLength={7} />
      <Button label="Save brokerage" busy={busy === 'rate'} disabled={!!busy || rate === '' || Number(rate) === panel.brokeragePerKg} onPress={() => change('rate', () => api.setUsualBrokerage(Number(rate)), 'Brokerage saved')} />

      <T size={20} weight="bold" style={{ marginTop: 10 }}>Partners</T>
      <T size={16} tone={color.inkSoft}>They see all your business data and can do everything in it. They can't open this panel.</T>
      {panel.partners.map((p) => (
        <View key={p.id} style={{ gap: 8, backgroundColor: color.mist, borderRadius: 16, padding: 14 }}>
          <T size={18} weight="semibold">{p.name}</T>
          <T size={16} tone={color.inkSoft}>+91 {p.phone}</T>
          {removing === p.id ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label="Keep" look="quiet" style={{ flex: 1 }} disabled={!!busy} onPress={() => setRemoving(null)} />
              <Button label="Remove now" look="danger" style={{ flex: 1 }} busy={busy === 'remove'} onPress={() => change('remove', () => api.removePartner(p.id), `${p.name} is removed`)} />
            </View>
          ) : <Press onPress={() => setRemoving(p.id)} style={{ minHeight: 44, justifyContent: 'center' }}><T size={16} weight="medium" tone={color.danger}>Remove partner</T></Press>}
        </View>
      ))}
      {adding ? (
        <>
          <Field label="Partner's name" value={partner.name} onChangeText={(name) => setPartner({ ...partner, name })} maxLength={100} />
          <Field label="Partner's mobile number" prefix="+91" keyboardType="phone-pad" maxLength={17} value={partner.phone} onChangeText={(t) => setPartner({ ...partner, phone: mobileDigits(t) })} hint="They log in with this number and see everything at once" />
          <Button label="Save partner" busy={busy === 'add'} disabled={!!busy || !partner.name.trim() || partner.phone.length !== 10}
            onPress={() => change('add', async () => { await api.addPartner(partner.name.trim(), partner.phone); setAdding(false); setPartner({ name: '', phone: '' }); }, 'Partner added')} />
        </>
      ) : <Button label="Add a partner" look="quiet" onPress={() => setAdding(true)} />}
      <ErrorText>{error}</ErrorText>

      <T size={20} weight="bold" style={{ marginTop: 10 }}>All users ({panel.users.length})</T>
      <Field label="Find a user" placeholder="Name, company, mobile or GST" value={find} onChangeText={setFind} maxLength={60} />
      {matching.slice(0, 30).map(({ person: p, broker }) => (
        <View key={p.id} style={{ gap: 4, paddingVertical: 10, borderTopWidth: 1, borderTopColor: color.line }}>
          <T size={17} weight="semibold">{p.company}</T>
          <T size={16} tone={color.inkSoft}>{roleLabel(p)}{broker ? ` of ${broker}` : ''}, {p.city}. {p.name}, +91 {p.phone}</T>
          {p.status === 'blocked' ? <Button label="Unblock" look="quiet" busy={busy === p.id} disabled={!!busy} onPress={() => change(p.id, () => api.setBlocked(p.id, false), `${p.company} can use the app again`)} />
            : p.status !== 'approved' ? <T size={15} tone={color.inkSoft}>{p.status === 'pending' ? 'Waiting for approval' : 'Rejected'}</T>
              : asking === p.id ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button label="Keep" look="quiet" style={{ flex: 1 }} disabled={!!busy} onPress={() => setAsking(null)} />
                  <Button label="Block now" look="danger" style={{ flex: 1 }} busy={busy === p.id} onPress={() => change(p.id, async () => { await api.setBlocked(p.id, true); setAsking(null); }, `${p.company} is blocked`)} />
                </View>
              ) : <Press onPress={() => setAsking(p.id)} style={{ minHeight: 44, justifyContent: 'center' }}><T size={16} weight="medium" tone={color.danger}>Block</T></Press>}
        </View>
      ))}
      {matching.length > 30 && <T size={15} tone={color.inkSoft}>{matching.length - 30} more. Search to find them.</T>}
      {matching.length === 0 && <T size={16} tone={color.inkSoft}>Nobody found.</T>}

      <T size={20} weight="bold" style={{ marginTop: 10 }}>Who changed what</T>
      {panel.log.length === 0 && <T size={16} tone={color.inkSoft}>Changes by you, your partners, suppliers and buyers appear here.</T>}
      {panel.log.map((l, i) => (
        <View key={`${l.at}${i}`} style={{ gap: 2, paddingVertical: 8, borderTopWidth: 1, borderTopColor: color.line }}>
          <T size={16} weight="semibold">{l.action}</T>
          {l.detail ? <T size={16}>{l.detail}</T> : null}
          <T size={15} tone={color.inkSoft}>{l.who}, {ago(l.at)}</T>
        </View>
      ))}
    </>
  );
}
