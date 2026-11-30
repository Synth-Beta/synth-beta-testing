/**
 * "Review posted" moment (matches web TicketStub): the show drops into your passport as a
 * ticket stub, holds, then lifts away. Call showTicketStub({ artist, venue, date }) from anywhere;
 * <TicketStubHost /> is mounted once in app/_layout.tsx. Tap dismisses sooner.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, Keyframe, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { SynthTokens } from '../tokens/SynthTokens';

export type TicketStubData = { artist: string; venue?: string; date?: string };
type Shown = TicketStubData & { id: number };

let listener: ((t: Shown) => void) | null = null;
let nextId = 1;
const HOLD_MS = 2200;

export function showTicketStub(data: TicketStubData) {
  listener?.({ ...data, id: nextId++ });
}

// Drops in and flips flat, settles; exits up and faster than it came.
const DropIn = new Keyframe({
  0: { opacity: 0, transform: [{ perspective: 900 }, { translateY: -40 }, { rotateX: '-70deg' }] },
  60: { opacity: 1, transform: [{ perspective: 900 }, { translateY: 4 }, { rotateX: '6deg' }] },
  100: { opacity: 1, transform: [{ perspective: 900 }, { translateY: 0 }, { rotateX: '0deg' }] },
}).duration(560);
const LiftOut = new Keyframe({
  0: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
  100: { opacity: 0, transform: [{ translateY: -16 }, { scale: 0.97 }] },
}).duration(220);

function formatShowDate(value?: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function TicketStubHost() {
  const [stub, setStub] = useState<Shown | null>(null);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    listener = (t) => {
      setStub(t);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    };
    return () => {
      listener = null;
    };
  }, []);

  useEffect(() => {
    if (!stub) return;
    const t = setTimeout(() => setStub(null), HOLD_MS);
    return () => clearTimeout(t);
  }, [stub]);

  const date = formatShowDate(stub?.date);
  const meta = stub ? [stub.venue, date].filter(Boolean).join(' · ') : '';

  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { paddingTop: insets.top + 16 }]}>
      {stub ? (
        <Animated.View
          key={stub.id}
          entering={reduceMotion ? FadeIn.duration(200) : DropIn}
          exiting={reduceMotion ? FadeOut.duration(150) : LiftOut}
          style={styles.wrap}
        >
          <Pressable
            onPress={() => setStub(null)}
            accessibilityRole="alert"
            accessibilityLabel={`Review posted for ${stub.artist}. Added to your passport.`}
            style={styles.stub}
          >
            <Text style={styles.label}>Added to your passport</Text>
            <Text style={styles.artist} numberOfLines={1}>
              {stub.artist}
            </Text>
            {meta ? <Text style={styles.meta} numberOfLines={1}>{meta}</Text> : null}
            {/* A real ticket tears along a perforation, so this line is dashed on purpose. */}
            <View style={styles.tear} />
            <Text style={styles.admit}>Review posted</Text>
            <View style={[styles.notch, styles.notchLeft]} />
            <View style={[styles.notch, styles.notchRight]} />
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: 16 },
  stub: {
    width: '100%',
    maxWidth: 340,
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: 20,
    borderRadius: 14,
    backgroundColor: SynthTokens.colors.neutral0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: SynthTokens.colors.neutral200,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  label: { fontSize: 12, fontWeight: '600', lineHeight: 16, color: SynthTokens.colors.brandPink500 },
  artist: { fontSize: 20, fontWeight: '600', lineHeight: 24, color: SynthTokens.colors.neutral900, marginTop: 2 },
  meta: { fontSize: 14, lineHeight: 20, color: SynthTokens.colors.neutral600 },
  tear: {
    marginTop: 10,
    marginBottom: 8,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: SynthTokens.colors.neutral200,
  },
  admit: { fontSize: 12, fontWeight: '500', lineHeight: 16, color: SynthTokens.colors.neutral600 },
  notch: {
    position: 'absolute',
    bottom: 30,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: SynthTokens.colors.neutral50,
  },
  notchLeft: { left: -7 },
  notchRight: { right: -7 },
});
