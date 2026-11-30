/**
 * Five-bar level meter: the loading state for a music app (matches web .synth-meter).
 * Each bar on its own tempo so the pattern never visibly repeats; frozen at uneven heights under Reduce Motion.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { SynthTokens } from '../tokens/SynthTokens';

const BARS = [
  { ms: 620, delay: 0, rest: 0.45 },
  { ms: 480, delay: 110, rest: 0.8 },
  { ms: 710, delay: 60, rest: 0.6 },
  { ms: 540, delay: 200, rest: 1 },
  { ms: 660, delay: 30, rest: 0.35 },
];

function Bar({ ms, delay, rest }: (typeof BARS)[number]) {
  const reduceMotion = useReducedMotion();
  const s = useSharedValue(reduceMotion ? rest : 0.2);
  useEffect(() => {
    if (reduceMotion) return;
    s.value = withDelay(delay, withRepeat(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [delay, ms, reduceMotion, s]);
  // Scale from the bottom: shift up by half the lost height.
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - s.value) * 10 }, { scaleY: s.value }],
  }));
  return <Animated.View style={[styles.bar, style]} />;
}

export function LevelMeter() {
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {BARS.map((b, i) => (
        <Bar key={i} {...b} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 20 },
  bar: { width: 4, height: 20, borderRadius: 2, backgroundColor: SynthTokens.colors.brandPink500 },
});
