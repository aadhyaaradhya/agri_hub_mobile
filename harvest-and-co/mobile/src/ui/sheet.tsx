import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, gutter } from '../theme';
import { Press, T } from './basics';
import { Icon } from './icons';

/** Slides up over the screen. Tapping outside, the close button or Android's back button closes it. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [kept, setKept] = useState({ title, children });
  const shown = useSharedValue(0);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  if (open && !mounted) setMounted(true);
  // While it slides away, keep showing what it held.
  if (open && (kept.title !== title || kept.children !== children)) setKept({ title, children });

  useEffect(() => {
    if (open) shown.value = withTiming(1, { duration: 340, easing: Easing.bezier(0.2, 0.9, 0.25, 1) });
    else shown.value = withTiming(0, { duration: 200, easing: Easing.in(Easing.quad) }, (done) => { if (done) scheduleOnRN(setMounted, false); });
    // A busy phone can drop an animation. The sheet must still end up fully open, or fully gone and not blocking the screen.
    const settle = setTimeout(() => { shown.value = open ? 1 : 0; if (!open) setMounted(false); }, open ? 600 : 450);
    return () => clearTimeout(settle);
  }, [open, shown]);

  const backdrop = useAnimatedStyle(() => ({ opacity: shown.value }));
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * height }] }));

  return (
    <Modal visible={mounted} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,32,38,0.62)' }, backdrop]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={styles.holder} pointerEvents="box-none">
        <Animated.View style={[styles.panel, { maxHeight: height * 0.92 }, panel]} accessibilityViewIsModal>
          <View style={styles.head}>
            <T size={26} weight="bold" style={{ flex: 1 }}>{kept.title}</T>
            <Press onPress={onClose} accessibilityLabel="Close" style={styles.close}><Icon name="close" size={20} tint={color.ink} /></Press>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: insets.bottom + 24, gap: 18 }}>
            {kept.children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  holder: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  panel: { width: '100%', maxWidth: 560, backgroundColor: color.white, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: gutter, paddingTop: 22, paddingBottom: 14 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.mist },
});
