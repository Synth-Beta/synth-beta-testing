import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import {
  SYNTH_REWIND_YEAR,
  buildRewindAppUrl,
  defaultRewindYear,
  type PendingRewind,
} from '@synth/shared';
import { getExpoSiteUrl } from '../src/utils/siteUrl';
import { withSessionHash } from '../src/services/streamingSyncActions';
import { clearPendingRewind, storePendingRewind } from '../lib/rewindDeepLinkStorage';

/**
 * Native entry for Synth Rewind. Opens the authenticated web experience
 * (preserves kit CSS/design) via session bridge — same pattern as streaming stats.
 */
export default function RewindScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ year?: string | string[] }>();
  const yearParam = Array.isArray(params.year) ? params.year[0] : params.year;
  const year = defaultRewindYear(yearParam ? Number(yearParam) : SYNTH_REWIND_YEAR);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const pending: PendingRewind = { year, autoLaunch: true };
    void storePendingRewind(pending);
  }, [year]);

  const openRewind = useCallback(async () => {
    setOpening(true);
    setError(null);
    try {
      const base = getExpoSiteUrl().replace(/\/+$/, '');
      const target = `${base}/rewind/${encodeURIComponent(String(year))}`;
      const bridged = await withSessionHash(target);
      await WebBrowser.openBrowserAsync(bridged || buildRewindAppUrl(year), {
        enableBarCollapsing: true,
        showTitle: true,
        dismissButtonStyle: 'close',
      });
      await clearPendingRewind();
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open Rewind.');
    } finally {
      setOpening(false);
    }
  }, [router, year]);

  useEffect(() => {
    void openRewind();
  }, [openRewind]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <Text style={styles.kicker}>SYNTH REWIND {year}</Text>
      <Text style={styles.title}>Opening your year in live music…</Text>
      {opening ? <ActivityIndicator color="#FFFFFF" size="large" style={{ marginTop: 24 }} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.cta} onPress={() => void openRewind()} disabled={opening}>
        <Text style={styles.ctaLabel}>{opening ? 'Opening…' : 'Open Rewind'}</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/(tabs)');
        }}
        hitSlop={12}
      >
        <Text style={styles.close}>Close</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#CC2486',
    paddingHorizontal: 24,
    justifyContent: 'center',
  },
  kicker: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
  },
  title: {
    marginTop: 16,
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -1,
  },
  error: {
    marginTop: 16,
    color: '#FFFFFF',
    fontSize: 15,
  },
  cta: {
    marginTop: 28,
    backgroundColor: '#0E0E0E',
    borderRadius: 10,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  ctaLabel: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  close: {
    marginTop: 20,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
