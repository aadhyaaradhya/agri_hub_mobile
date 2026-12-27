import { AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_600SemiBold, AnekLatin_700Bold, AnekLatin_800ExtraBold, useFonts } from '@expo-google-fonts/anek-latin';
import { AnekGujarati_500Medium, AnekGujarati_800ExtraBold } from '@expo-google-fonts/anek-gujarati';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Login } from './src/screens/Login';
import { Main } from './src/screens/Main';
import { Register } from './src/screens/Register';
import { Waiting } from './src/screens/Waiting';
import { SessionProvider, useSession } from './src/session';
import { color } from './src/theme';
import { T } from './src/ui/basics';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  const [ready, fontError] = useFonts({ AnekLatin_400Regular, AnekLatin_500Medium, AnekLatin_600SemiBold, AnekLatin_700Bold, AnekLatin_800ExtraBold, AnekGujarati_500Medium, AnekGujarati_800ExtraBold });
  if (!ready && !fontError) return null;
  return (
    <SafeAreaProvider>
      <SessionProvider><Screens /></SessionProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { me, starting } = useSession();
  useEffect(() => { if (!starting) SplashScreen.hideAsync().catch(() => {}); }, [starting]);
  if (starting) return <View style={{ flex: 1, backgroundColor: color.peacock }} />;

  // What a person may open depends only on their account's status.
  const screen = !me ? <Login /> : me.status === 'approved' ? <Main /> : me.status === 'pending' || me.status === 'blocked' ? <Waiting /> : <Register />;
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={me?.status === 'new' || me?.status === 'rejected' ? 'dark' : 'light'} />
      {screen}
      <Toast />
    </View>
  );
}

function Toast() {
  const { toast } = useSession();
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  return (
    <Animated.View key={toast} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)} pointerEvents="none" accessibilityLiveRegion="polite" style={[styles.toast, { bottom: insets.bottom + 92 }]}>
      <T size={17} weight="medium" tone={color.white}>{toast}</T>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', alignSelf: 'center', maxWidth: '88%', backgroundColor: color.ink, borderRadius: 16, paddingHorizontal: 20, paddingVertical: 13 },
});
