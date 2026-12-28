import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SynthText } from './SynthText';
import { SynthTokens } from '../tokens/SynthTokens';

/** Shown in place of a list or screen that could not be loaded. */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={styles.box} accessibilityRole="alert">
      <SynthText variant="body" color="secondary" style={styles.message}>
        {message}
      </SynthText>
      <Pressable onPress={onRetry} style={styles.button} accessibilityRole="button">
        <SynthText variant="meta" style={styles.buttonText}>
          Try again
        </SynthText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', padding: SynthTokens.spacing.lg, gap: SynthTokens.spacing.md },
  message: { textAlign: 'center' },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SynthTokens.colors.brandPink500,
  },
  buttonText: { color: SynthTokens.colors.brandPink500, fontWeight: '700' },
});
