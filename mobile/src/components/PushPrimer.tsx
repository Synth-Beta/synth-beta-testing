import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BellRing } from 'lucide-react-native';
import { SynthText } from './SynthText';
import { SynthButton } from './SynthButton';
import { SynthTokens } from '../tokens/SynthTokens';
import { supabase } from '../integrations/supabase/client';
import { getNotificationPermissionStatus } from '../../lib/registerPushNotifications';
import { syncExpoPushTokenWithBackend } from '../../lib/pushTokenSync';
import { trackPushPrimer } from '../services/onboardingTelemetry';
import { shouldAutoOpenFeatureTour } from '../../lib/featureTour';
import { isTourActive } from '../../lib/tourProgress';
import {
  PushPrimerReason,
  loadPrimerState,
  onFeatureTourClosed,
  onPushPrimerRequest,
  primerAllowed,
  recordPrimerShown,
  requestPushPrimer,
} from '../../lib/pushPrimer';
import { overlaySheetBottomPadding } from './navigation/SynthTabBar';

// How long someone uses the app (after the tour) before the session-based ask.
const SESSION_DELAY_MS = 45_000;
// Never asked on this device (e.g. onboarded on web, first app open): ask almost right away.
// Most signups onboard on web and never see the onboarding ask; 45s lost most of them.
const FIRST_ASK_DELAY_MS = 4_000;

export const PUSH_PRIMER_COPY: Record<PushPrimerReason, { title: string; body: string }> = {
  onboarding: {
    title: 'Know the moment they announce',
    body: 'Turn on notifications to hear when your artists announce shows near you, and get reminders before shows you save.',
  },
  interested: {
    title: 'Get a reminder before the show',
    body: 'We’ll ping you a week before and the day before, and when artists you follow announce shows near you.',
  },
  session: {
    title: 'Never miss a show',
    body: 'Get a heads-up when artists you follow announce shows near you, plus reminders for shows you save.',
  },
};

/** Mounted once in the tab layout, so it only ever runs after onboarding. */
export function PushPrimer() {
  const [reason, setReason] = useState<PushPrimerReason | null>(null);
  const busy = useRef(false);

  const tryShow = useCallback(async (r: PushPrimerReason) => {
    // Never on top of the app tour; the session ask restarts when the tour closes.
    if (busy.current || isTourActive()) return;
    busy.current = true;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) return;
      const permission = await getNotificationPermissionStatus();
      if (permission !== 'undetermined') return; // granted: already syncing; denied: iOS won't re-ask
      const state = await loadPrimerState(userId);
      if (!primerAllowed(state, Date.now())) return;
      await recordPrimerShown(userId, state);
      trackPushPrimer('shown', r);
      setReason(r);
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => onPushPrimerRequest(r => void tryShow(r)), [tryShow]);

  // Session ask: 45s into using the app (4s if never asked here), once the tour is out of the way.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const start = async () => {
      if (timer) clearTimeout(timer);
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId || cancelled) return;
      const { count } = await loadPrimerState(userId);
      if (cancelled) return;
      timer = setTimeout(() => requestPushPrimer('session'), count === 0 ? FIRST_ASK_DELAY_MS : SESSION_DELAY_MS);
    };
    const off = onFeatureTourClosed(() => void start());
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      // Tour about to open: wait for onFeatureTourClosed instead.
      if (session?.user && !(await shouldAutoOpenFeatureTour(session.user))) void start();
    })();
    return () => {
      cancelled = true;
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const close = () => {
    if (reason) trackPushPrimer('declined', reason);
    setReason(null);
  };
  const enable = async () => {
    if (reason) trackPushPrimer('accepted', reason);
    setReason(null);
    await syncExpoPushTokenWithBackend({ prompt: true });
  };

  if (!reason) return null;
  return <PushPrimerSheet reason={reason} onEnable={() => void enable()} onDismiss={close} />;
}

/** The soft-ask sheet itself; also shown at the end of onboarding (artists step). */
export function PushPrimerSheet({
  reason,
  title: titleOverride,
  onEnable,
  onDismiss,
}: {
  reason: PushPrimerReason;
  /** Personalized headline (e.g. the artists just picked); falls back to the reason's copy. */
  title?: string;
  onEnable: () => void;
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { title: defaultTitle, body } = PUSH_PRIMER_COPY[reason];
  const title = titleOverride || defaultTitle;
  return (
    <Modal transparent animationType="slide" visible onRequestClose={onDismiss}>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onDismiss} accessibilityLabel="Dismiss" />
        <View style={[styles.sheet, { paddingBottom: overlaySheetBottomPadding(insets.bottom) }]}>
          <View style={styles.iconWrap}>
            <BellRing size={28} color={SynthTokens.colors.brandPink500} />
          </View>
          <SynthText variant="h2" style={styles.title} accessibilityRole="header">{title}</SynthText>
          <SynthText variant="meta" color="secondary" style={styles.body}>{body}</SynthText>
          <SynthButton title="Turn on notifications" variant="primary" onPress={onEnable} style={styles.button} />
          <SynthButton title="Not now" variant="ghost" onPress={onDismiss} style={styles.button} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: SynthTokens.colors.overlay50,
  },
  sheet: {
    backgroundColor: SynthTokens.colors.neutral0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: SynthTokens.spacing.lg,
    paddingTop: SynthTokens.spacing.lg,
    gap: SynthTokens.spacing.sm,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: SynthTokens.colors.brandPink050,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SynthTokens.spacing.sm,
  },
  title: {},
  body: { marginBottom: SynthTokens.spacing.sm },
  button: { width: '100%' },
});
