import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import type { Grade, GradeTotal, Product } from '../api';
import { gradeText, productName, quantityText } from '../format';
import { color } from '../theme';
import { edited, Field, Press, T } from './basics';

const PRODUCTS: Product[] = ['husk', 'powder', 'seed', 'khakha', 'chit'];
const PURITIES = [99, 98, 95, 90, 85, 80, 70];
const MESHES = [20, 40, 60, 80, 100];

export function Chip({ label, on, onPress, accessibilityLabel, tint = color.peacock, ink = color.white }: { label: string; accessibilityLabel?: string; on: boolean; onPress: () => void; tint?: string; ink?: string }) {
  return (
    <Press onPress={() => { edited(); onPress(); }} accessibilityLabel={accessibilityLabel} accessibilityState={{ selected: on }} style={[styles.chip, on && { backgroundColor: tint }]}>
      <T size={16} weight={on ? 'semibold' : 'medium'} tone={on ? ink : color.ink}>{label}</T>
    </Press>
  );
}

const needsPurity = (p: Product) => p === 'husk' || p === 'powder';
export const gradeReady = (g: Grade) => (g.purity === null ? !needsPurity(g.product) : g.purity >= 1 && g.purity <= 100);

export function GradePicker({ value, onChange, wanted, noMesh, tint, ink }: { value: Grade; onChange: (g: Grade) => void; wanted: boolean; noMesh?: boolean; tint: string; ink: string }) {
  // An entry being corrected may have a purity of its own.
  const own = value.purity !== null && !PURITIES.includes(value.purity);
  const [other, setOther] = useState(own);
  const [text, setText] = useState(own ? String(value.purity) : '');
  const look = { tint, ink };
  const type = (t: string) => {
    const clean = t.replace(/[^\d.]/g, '').match(/^\d{0,3}(\.\d?)?/)?.[0] ?? '';
    setText(clean);
    onChange({ ...value, purity: Number(clean) || null });
  };
  return (
    <>
      <Group label="Type">
        {PRODUCTS.map((p) => <Chip key={p} label={productName[p]} on={value.product === p} {...look} onPress={() => onChange({ ...value, product: p, mesh: p === 'powder' ? value.mesh : null })} />)}
      </Group>
      <Group label={`${wanted ? 'Lowest purity accepted' : 'Purity'}${needsPurity(value.product) ? '' : ' (optional)'}`}>
        {PURITIES.map((p) => <Chip key={p} label={`${p}%`} on={!other && value.purity === p} {...look}
          onPress={() => { setOther(false); onChange({ ...value, purity: value.purity === p && !other && !needsPurity(value.product) ? null : p }); }} />)}
        <Chip label="Other" on={other} {...look} onPress={() => { setOther(true); setText(''); onChange({ ...value, purity: null }); }} />
      </Group>
      {other && <View><Field label="Purity" suffix="%" keyboardType="decimal-pad" autoFocus value={text} onChangeText={type} hint="Anything from 1 to 100" /></View>}
      {value.product === 'powder' && !noMesh && (
        <View>
          <Group label="Mesh size (optional)">
            {MESHES.map((m) => <Chip key={m} label={String(m)} on={value.mesh === m} {...look} onPress={() => onChange({ ...value, mesh: value.mesh === m ? null : m })} />)}
          </Group>
        </View>
      )}
    </>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T size={15} weight="medium" tone={color.inkSoft}>{label}</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
    </View>
  );
}

/** Each grade as a small beam: supply grows to the left, demand to the right, on one shared measure. */
export function GradeBoard({ grades }: { grades: GradeTotal[] }) {
  const most = Math.max(1, ...grades.flatMap((g) => [g.supplyKg, g.demandKg]));
  return (
    <View style={styles.board}>
      {grades.map((g) => (
        <View key={`${g.product}${g.purity}`} style={{ gap: 3 }} accessible accessibilityLabel={`${gradeText(g)}: ${quantityText(g.supplyKg)} for sale, ${quantityText(g.demandKg)} wanted`}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <T size={15} weight="medium" tone={g.supplyKg ? color.supplyInk : color.inkSoft} style={{ flex: 1 }}>{g.supplyKg ? quantityText(g.supplyKg) : 'None'}</T>
            <T size={17} weight="semibold">{gradeText(g)}</T>
            <T size={15} weight="medium" tone={g.demandKg ? color.demandInk : color.inkSoft} style={{ flex: 1, textAlign: 'right' }}>{g.demandKg ? quantityText(g.demandKg) : 'None'}</T>
          </View>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <View style={[styles.track, { alignItems: 'flex-end' }]}><Bar share={g.supplyKg / most} fill={color.supply} /></View>
            <View style={styles.track}><Bar share={g.demandKg / most} fill={color.demand} /></View>
          </View>
        </View>
      ))}
    </View>
  );
}

function Bar({ share, fill }: { share: number; fill: string }) {
  const width = useSharedValue(0);
  useEffect(() => { width.value = withSpring(share * 100, { damping: 18, stiffness: 90 }); }, [share, width]);
  const animated = useAnimatedStyle(() => ({ width: `${Math.max(0, Math.min(100, width.value))}%` }));
  return <Animated.View style={[{ height: 10, borderRadius: 5, backgroundColor: fill }, animated]} />;
}

const styles = StyleSheet.create({
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 14, backgroundColor: color.mist },
  board: { backgroundColor: color.white, borderRadius: 20, padding: 16, gap: 16 },
  track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: color.mist, overflow: 'hidden' },
});
