/**
 * Sign-in backdrop: a live show seen from the floor, drawn in SVG.
 * The pink flare on the horizon is the stage light. Three spotlight beams sweep up from it,
 * and a crowd stands in front in silhouette, rim-lit by the glow, a few hands in the air.
 *
 * Storyboard (all loops, out of phase so nothing "ticks", transform/opacity only, UI thread):
 *   halo breathes 5.2s · flare pulses 3.6s · beams sweep 7s / 9s / 11s · crowd sways 1.8s, two rows offset
 * Still under Reduce Motion: same picture, no movement.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

const TIMING = {
  haloMs: 5200,
  flareMs: 3600,
  flareDelayMs: 900,
  beamMs: [7000, 9000, 11000],
  swayMs: 1800,
  frontSwayDelayMs: 450,
};
const BREATHE = Easing.inOut(Easing.sin);

/* Beams fan out from the stage light; each sweeps ±SWEEP degrees around its base angle. */
const BEAM_BASE_DEG = [-26, 4, 30];
const BEAM_SWEEP_DEG = 11;

const THEMES = {
  dark: {
    bg: '#0E0E0E',
    halo: '#FF3399',
    haloA: [0.55, 0.16] as readonly [number, number],
    planetTop: '#1F0A16',
    planetBottom: '#0E0E0E',
    rim: '#FF5CAD',
    flareCore: '#FFFFFF',
    beamA: 0.26,
    crowd: '#080608',
    crowdRimA: [0.55, 0.75] as readonly [number, number],
    stars: true,
  },
  light: {
    bg: '#FFFDFA',
    halo: '#FF3399',
    haloA: [0.32, 0.08] as readonly [number, number],
    planetTop: '#FFE6F2',
    planetBottom: '#FFFDFA',
    rim: '#FF3399',
    flareCore: '#FFF7FB',
    beamA: 0.14,
    crowd: '#F4CBDD',
    crowdRimA: [0.35, 0.45] as readonly [number, number],
    stars: false,
  },
};
type Theme = (typeof THEMES)['dark'];

// Fixed star field (x, y as fractions of the sky, radius), so it never reshuffles between renders.
const STARS: [number, number, number][] = [
  [0.08, 0.12, 1], [0.21, 0.05, 0.8], [0.33, 0.2, 1.2], [0.47, 0.09, 0.7], [0.62, 0.16, 1],
  [0.74, 0.04, 0.8], [0.88, 0.14, 1.1], [0.15, 0.31, 0.7], [0.4, 0.36, 0.9], [0.56, 0.29, 0.7],
  [0.81, 0.33, 0.9], [0.93, 0.27, 0.7], [0.27, 0.48, 0.6], [0.69, 0.5, 0.6], [0.05, 0.55, 0.8],
];

/* Crowd: x as a fraction of width, head size scale, head drop in px, arms (0 none, -1 left, 1 right, 2 both).
   The gap around x = 0.5 keeps the stage light visible. */
type Person = [x: number, scale: number, drop: number, arms: -1 | 0 | 1 | 2];
const BACK_ROW: Person[] = [
  [0.03, 1, 2, 0], [0.12, 0.95, 0, 1], [0.21, 1.05, 3, 0], [0.3, 1, 0, 2], [0.39, 0.9, 4, 0],
  [0.61, 1, 2, 0], [0.7, 1.05, 0, -1], [0.79, 0.95, 3, 0], [0.88, 1, 0, 1], [0.97, 1, 2, 0],
];
const FRONT_ROW: Person[] = [
  [0.02, 1.08, 4, 0], [0.18, 0.95, 0, 1], [0.34, 1.02, 6, -1], [0.66, 1, 2, 1], [0.82, 0.94, 6, 0], [0.98, 1.06, 0, -1],
];
const BACK_R = 7.5;
const FRONT_R = 13;

