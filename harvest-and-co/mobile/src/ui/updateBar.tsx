import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../session';
import { color } from '../theme';
import { Press, T } from './basics';

/** Fetches a newer version quietly. It opens by itself on the next start, or at once with a tap, never in the middle of typing. */
async function fetchNewer() {
  if (!Updates.isEnabled) return;
  try { if ((await Updates.checkForUpdateAsync()).isAvailable) await Updates.fetchUpdateAsync(); } catch { /* no internet: the next start tries again */ }
}

export function UpdateBar() {
  const { me } = useSession();
  const { isUpdatePending } = Updates.useUpdates();
  const [later, setLater] = useState(false);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') fetchNewer(); });
    return () => sub.remove();
  }, []);
  // While someone is still setting up, the bar would lie over the button they need. They get the update on the next start.
  if (!isUpdatePending || later || me?.status !== 'approved') return null;
  return (
    <View style={[styles.bar, { bottom: insets.bottom + 92 }]}>
      <T size={16} weight="medium" tone={color.white} style={{ flex: 1 }}>A new version is ready</T>
      <Press onPress={() => setLater(true)} style={styles.button}><T size={16} tone={color.white}>Later</T></Press>
      <Press onPress={() => { Updates.reloadAsync().catch(() => setLater(true)); }} style={[styles.button, { backgroundColor: color.white }]}><T size={16} weight="semibold" tone={color.ink}>Open it</T></Press>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: color.ink, borderRadius: 16, paddingLeft: 18, paddingRight: 8, paddingVertical: 8 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 11 },
});
