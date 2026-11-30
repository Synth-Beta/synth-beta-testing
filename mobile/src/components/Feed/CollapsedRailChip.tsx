/**
 * Once "People you may know" scrolls past, it folds into a small avatar chip pinned under the
 * header (matches web CollapsedRailChip); tapping it scrolls back to the rail.
 */
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { ChevronUp } from 'lucide-react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SynthTokens } from '../../tokens/SynthTokens';
import type { FriendSuggestion } from '../../services/homeFeedService';

export function CollapsedRailChip({
  visible,
  suggestions,
  onPress,
}: {
  visible: boolean;
  suggestions: FriendSuggestion[];
  onPress: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(visible ? 1 : 0, {
      duration: visible ? 200 : 150,
      easing: Easing.bezier(0.32, 0.72, 0, 1),
    });
  }, [visible, p]);
  const style = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: reduceMotion ? [] : [{ translateY: (1 - p.value) * -8 }, { scale: 0.96 + p.value * 0.04 }],
  }));

  const faces = suggestions.slice(0, 3);
  if (faces.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={styles.dock}>
      <Animated.View style={style} pointerEvents={visible ? 'auto' : 'none'}>
        <Pressable
          onPress={onPress}
          style={styles.chip}
          accessibilityRole="button"
          accessibilityLabel="People you may know. Scroll back up"
          accessibilityElementsHidden={!visible}
        >
          <View style={styles.faces}>
            {faces.map((s, i) => (
              <View key={s.user_id} style={[styles.face, i > 0 && styles.faceOverlap]}>
                {s.avatar_url ? (
                  <Image source={{ uri: s.avatar_url }} style={styles.faceImg} contentFit="cover" />
                ) : (
                  <Text style={styles.initial}>{(s.name || '?').trim().charAt(0).toUpperCase()}</Text>
                )}
              </View>
            ))}
          </View>
          <Text style={styles.label}>People you may know</Text>
          <ChevronUp size={16} color={SynthTokens.colors.neutral400} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', top: 8, left: 0, right: 0, alignItems: 'center', zIndex: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 18,
    backgroundColor: SynthTokens.colors.neutral0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: SynthTokens.colors.neutral200,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  faces: { flexDirection: 'row' },
  face: {
    width: 24,
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: SynthTokens.colors.neutral0,
    backgroundColor: SynthTokens.colors.brandPink050,
    alignItems: 'center',
    justifyContent: 'center',
  },
  faceOverlap: { marginLeft: -8 },
  faceImg: { width: '100%', height: '100%' },
  initial: { fontSize: 11, fontWeight: '600', color: SynthTokens.colors.brandPink500 },
  label: { fontSize: 13, fontWeight: '600', color: SynthTokens.colors.neutral900 },
});