function personShapes(p: Person, r0: number, headY: number, bottomMax: number, fill: string, key: string, rimOnly = false) {
  const [, scale, drop, arms] = p;
  const r = r0 * scale;
  const cx = p[0]; // already in px
  const hy = headY + drop;
  const y0 = hy + r * 1.15; // shoulder line
  const sw = r * 1.9; // half shoulder width
  // The rim copy stops at the chest so no pink lines run down the bodies.
  const bottom = rimOnly ? y0 + r * 2 : bottomMax;
  const body =
    `M${cx - sw},${bottom} L${cx - sw},${y0 + r * 0.9} Q${cx - sw},${y0} ${cx - sw * 0.45},${y0} ` +
    `L${cx + sw * 0.45},${y0} Q${cx + sw},${y0} ${cx + sw},${y0 + r * 0.9} L${cx + sw},${bottom} Z`;
  const sides = arms === 2 ? [-1, 1] : arms === 0 ? [] : [arms];
  return (
    <G key={key}>
      <Circle cx={cx} cy={hy} r={r} fill={fill} />
      <Path d={body} fill={fill} />
      {sides.map((s) => {
        const hx = cx + s * (sw * 0.8 + r * 0.6);
        const hyTop = hy - r * 3.1;
        return (
          <G key={s}>
            <Line
              x1={cx + s * sw * 0.75}
              y1={y0 + r * 0.6}
              x2={hx}
              y2={hyTop}
              stroke={fill}
              strokeWidth={r * 0.75}
              strokeLinecap="round"
            />
            <Circle cx={hx} cy={hyTop - r * 0.2} r={r * 0.48} fill={fill} />
          </G>
        );
      })}
    </G>
  );
}

/** One row of silhouettes, drawn twice: a rim-colored copy nudged up, then the dark fill on top. */
function CrowdRow({
  people, r, headY, w, h, t, rimA,
}: { people: Person[]; r: number; headY: number; w: number; h: number; t: Theme; rimA: number }) {
  const placed = people.map((p) => [p[0] * w, p[1], p[2], p[3]] as Person);
  return (
    <Svg width={w} height={h}>
      <G transform="translate(0,-1.5)" opacity={rimA}>
        {placed.map((p, i) => personShapes(p, r, headY, h + 10, t.rim, `rim${i}`, true))}
      </G>
      {placed.map((p, i) => personShapes(p, r, headY, h + 10, t.crowd, `p${i}`))}
      {/* Below the shoulders the row merges into one mass, so it reads as a crowd, not columns. */}
      <Rect x={0} y={headY + r * 2.6} width={w} height={h} fill={t.crowd} />
    </Svg>
  );
}

function Beam({ i, size, t, sweep }: { i: number; size: number; t: Theme; sweep: SharedValue<number> }) {
  const c = size / 2;
  const len = c * 0.98;
  const half = len * 0.16;
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${BEAM_BASE_DEG[i] + sweep.value * BEAM_SWEEP_DEG}deg` }],
  }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id={`beam${i}`} x1={c} y1={c} x2={c} y2={c - len} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={t.rim} stopOpacity={t.beamA} />
            <Stop offset="0.6" stopColor={t.rim} stopOpacity={t.beamA * 0.35} />
            <Stop offset="1" stopColor={t.rim} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Polygon
          points={`${c - 2},${c} ${c + 2},${c} ${c + half},${c - len} ${c - half},${c - len}`}
          fill={`url(#beam${i})`}
        />
      </Svg>
    </Animated.View>
  );
}

