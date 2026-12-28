import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { color, font } from '../theme';

export const tick = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };
export const buzz = () => { if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };

type TProps = TextProps & { size?: number; weight?: keyof typeof font; tone?: string };
export function T({ size = 17, weight = 'regular', tone = color.ink, style, ...rest }: TProps) {
  return <Text maxFontSizeMultiplier={1.4} {...rest} style={[{ fontSize: size, lineHeight: Math.round(size * (size > 26 ? 1.12 : 1.36)), fontFamily: font[weight], color: tone }, style]} />;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Anything tappable: it gives slightly under the finger and springs back. */
export function Press({ style, children, onPress, give = 0.97, ...rest }: Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children: ReactNode; give?: number }) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      onPressIn={() => { scale.value = withSpring(give, { damping: 20, stiffness: 500 }); }}
      onPressOut={() => { scale.value = withSpring(1, { damping: 12, stiffness: 320 }); }}
      onPress={(e) => { tick(); onPress?.(e); }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}

const looks = {
  primary: { bg: color.peacock, fg: color.white },
  supply: { bg: color.supply, fg: color.ink },
  demand: { bg: color.demand, fg: color.white },
  quiet: { bg: color.mist, fg: color.peacock },
  danger: { bg: color.white, fg: color.danger },
};

export function Button({ label, onPress, look = 'primary', busy, disabled, style }: {
  label: string; onPress: () => void; look?: keyof typeof looks; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { bg, fg } = looks[look];
  return (
    <Press onPress={onPress} disabled={disabled || busy} accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={[styles.button, { backgroundColor: bg, opacity: disabled ? 0.45 : 1 }, look === 'danger' && styles.outlined, style]}>
      {busy ? <ActivityIndicator color={fg} /> : <T size={18} weight="semibold" tone={fg}>{label}</T>}
    </Press>
  );
}

const listeners = new Set<() => void>();
/** Something on a form was changed. */
export const edited = () => listeners.forEach((f) => f());
/** Clears an old error as soon as the person corrects anything, so it can't be taken for a new one. */
export function useOnEdit(clear: () => void) {
  const latest = useRef(clear);
  latest.current = clear;
  useEffect(() => { const f = () => latest.current(); listeners.add(f); return () => { listeners.delete(f); }; }, []);
}

export function Field({ label, prefix, suffix, hint, hintTone = color.inkSoft, center, style, ...input }: TextInputProps & {
  label: string; prefix?: string; suffix?: string; hint?: string; hintTone?: string; center?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? <T size={15} weight="medium" tone={color.inkSoft}>{label}</T> : null}
      <View style={[styles.field, focused && { borderColor: color.peacock, backgroundColor: color.white }]}>
        {prefix ? <T size={19} weight="medium" tone={color.inkSoft}>{prefix}</T> : null}
        <TextInput
          accessibilityLabel={label || undefined}
          placeholderTextColor="#8AA3A6"
          maxFontSizeMultiplier={1.4}
          {...input}
          onFocus={() => setFocused(true)}
          onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
          onChangeText={(t) => { edited(); input.onChangeText?.(t); }}
          style={[styles.input, center && { textAlign: 'center' }, input.multiline && { minHeight: 92, lineHeight: 25, textAlignVertical: 'top' }]}
        />
        {suffix ? <T size={16} tone={color.inkSoft}>{suffix}</T> : null}
      </View>
      {hint ? <T size={15} tone={hintTone}>{hint}</T> : null}
    </View>
  );
}

export function ErrorText({ children }: { children: string | null }) {
  return children ? <T size={16} weight="medium" tone={color.danger} accessibilityLiveRegion="polite">{children}</T> : null;
}

/** Segments with a thumb that slides to the chosen one. */
export function Segments<V extends string>({ options, value, onChange }: { options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  const [width, setWidth] = useState(0);
  const index = options.findIndex((o) => o.value === value);
  const each = width / options.length;
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(index * each, { damping: 22, stiffness: 260 }) }] }));
  return (
    <View style={styles.segments} accessibilityRole="tablist">
      <View style={{ flexDirection: 'row' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && <Animated.View style={[styles.thumb, { width: each }, thumb]} />}
        {options.map((o) => (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: o.value === value }} style={styles.segment}
            onPress={() => { tick(); edited(); onChange(o.value); }}>
            <T size={16} weight={o.value === value ? 'semibold' : 'medium'} tone={o.value === value ? color.ink : color.inkSoft} numberOfLines={1}>{o.label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  outlined: { borderWidth: 1.5, borderColor: color.line },
  field: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: color.line, backgroundColor: '#F6FAF9' },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', fontFamily: font.medium, fontSize: 19, color: color.ink, paddingVertical: 10, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}) },
  segments: { backgroundColor: '#DCE8E6', borderRadius: 14, padding: 4 },
  segment: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  thumb: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: color.white, borderRadius: 11 },
});
