import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, demoAccounts, isDemo, resetDemo } from '../api';
import { useSession } from '../session';
import { brand, color, gutter } from '../theme';
import { Button, ErrorText, Field, Press, T } from '../ui/basics';
import { Scale } from '../ui/scale';

export function Login() {
  const { setMe } = useSession();
  const insets = useSafeAreaInsets();
  const width = Math.min(useWindowDimensions().width, 560);
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const send = (to: string) => run(async () => {
    const reply = await api.requestOtp(to);
    setPhone(to);
    setDevCode(reply.devCode);
    setCode('');
    setStep('code');
  });
  const verify = (entered: string) => run(async () => {
    try { setMe(await api.verify(phone, entered)); } catch (e) { setCode(''); throw e; }
  });
  const type = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !busy) verify(digits);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, backgroundColor: color.peacock }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }} bounces={false}>
        <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingTop: insets.top + 20, paddingBottom: 20 }}>
          {/* Balanced, because that is the job. */}
          <Scale width={width - 32} supplyKg={30_000} demandKg={step === 'phone' ? 20_000 : 30_000} />
          <T size={22} weight="semibold" tone="#FFC44D" style={{ textAlign: 'center', marginTop: 14 }}>{brand}</T>
          <T size={38} weight="heavy" tone={color.white} style={{ textAlign: 'center', paddingHorizontal: 28, marginTop: 2, maxWidth: 420 }}>Isabgol deals, kept in balance</T>
        </View>
        <View style={[styles.panel, { paddingBottom: insets.bottom + 22 }]}>
          {step === 'phone' ? (
            <View style={{ gap: 16 }}>
              <Field label="Mobile number" prefix="+91" placeholder="98765 43210" keyboardType="phone-pad" autoComplete="tel" maxLength={10} value={phone}
                onChangeText={(t) => setPhone(t.replace(/\D/g, ''))} onSubmitEditing={() => phone.length === 10 && send(phone)} />
              <ErrorText>{error}</ErrorText>
              <Button label="Send code" busy={busy} disabled={phone.length !== 10} onPress={() => send(phone)} />
              {isDemo && (
                <View style={{ gap: 10, paddingTop: 4 }}>
                  <T size={15} tone={color.inkSoft}>This is a test version. It starts with sample data, and what you enter stays on this phone only. Try it as:</T>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {demoAccounts.map((a) => (
                      <Press key={a.phone} disabled={busy} style={styles.chip} onPress={() => run(async () => setMe(await api.verify(a.phone, (await api.requestOtp(a.phone)).devCode!)))}>
                        <T size={16} weight="medium" tone={color.peacock}>{a.label}</T>
                      </Press>
                    ))}
                  </View>
                  <Press disabled={busy} style={styles.link} onPress={() => { if (sure) run(async () => { await resetDemo(); setSure(false); }); else setSure(true); }}>
                    <T size={15} weight="medium" tone={color.inkSoft}>{sure ? 'Tap again to erase what you entered' : 'Start again with sample data'}</T>
                  </Press>
                </View>
              )}
            </View>
          ) : (
            <Animated.View entering={FadeInRight.duration(260)} style={{ gap: 16 }}>
              <T size={18}>Enter the 6-digit code sent to <T size={18} weight="semibold">+91 {phone}</T></T>
              <Pressable onPress={() => codeInput.current?.focus()}>
                <View style={{ flexDirection: 'row', gap: 8 }} aria-hidden>
                  {Array.from({ length: 6 }, (_, i) => (
                    <View key={i} style={[styles.digit, i === code.length && { borderColor: color.peacock, backgroundColor: color.white }]}><T size={28} weight="bold">{code[i] ?? ''}</T></View>
                  ))}
                </View>
                <TextInput ref={codeInput} autoFocus accessibilityLabel="6-digit code" value={code} onChangeText={type} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} caretHidden style={styles.hidden} />
              </Pressable>
              {devCode && <T size={16} tone={color.inkSoft}>Test mode, no SMS sent. Your code is <T size={16} weight="bold">{devCode}</T></T>}
              <ErrorText>{error}</ErrorText>
              <Button label="Log in" busy={busy} disabled={code.length !== 6} onPress={() => verify(code)} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Press style={styles.link} onPress={() => { setStep('phone'); setError(null); }}><T size={16} weight="medium" tone={color.peacock}>Change number</T></Press>
                <Press style={styles.link} disabled={busy} onPress={() => send(phone)}><T size={16} weight="medium" tone={color.peacock}>Send a new code</T></Press>
              </View>
            </Animated.View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: color.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: gutter, paddingTop: 26 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: color.mist },
  digit: { flex: 1, height: 60, borderRadius: 14, borderWidth: 1.5, borderColor: color.line, backgroundColor: '#F6FAF9', alignItems: 'center', justifyContent: 'center' },
  hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.01, fontSize: 16 },
  link: { minHeight: 44, justifyContent: 'center' },
});
