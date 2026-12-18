/**
 * App entry loading: the Synth mark found by a stage light, a level meter while the session
 * and fonts load (matches web SynthStageLoader). Background matches app.json splash so the
 * native splash hands over without a flash.
 */
import React from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Easing, FadeIn } from 'react-native-reanimated';
import { StageLight } from './StageLight';
import { LevelMeter } from './LevelMeter';

// Must match app.json splash.backgroundColor exactly.
const SPLASH_BG = '#FDF2F8';

export function AppLoadingSkeleton() {
  return (
    <View style={styles.root} accessibilityRole="progressbar" accessibilityLabel="Loading Synth">
      <StatusBar barStyle="dark-content" backgroundColor={SPLASH_BG} />
      <StageLight find ry="62%" tone="light" />
      <Animated.View entering={FadeIn.delay(200).duration(250).easing(Easing.out(Easing.cubic))} style={styles.center}>
        <Image source={require('../../assets/images/splash-icon.png')} style={styles.logo} contentFit="contain" />
        <LevelMeter />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SPLASH_BG, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  center: { alignItems: 'center', gap: 20 },
  logo: { width: 72, height: 72, borderRadius: 18 },
});
