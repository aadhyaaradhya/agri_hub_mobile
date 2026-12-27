import Svg, { Circle, Path } from 'react-native-svg';

const paths = {
  home: 'M12 4v16M7 20h10M4 8h16M4 8l-2.2 6a2.6 2.6 0 0 0 4.4 0zM20 8l-2.2 6a2.6 2.6 0 0 0 4.4 0z',
  supply: 'M9 4h6l-1.2 3.4C17.500 9 19 12 19 15.500 19 19 17 20 12 20s-7-1-7-4.500C5 12 6.500 9 10.200 7.400zM9.500 7.600h5',
  demand: 'M4 7h16l-1.500 12h-13zM8.500 10V6.500a3.500 3.500 0 0 1 7 0V10',
  matches: 'M8.500 8.500h-1a3.500 3.500 0 0 0 0 7h3M15.500 8.500h1a3.500 3.500 0 0 1 0 7h-3M9 12h6',
  people: 'M3.500 19.500c.5-3.500 2.700-5.300 5.500-5.300s5 1.800 5.500 5.300M16 14.300c2.300.2 4 1.900 4.500 4.700',
  chat: 'M20 11.500a7.800 7.800 0 0 1-11.600 6.800L4 19.500l1.200-4.200A7.800 7.800 0 1 1 20 11.500zM8.800 10.200h6.600M8.800 13.200h4',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M14.500 5.500L8 12l6.500 6.500',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.500l4.500 4.500L19 7.500',
};

export function Icon({ name, size = 24, tint, stroke = 1.9 }: { name: keyof typeof paths; size?: number; tint: string; stroke?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <Path d={paths[name]} />
      {name === 'people' && <><Circle cx={9} cy={8} r={3.3} /><Path d="M15 5.200a3 3 0 0 1 0 5.800" /></>}
    </Svg>
  );
}

/** A tied jute sack: one stands for one lot. */
export function Sack({ size = 28, fill, shade }: { size?: number; fill: string; shade: string }) {
  return (
    <Svg width={size} height={size * 1.1} viewBox="0 0 40 44">
      <Path d="M13 3c2 1.500 4 .5 7 .5S25 4.500 27 3l-2.500 8h-9z" fill={fill} />
      <Path d="M15 11h10c8 3.500 13 11 13 20 0 8-5 11-18 11S2 39 2 31c0-9 5-16.500 13-20z" fill={fill} />
      <Path d="M27 12c6.500 4 11 11 11 19 0 8-5 11-18 11 9-2.500 13-7 13-14.500 0-6-2-11-6-15.500z" fill={shade} opacity={0.35} />
      <Path d="M14 11.200h12" stroke={shade} strokeWidth={2.600} strokeLinecap="round" />
    </Svg>
  );
}
