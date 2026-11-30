/**
 * One stage light from above, panning slowly (matches web Auth.tsx / SynthLoader.css).
 * `find` sweeps it in from stage left first, for the loading screen.
 * Transform-only; still under Reduce Motion. On dark it is a pink spot, not a pastel wash.
 */
import React, { useEffect } from 'react';
import { StyleSheet, useColorScheme, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

export function StageLight({
  find = false,
  ry = '65%',
  tone = 'auto',
}: {
  find?: boolean;
  ry?: string;
  /** 'light' for surfaces that stay light in both themes (the launch screen matches the native splash). */
  tone?: 'auto' | 'light';
}) {
  const reduceMotion = useReducedMotion();
  const scheme = useColorScheme();
  const dark = tone === 'auto' && scheme === 'dark';
  const { width } = useWindowDimensions();
  const travel = width * 0.18;
  const x = useSharedValue(find ? -1.6 : -1);
  const opacity = useSharedValue(find && !reduceMotion ? 0 : 1);

  useEffect(() => {
    if (reduceMotion) {
      x.value = 0;
      return;
    }
    const drift = withRepeat(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }), -1, true);
    if (find) {
      opacity.value = withTiming(1, { duration: 500 });
      x.value = withSequence(
        withTiming(0, { duration: 1100, easing: Easing.bezier(0.32, 0.72, 0, 1) }),
        withDelay(0, drift),
      );
    } else {
      x.value = drift;
    }
  }, [find, reduceMotion, x, opacity]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ translateX: x.value * travel }] }));
  const color = dark ? '#D63C93' : '#FFC2DF';
  const [a0, a1] = dark ? [0.38, 0.12] : [1, 0.45];

  return (
    <Animated.View pointerEvents="none" style={[styles.light, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id="spot" cx="50%" cy="0%" rx="45%" ry={ry}>
            <Stop offset="0" stopColor={color} stopOpacity={a0} />
            <Stop offset="0.45" stopColor={color} stopOpacity={a1} />
            <Stop offset="0.75" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#spot)" />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  light: { position: 'absolute', top: 0, bottom: 0, left: '-25%', width: '150%' },
});