export function HorizonGlow({ dark, horizon = 0.42 }: { dark: boolean; horizon?: number }) {
  const t = dark ? THEMES.dark : THEMES.light;
  const { width: w, height: h } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const y = h * horizon;
  const R = w * 1.6;
  const beamBox = y * 2.1; // square centered on the stage light, big enough for the beams to reach the top

  const halo = useSharedValue(1);
  const flare = useSharedValue(0);
  const beam0 = useSharedValue(0);
  const beam1 = useSharedValue(0);
  const beam2 = useSharedValue(0);
  const swayBack = useSharedValue(0);
  const swayFront = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = (ms: number) => withRepeat(withTiming(1, { duration: ms, easing: BREATHE }), -1, true);
    halo.value = withRepeat(withTiming(0.72, { duration: TIMING.haloMs, easing: BREATHE }), -1, true);
    flare.value = withDelay(TIMING.flareDelayMs, loop(TIMING.flareMs));
    // Beams swing between -1 and 1, each on its own period.
    beam0.value = -1;
    beam1.value = 1;
    beam2.value = -1;
    beam0.value = withRepeat(withTiming(1, { duration: TIMING.beamMs[0], easing: BREATHE }), -1, true);
    beam1.value = withRepeat(withTiming(-1, { duration: TIMING.beamMs[1], easing: BREATHE }), -1, true);
    beam2.value = withRepeat(withTiming(1, { duration: TIMING.beamMs[2], easing: BREATHE }), -1, true);
    swayBack.value = loop(TIMING.swayMs);
    swayFront.value = withDelay(TIMING.frontSwayDelayMs, loop(TIMING.swayMs));
  }, [reduceMotion, halo, flare, beam0, beam1, beam2, swayBack, swayFront]);

  const haloStyle = useAnimatedStyle(() => ({ opacity: halo.value }));
  const flareStyle = useAnimatedStyle(() => ({
    opacity: 0.75 + flare.value * 0.25,
    transform: [{ scale: 0.92 + flare.value * 0.16 }],
  }));
  const backStyle = useAnimatedStyle(() => ({ transform: [{ translateY: swayBack.value * -2 }] }));
  const frontStyle = useAnimatedStyle(() => ({ transform: [{ translateY: swayFront.value * -3 }] }));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.bg }]}>
      {t.stars ? (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          {STARS.map(([sx, sy, r], i) => (
            <Circle key={i} cx={sx * w} cy={sy * y} r={r} fill="#FFFFFF" opacity={0.35} />
          ))}
        </Svg>
      ) : null}

      <Animated.View style={[StyleSheet.absoluteFill, haloStyle]}>
        <Svg width={w} height={h}>
          <Defs>
            <RadialGradient id="halo" cx={w / 2} cy={y} rx={w * 0.95} ry={h * 0.42} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={t.halo} stopOpacity={t.haloA[0]} />
              <Stop offset="0.4" stopColor={t.halo} stopOpacity={t.haloA[1]} />
              <Stop offset="1" stopColor={t.halo} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={w} height={h} fill="url(#halo)" />
        </Svg>
      </Animated.View>

      {/* Spotlights: each beam rotates around the stage light (the center of its box). */}
      <View style={{ position: 'absolute', left: w / 2 - beamBox / 2, top: y - beamBox / 2, width: beamBox, height: beamBox }}>
        {[beam0, beam1, beam2].map((sv, i) => (
          <Beam key={i} i={i} size={beamBox} t={t} sweep={sv} />
        ))}
      </View>

      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="planet" x1="0" y1={y} x2="0" y2={y + h * 0.35} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={t.planetTop} />
            <Stop offset="1" stopColor={t.planetBottom} />
          </LinearGradient>
          <LinearGradient id="rim" x1="0" y1="0" x2={w} y2="0" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={t.rim} stopOpacity={0} />
            <Stop offset="0.5" stopColor={t.rim} stopOpacity={1} />
            <Stop offset="1" stopColor={t.rim} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Circle cx={w / 2} cy={y + R} r={R} fill="url(#planet)" />
        {/* Stage edge: wide and faint, then tight and bright, reads as a glowing edge without blur. */}
        <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={12} strokeOpacity={0.12} />
        <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={5} strokeOpacity={0.3} />
        <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={1.5} />
      </Svg>

      <Animated.View style={[styles.flare, { top: y - 40, left: w / 2 - 120 }, flareStyle]}>
        <Svg width={240} height={80}>
          <Defs>
            <RadialGradient id="flare" cx="120" cy="40" rx="120" ry="22" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={t.flareCore} stopOpacity={1} />
              <Stop offset="0.25" stopColor={t.rim} stopOpacity={0.7} />
              <Stop offset="1" stopColor={t.rim} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={120} cy={40} rx={120} ry={22} fill="url(#flare)" />
          <Circle cx={120} cy={40} r={3} fill={t.flareCore} />
        </Svg>
      </Animated.View>

      {/* Crowd: back row silhouetted against the glow, front row closer and bigger; rows sway out of phase. */}
      <Animated.View style={[StyleSheet.absoluteFill, backStyle]}>
        <CrowdRow people={BACK_ROW} r={BACK_R} headY={y - 4} w={w} h={h} t={t} rimA={t.crowdRimA[0]} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, frontStyle]}>
        <CrowdRow people={FRONT_ROW} r={FRONT_R} headY={y + 40} w={w} h={h} t={t} rimA={t.crowdRimA[1]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  flare: { position: 'absolute', width: 240, height: 80 },
});
