import { useEffect, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, isSample, type Contact, type PartyRole } from '../api';
import { useSession } from '../session';
import { color, gutter } from '../theme';
import { Button, ErrorText, Field, Press, T, useOnEdit } from '../ui/basics';
import { blankCompany, CompanyFields, companyReady, StillNeeded } from '../ui/companyForm';
import { Icon, Sack } from '../ui/icons';
import { ContactFields, likelyLanguage } from './WhatsApp';

const roles = [
  { role: 'supplier' as PartyRole | 'broker', title: 'I sell isabgol', body: 'List your lots with your asking price', fill: color.supply, shade: '#A86400' },
  { role: 'buyer' as const, title: 'I buy isabgol', body: 'Tell your broker how much you need', fill: '#F0407F', shade: '#8A0E44' },
  { role: 'both' as const, title: 'I sell and buy', body: 'One account for both, with one GST number', fill: '#7A5AC8', shade: '#3C2A72' },
  { role: 'broker' as const, title: 'I am a broker', body: 'Bring your own suppliers and buyers', fill: '#2B8C99', shade: '#04323A' },
];

export function Register() {
  const { me, setMe, signOut } = useSession();
  const insets = useSafeAreaInsets();
  const [role, setRole] = useState<PartyRole | 'broker' | null>(null);
  const [company, setCompany] = useState(blankCompany);
  const [contact, setContact] = useState<Contact | null>(null);
  const chosen = contact ?? { whatsApp: true, dailyRate: true, language: likelyLanguage(company.gstin) };
  const [brokerCode, setBrokerCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useOnEdit(() => setError(null));

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { if (!role) return false; setRole(null); return true; });
    return () => back.remove();
  }, [role]);

  async function submit() {
    setBusy(true);
    setError(null);
    try { setMe(await api.register({ ...company, ...chosen, role: role!, brokerCode: brokerCode.trim() })); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, backgroundColor: color.white }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 28 }]}>
        {!role ? (
          <>
            <T size={34} weight="heavy" style={{ marginTop: 20 }}>What do you do?</T>
            {me?.status === 'rejected' && (
              <View style={styles.notice}><T size={16} tone={color.demandInk}>Your last request wasn't approved{me.rejectReason ? `: ${me.rejectReason}` : ''}. Correct your details and send it again.</T></View>
            )}
            <View style={{ gap: 12 }}>
              {roles.map((r) => (
                <Press key={r.role} onPress={() => setRole(r.role)} style={styles.role}>
                  <Sack size={46} fill={r.fill} shade={r.shade} />
                  <View style={{ flex: 1 }}>
                    <T size={22} weight="bold">{r.title}</T>
                    <T size={16} tone={color.inkSoft}>{r.body}</T>
                  </View>
                </Press>
              ))}
            </View>
            <Press onPress={signOut} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><T size={16} weight="medium" tone={color.peacock}>Use a different number</T></Press>
          </>
        ) : (
          <View style={{ gap: 18 }}>
            <Press onPress={() => setRole(null)} accessibilityLabel="Back" style={styles.back}><Icon name="back" tint={color.ink} /></Press>
            <T size={34} weight="heavy">Your company</T>
            <CompanyFields value={company} onChange={setCompany} />
            {role !== 'broker' && (
              <Field label="Broker code" autoCapitalize="characters" autoCorrect={false} maxLength={6} value={brokerCode} onChangeText={(t) => setBrokerCode(t.toUpperCase())}
                hint={isSample() ? 'Your broker gives you this. In this preview, use ISAB01.' : 'Your broker gives you this'} />
            )}
            <ContactFields value={chosen} onChange={setContact} />
            <ErrorText>{error}</ErrorText>
            <StillNeeded company={company} last={role !== 'broker' && brokerCode.length < 6 && 'broker code'} />
            <Button label="Send for approval" busy={busy} disabled={!companyReady(company) || (role !== 'broker' && brokerCode.length < 6)} onPress={submit} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: gutter, gap: 20 },
  role: { flexDirection: 'row', alignItems: 'center', gap: 18, padding: 18, borderRadius: 22, backgroundColor: color.mist },
  back: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.mist },
  notice: { backgroundColor: color.demandSoft, borderRadius: 14, padding: 14 },
});
