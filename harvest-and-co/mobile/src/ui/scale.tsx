import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { KG_PER_LOT, quantityText } from '../format';
import { color } from '../theme';
import { Sack } from './icons';

const PAN = 124, STRING = 84, TOP = 26, MAX_TILT = 0.2;

/**
 * The broker's taraju. The left pan holds what suppliers have for sale, the right pan what buyers want,
 * and the beam tilts by the real difference between them.
 */
export function Scale({ supplyKg, demandKg, width, onSupply, onDemand }: {
  supplyKg: number; demandKg: number; width: number; onSupply?: () => void; onDemand?: () => void;
}) {
  const arm = Math.min((width - PAN) / 2, 118);
  const angle = useSharedValue(0);
  const most = Math.max(supplyKg, demandKg);
  const target = most === 0 ? 0 : ((demandKg - supplyKg) / most) * MAX_TILT;

  useEffect(() => {
    // Loose on purpose: a loaded scale sways before it settles.
    angle.value = withSpring(target, { damping: 5, stiffness: 38, mass: 1.1 });
  }, [angle, target]);

  const beam = useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.value}rad` }] }));
  const center = width / 2;

  return (
    <View style={{ width, height: 224 }} accessibilityLabel={`Scale: ${quantityText(supplyKg)} for sale, ${quantityText(demandKg)} wanted`}>
      <View style={[styles.post, { left: center - 3 }]} />
      <View style={[styles.foot, { left: center - 38 }]} />
      <Animated.View style={[styles.beam, { left: center - arm, width: arm * 2 }, beam]} />
      <View style={[styles.pivot, { left: center - 9 }]} />
      <Pan side={-1} arm={arm} center={center} angle={angle} kg={supplyKg} fill={color.supply} shade="#A86400" onPress={onSupply} label="See supply" />
      <Pan side={1} arm={arm} center={center} angle={angle} kg={demandKg} fill="#F0407F" shade="#8A0E44" onPress={onDemand} label="See demand" />
    </View>
  );
}

function Pan({ side, arm, center, angle, kg, fill, shade, onPress, label }: {
  side: 1 | -1; arm: number; center: number; angle: SharedValue<number>; kg: number; fill: string; shade: string; onPress?: () => void; label: string;
}) {
  const hang = useAnimatedStyle(() => ({
    transform: [
      { translateX: center + side * arm * Math.cos(angle.value) - PAN / 2 },
      { translateY: TOP + side * arm * Math.sin(angle.value) },
    ],
  }));
  // One sack per lot, rounded up, and at most six so the pile stays readable.
  const sacks = Math.min(6, Math.ceil(kg / KG_PER_LOT));
  const rows = sacks <= 3 ? [sacks] : sacks <= 5 ? [sacks - 3, 3] : [1, 2, 3];
  return (
    <Animated.View style={[styles.pan, hang]}>
      <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={label} style={{ height: STRING + 34 }}>
        <Svg width={PAN} height={STRING + 34} style={StyleSheet.absoluteFill}>
          <Path d={`M${PAN / 2} 0L8 ${STRING}M${PAN / 2} 0L${PAN - 8} ${STRING}`} stroke={color.onPeacockSoft} strokeWidth={1.6} />
          <Path d={`M2 ${STRING}H${PAN - 2}C${PAN - 14} ${STRING + 26} ${PAN - 38} ${STRING + 30} ${PAN / 2} ${STRING + 30}S14 ${STRING + 26} 2 ${STRING}Z`} fill={color.onPeacock} />
          <Path d={`M2 ${STRING}H${PAN - 2}`} stroke={color.white} strokeWidth={4} strokeLinecap="round" />
        </Svg>
        <View style={styles.pile}>
          {rows.map((count, row) => (
            <View key={row} style={{ flexDirection: 'row', marginBottom: row < rows.length - 1 ? -7 : 0 }}>
              {Array.from({ length: count }, (_, i) => <Sack key={i} size={27} fill={fill} shade={shade} />)}
            </View>
          ))}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  post: { position: 'absolute', top: TOP, height: 184, width: 6, backgroundColor: color.peacockSoft },
  foot: { position: 'absolute', top: 206, width: 76, height: 10, borderTopLeftRadius: 10, borderTopRightRadius: 10, backgroundColor: color.peacockSoft },
  beam: { position: 'absolute', top: TOP - 3, height: 6, borderRadius: 3, backgroundColor: color.onPeacock },
  pivot: { position: 'absolute', top: TOP - 9, width: 18, height: 18, borderRadius: 9, backgroundColor: color.onPeacock, borderWidth: 4, borderColor: color.peacockSoft },
  pan: { position: 'absolute', top: 0, left: 0, width: PAN },
  pile: { position: 'absolute', left: 0, right: 0, bottom: 34, alignItems: 'center' },
});
