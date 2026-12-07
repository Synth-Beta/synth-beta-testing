/**
 * Sign-in backdrop: a pink light rising over a dark (or white) horizon, drawn in SVG.
 * Three layers move independently, transform/opacity only, so it all runs on the UI thread:
 *   halo breathes (opacity) · flare pulses (scale + opacity) · horizon drifts up a few px.
 * Still under Reduce Motion: same picture, no movement.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

/* Ambient loops: slow and out of phase so the light never "ticks". */
const TIMING = { haloMs: 5200, flareMs: 3600, flareDelayMs: 900, riseMs: 14000 };
const BREATHE = Easing.inOut(Easing.sin);

const THEMES = {
  dark: {
    bg: '#0E0E0E',
    halo: '#FF3399',
    haloA: [0.55, 0.16] as const,
    planetTop: '#1F0A16',
    planetBottom: '#0E0E0E',
    rim: '#FF5CAD',
    flareCore: '#FFFFFF',
    stars: true,
  },
  light: {
    bg: '#FFFDFA',
    halo: '#FF3399',
    haloA: [0.32, 0.08] as const,
    planetTop: '#FFE6F2',
    planetBottom: '#FFFDFA',
    rim: '#FF3399',
    flareCore: '#FFF7FB',
    stars: false,
  },
};

// Fixed star field (x, y as fractions of the sky, radius), so it never reshuffles between renders.
const STARS: [number, number, number][] = [
  [0.08, 0.12, 1], [0.21, 0.05, 0.8], [0.33, 0.2, 1.2], [0.47, 0.09, 0.7], [0.62, 0.16, 1],
  [0.74, 0.04, 0.8], [0.88, 0.14, 1.1], [0.15, 0.31, 0.7], [0.4, 0.36, 0.9], [0.56, 0.29, 0.7],
  [0.81, 0.33, 0.9], [0.93, 0.27, 0.7], [0.27, 0.48, 0.6], [0.69, 0.5, 0.6], [0.05, 0.55, 0.8],
];

export function HorizonGlow({ dark, horizon = 0.42 }: { dark: boolean; horizon?: number }) {
  const t = dark ? THEMES.dark : THEMES.light;
  const { width: w, height: h } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const y = h * horizon;
  const R = w * 1.6;

  const halo = useSharedValue(1);
  const flare = useSharedValue(0);
  const rise = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) return;
    halo.value = withRepeat(withTiming(0.72, { duration: TIMING.haloMs, easing: BREATHE }), -1, true);
    flare.value = withDelay(
      TIMING.flareDelayMs,
      withRepeat(withTiming(1, { duration: TIMING.flareMs, easing: BREATHE }), -1, true),
    );
    rise.value = withRepeat(withTiming(1, { duration: TIMING.riseMs, easing: BREATHE }), -1, true);
  }, [reduceMotion, halo, flare, rise]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value,
    transform: [{ translateY: rise.value * -8 }],
  }));
  const horizonStyle = useAnimatedStyle(() => ({ transform: [{ translateY: rise.value * -8 }] }));
  const flareStyle = useAnimatedStyle(() => ({
    opacity: 0.75 + flare.value * 0.25,
    transform: [{ translateY: rise.value * -8 }, { scale: 0.92 + flare.value * 0.16 }],
  }));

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

      <Animated.View style={[StyleSheet.absoluteFill, horizonStyle]}>
        <Svg width={w} height={h + 20}>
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
          {/* Rim light: wide and faint, then tight and bright, reads as a glowing edge without blur. */}
          <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={12} strokeOpacity={0.12} />
          <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={5} strokeOpacity={0.3} />
          <Circle cx={w / 2} cy={y + R} r={R} fill="none" stroke="url(#rim)" strokeWidth={1.5} />
        </Svg>
      </Animated.View>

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
    </View>
  );
}

const styles = StyleSheet.create({
  flare: { position: 'absolute', width: 240, height: 80 },
});
