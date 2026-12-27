import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import type { RateLine } from '../api';
import { day, rupees } from '../format';
import { color } from '../theme';
import { T } from './basics';

export type Point = { date: string; line: RateLine };
const HEIGHT = 170, TOP = 12, BOTTOM = 14, AXIS = 46;

/** One grade over time: the line is the middle rate, the band runs from the lowest to the highest. Drag to read a day. */
export function RateChart({ points }: { points: Point[] }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const at = Math.min(picked ?? points.length - 1, points.length - 1);
  const now = points[at];

  const low = Math.min(...points.map((p) => p.line.low));
  const high = Math.max(...points.map((p) => p.line.high));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => (high - low) / s <= 4) ?? 1000;
  const from = Math.floor(low / step) * step;
  const to = Math.max(from + step, Math.ceil(high / step) * step);
  const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

  // Placed by calendar date, so a missed day shows as a gap in time and not as a neighbour.
  const start = Date.parse(points[0].date);
  const span = Math.max(1, Date.parse(points[points.length - 1].date) - start);
  const plot = Math.max(1, width - AXIS - 8);
  const x = (p: Point) => AXIS + ((Date.parse(p.date) - start) / span) * plot;
  const y = (v: number) => TOP + ((to - v) / (to - from)) * (HEIGHT - TOP - BOTTOM);
  const path = (pick: (l: RateLine) => number, list = points) => list.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(pick(p.line)).toFixed(1)}`).join('');
  const band = path((l) => l.high) + path((l) => l.low, [...points].reverse()).replace('M', 'L') + 'Z';

  const pick = (touch: number) => {
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(x(p) - touch) < Math.abs(x(points[best]) - touch)) best = i; });
    setPicked(best);
  };

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
        <T size={28} weight="heavy">{rupees(now.line.middle)} <T size={16} tone={color.inkSoft}>per kg</T></T>
        <T size={16} tone={color.inkSoft}>{day(now.date)}{now.line.high > now.line.low ? `, ${rupees(now.line.low)} to ${rupees(now.line.high)}` : ''}</T>
      </View>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}
        accessible accessibilityRole="image" accessibilityLabel={`Rate from ${day(points[0].date)} to ${day(points[points.length - 1].date)}, now ${rupees(points[points.length - 1].line.middle)} per kg. The list below has each day.`}
        onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)}>
        {width > 0 && (
          <View pointerEvents="none" style={{ flex: 1 }}>
            <Svg width={width} height={HEIGHT}>
              {ticks.map((t) => <Line key={t} x1={AXIS} x2={width} y1={y(t)} y2={y(t)} stroke={color.line} strokeWidth={1} />)}
              <Path d={band} fill={color.peacock} opacity={0.14} />
              <Path d={path((l) => l.middle)} fill="none" stroke={color.peacock} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {picked !== null && <Line x1={x(now)} x2={x(now)} y1={TOP} y2={HEIGHT - BOTTOM} stroke={color.inkSoft} strokeWidth={1} />}
              <Circle cx={x(now)} cy={y(now.line.middle)} r={5} fill={color.peacock} stroke={color.white} strokeWidth={2} />
            </Svg>
            {ticks.map((t) => <T key={t} size={13} tone={color.inkSoft} style={{ position: 'absolute', left: 0, top: y(t) - 9 }}>₹{t}</T>)}
          </View>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: AXIS }}>
        <T size={13} tone={color.inkSoft}>{day(points[0].date)}</T>
        <T size={13} tone={color.inkSoft}>{day(points[points.length - 1].date)}</T>
      </View>
    </View>
  );
}
