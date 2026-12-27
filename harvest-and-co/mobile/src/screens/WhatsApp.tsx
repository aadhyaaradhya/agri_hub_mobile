import { Linking, StyleSheet, Switch, View } from 'react-native';
import { demoTap, isDemo, isSample, type Contact, type Language, type Message } from '../api';
import { ago } from '../format';
import { useSession } from '../session';
import { color } from '../theme';
import { Button, Press, Segments, T } from '../ui/basics';
import { Empty } from '../ui/rows';

export const languages: { value: Language; label: string }[] = [{ value: 'gu', label: 'ગુજરાતી' }, { value: 'hi', label: 'हिन्दी' }, { value: 'en', label: 'English' }];

/** Gujarat's GST numbers start with 24. Only a first guess: the person can change it. */
export const likelyLanguage = (gstin: string): Language => (gstin.startsWith('24') ? 'gu' : /^(27|3[0-7]|29)/.test(gstin) || !gstin ? 'en' : 'hi');

/** Consent and language for WhatsApp messages. */
export function ContactFields({ value, onChange, theirs }: { value: Contact; onChange: (c: Contact) => void; theirs?: boolean }) {
  return (
    <View style={styles.panel}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ flex: 1 }}>
          <T size={18} weight="semibold">{theirs ? 'They agreed to WhatsApp messages' : 'Updates on WhatsApp'}</T>
          <T size={15} tone={color.inkSoft}>{theirs ? 'Ask them first. WhatsApp requires it.' : 'Samples, prices, dispatch and payments. Reply STOP any time.'}</T>
        </View>
        <Switch value={value.whatsApp} onValueChange={(whatsApp) => onChange({ ...value, whatsApp })} accessibilityLabel={theirs ? 'They agreed to WhatsApp messages' : 'Updates on WhatsApp'}
          trackColor={{ true: color.good, false: '#B9CFCD' }} thumbColor={color.white} {...({ activeThumbColor: color.white } as object)} />
      </View>
      {value.whatsApp && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <T size={17} weight="medium" style={{ flex: 1 }}>Daily rate every morning</T>
          <Switch value={value.dailyRate} onValueChange={(dailyRate) => onChange({ ...value, dailyRate })} accessibilityLabel="Daily rate every morning"
            trackColor={{ true: color.good, false: '#B9CFCD' }} thumbColor={color.white} {...({ activeThumbColor: color.white } as object)} />
        </View>
      )}
      {value.whatsApp && <Segments value={value.language} onChange={(language) => onChange({ ...value, language })} options={languages} />}
    </View>
  );
}

const ticks: Record<Message['status'], string> = { queued: 'Sending', test: 'Test, not sent', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not delivered' };

export function Bubble({ message }: { message: Message }) {
  const { refresh, notify } = useSession();
  const canTap = isSample() && message.buttons.length > 0 && !message.answer;
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.bubble}>
        <T size={16}>{message.text}</T>
        <T size={14} tone={message.status === 'failed' ? color.danger : color.inkSoft} style={{ textAlign: 'right' }}>{ago(message.createdAt)}, {ticks[message.status]}</T>
      </View>
      {message.buttons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {message.buttons.map((b, i) => (
            <Press key={b} disabled={!canTap} style={[styles.reply, message.answer === b && { backgroundColor: color.good }, !!message.answer && message.answer !== b && { opacity: 0.5 }]}
              onPress={async () => { await demoTap(message.id, i); await refresh(); notify(`${message.to} tapped ${b}`); }}>
              <T size={16} weight="semibold" tone={message.answer === b ? color.white : color.peacock} numberOfLines={1}>{b}</T>
            </Press>
          ))}
        </View>
      )}
      {message.error ? <T size={14} tone={color.danger}>{message.error}</T> : null}
    </View>
  );
}

export function MessagesSheet() {
  const { messages, connected } = useSession();
  return (
    <>
      {!connected && (
        <View style={styles.notice}>
          <T size={16}>{isSample() ? "Nothing is really sent in this preview. Tap a button under a message to answer as that person would." : isDemo ? "These messages are only written here. Nothing is sent to anyone, because this version has no server." : "WhatsApp isn't connected yet, so messages are only written here. Add your Meta business details on the server to start sending."}</T>
        </View>
      )}
      {messages.length === 0 && <Empty title="No messages yet" body="Each step of a deal writes one here." />}
      {messages.map((m) => (
        <View key={m.id} style={{ gap: 6 }}>
          <T size={17} weight="semibold">{m.to === 'You' ? 'To you' : `To ${m.to}`}</T>
          <Bubble message={m} />
        </View>
      ))}
    </>
  );
}

/** The last few messages about one deal. */
export function DealMessages({ matchId }: { matchId: string }) {
  const { messages } = useSession();
  const mine = messages.filter((m) => m.matchId === matchId && m.to !== 'You').slice(0, 3);
  if (!mine.length) return null;
  return (
    <View style={{ gap: 12 }}>
      <T size={20} weight="bold">Sent on WhatsApp</T>
      {mine.map((m) => <View key={m.id} style={{ gap: 4 }}><T size={16} weight="medium" tone={color.inkSoft}>{m.to}</T><Bubble message={m} /></View>)}
    </View>
  );
}

const appLink = process.env.EXPO_PUBLIC_APP_LINK;

/** Opens the broker's own WhatsApp with an invitation ready to forward. */
export function Invite() {
  const { me, notify } = useSession();
  const link = appLink ? `\n${appLink}` : '';
  const text = {
    gu: `નમસ્તે, ઇસબગોલના ખરીદ-વેચાણ માટે અમારી એપમાં જોડાઓ.${link}\nતમારા મોબાઇલ નંબરથી લોગિન કરો અને આ બ્રોકર કોડ લખો: ${me?.brokerCode}\n${me?.name}`,
    hi: `नमस्ते, ईसबगोल की खरीद-बिक्री के लिए हमारी ऐप से जुड़ें।${link}\nअपने मोबाइल नंबर से लॉगिन करें और यह ब्रोकर कोड लिखें: ${me?.brokerCode}\n${me?.name}`,
    en: `Hello, join our app to buy and sell isabgol.${link}\nLog in with your mobile number and enter this broker code: ${me?.brokerCode}\n${me?.name}`,
  }[me?.language ?? 'gu'];
  const send = () => {
    if (isSample()) return notify('In the real app this opens WhatsApp');
    Linking.openURL(`https://wa.me/?text=${encodeURIComponent(text)}`).catch(() => notify("Couldn't open WhatsApp"));
  };
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.bubble}><T size={16}>{text}</T></View>
      <Button look="quiet" label="Invite on WhatsApp" onPress={send} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: color.mist, borderRadius: 18, padding: 16, gap: 14 },
  notice: { backgroundColor: color.supplySoft, borderRadius: 14, padding: 14 },
  bubble: { backgroundColor: color.goodSoft, borderRadius: 16, borderBottomRightRadius: 4, padding: 14, gap: 4 },
  reply: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, backgroundColor: color.goodSoft },
});
