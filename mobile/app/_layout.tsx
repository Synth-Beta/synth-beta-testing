import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, DeviceEventEmitter, type AppStateStatus } from 'react-native';
import { ForceUpdateScreen, useUpdateRequired } from '../src/components/ForceUpdateGate';
import { Stack, usePathname, useRouter, useSegments, type Href } from 'expo-router';
import * as Linking from 'expo-linking';
import * as QueryParams from 'expo-auth-session/build/QueryParams';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import type { Session } from '@supabase/supabase-js';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_700Bold
} from '@expo-google-fonts/inter';
import { supabase, readStoredSession, MAGIC_LINK_PENDING_KEY, MAGIC_LINK_MAX_AGE_MS } from '../src/integrations/supabase/client';
import { OnboardingService } from '../src/services/onboardingService';
import { ensureExpoPushNotificationHandler, setOpenPathForPush } from '../lib/registerPushNotifications';
import { syncExpoPushTokenWithBackend } from '../lib/pushTokenSync';
import { NotificationService } from '../src/services/notificationService';
import { CHAT_READ_EVENT } from '../src/hooks/useUnreadMessageCount';
import { useShareDeepLink } from '../lib/useShareDeepLink';
import { loadPendingShareLink } from '../lib/shareDeepLinkStorage';
import { loadPendingRewind } from '../lib/rewindDeepLinkStorage';
import {
  clearPendingProfileLink,
  loadPendingProfileLink,
} from '../lib/profileDeepLinkStorage';
import { InterestedProvider } from '../src/contexts/InterestedContext';
import { BrowseLocationProvider, BROWSE_LOCATION_STORAGE_KEY } from '../src/contexts/BrowseLocationContext';
import { APPLE_NAME_STORAGE_KEY } from '../lib/appleAuth';
import { AppLoadingSkeleton } from '../src/components/AppLoadingSkeleton';
import { ensurePublicUserProfile } from '../src/services/publicUserRecoveryService';
import { InviteService, inviteCodeFromUrl, INVITE_PENDING_KEY } from '../src/services/inviteService';
import { installAppIssueReporter, setAppIssueRoute } from '../src/services/clientIssueReporter';
import { describeEmailLinkError, needsContactEmail, notificationIdFromPushData, resolveNotificationExpoPath, SYNTH_REWIND_YEAR } from '@synth/shared';
import { ToastHost } from '../src/components/Toast';
import { TicketStubHost } from '../src/components/TicketStub';
import { StatusBar } from 'expo-status-bar';
import { loadThemePreference } from '../src/theme/themePreference';
import { SynthTokens } from '../src/tokens/SynthTokens';

Sentry.init({
  dsn: 'https://9b6672725128580d795a0d6fda5b6adb@o4510262186409984.ingest.us.sentry.io/4512364974243840',
  enabled: !__DEV__,
  // Same rate as web (src/instrument.ts).
  tracesSampleRate: 0.05,
});

installAppIssueReporter();

/**
 * Lets screens that write `contact_email` (onboarding's profile step, the
 * `/email-required` retrofit screen) tell the root layout the write succeeded,
 * without a DB round-trip — the layout's own `contactEmail` state otherwise has
 * no way to learn a save happened, since it's only fetched once per session.
 */
export const ContactEmailContext = React.createContext<{
  markContactEmailSaved: (email: string) => void;
}>({ markContactEmailSaved: () => {} });

// Hide the native splash as soon as JS is running so the skeleton takes over immediately.
void SplashScreen.hideAsync().catch(() => {});
// Before the first screen renders, so a saved dark choice doesn't flash light.
void loadThemePreference();

const ONBOARDING_STORAGE_KEY_PREFIX = 'HAS_COMPLETED_ONBOARDING:';

/** Set when a signed-out reader opens the newsletter location link, then restored after sign-in. */
let pendingProfileEdit = false;
/** Set when a signed-out reader opens /rewind from the Dec 7 email, then restored after sign-in. */
let pendingRewindLaunch: { year: number } | null = null;
/** Welcome-email /u/:username destination restored after confirm + onboarding. */
let pendingProfileUsername: string | null = null;

const homeAfterAuth = (fallback: Href): Href => {
  if (fallback !== '/(tabs)') return fallback;
  if (pendingRewindLaunch) {
    const year = pendingRewindLaunch.year;
    pendingRewindLaunch = null;
    return `/rewind?year=${year}` as Href;
  }
  if (pendingProfileEdit) {
    pendingProfileEdit = false;
    return '/profile-edit';
  }
  return fallback;
};

async function openPendingProfileIfAny(router: ReturnType<typeof useRouter>) {
  const pending =
    pendingProfileUsername
      ? { username: pendingProfileUsername }
      : await loadPendingProfileLink();
  const username = pending?.username?.trim().toLowerCase() || '';
  if (!username) return;
  pendingProfileUsername = null;
  const { data } = await supabase
    .from('users')
    .select('user_id')
    .eq('username', username)
    .maybeSingle();
  if (!data?.user_id) return;
  await clearPendingProfileLink();
  router.push(`/user/${data.user_id}` as Href);
}
const getOnboardingStorageKey = (userId: string) => `${ONBOARDING_STORAGE_KEY_PREFIX}${userId}`;
/** First wizard step — skip marketing welcome, go straight to profile setup */
const ONBOARDING_FLOW_ENTRY = '/(onboarding)/profile';
/** If `useFonts` never resolves (no error), do not block app boot forever. */
const FONT_LOAD_TIMEOUT_MS = 10_000;
/** AsyncStorage can occasionally stall on iOS; never block boot on reads. */
const STORAGE_READ_TIMEOUT_MS = 1500;

async function getStorageItemWithTimeout(key: string): Promise<string | null> {
  try {
    return await Promise.race<string | null>([
      AsyncStorage.getItem(key),
      new Promise<string | null>((resolve) =>
        setTimeout(() => resolve(null), STORAGE_READ_TIMEOUT_MS)
      ),
    ]);
  } catch {
    return null;
  }
}

function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    'Inter-Regular': Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-Bold': Inter_700Bold,
  });

  const [fontLoadTimedOut, setFontLoadTimedOut] = useState(false);

  const [storageOnboardingComplete, setStorageOnboardingComplete] = useState<boolean | null>(null);
  const [isOnboardingComplete, setIsOnboardingComplete] = useState(false);
  const [onboardingEffectiveReady, setOnboardingEffectiveReady] = useState(false);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    setAppIssueRoute(segments.join('/') || '/');
  }, [segments]);

  // Stable primitives derived from `session`. Supabase emits a NEW session object on
  // every auth event (INITIAL_SESSION / SIGNED_IN / TOKEN_REFRESHED / USER_UPDATED),
  // so keying the boot-gate effects on the raw `session` object made them re-run and
  // reset routingReady on every event — which left the app stuck on the loading logo
  // (worst for new users, whose signup fires several events in a row). Keying on these
  // primitives means the gates only re-evaluate on a real login/logout/user change.
  const sessionResolved = session !== undefined;
  const sessionUserId = session?.user?.id ?? null;

  const refreshOnboardingFromStorage = useCallback(async (userId: string): Promise<boolean> => {
    try {
      const value = await getStorageItemWithTimeout(getOnboardingStorageKey(userId));
      if (value === 'true') {
        setStorageOnboardingComplete(true);
        setIsOnboardingComplete(true);
        setOnboardingEffectiveReady(true);
        return true;
      }
    } catch {
      // ignore local storage read failures and fall through to normal routing.
    }
    return false;
  }, []);

  useEffect(() => {
    if (!sessionResolved) return;

    let cancelled = false;

    const loadOnboardingStatus = async () => {
      // Scope onboarding completion to the authenticated user so one user's
      // completion state never causes another user to skip onboarding.
      if (!sessionUserId) {
        if (!cancelled) setStorageOnboardingComplete(false);
        return;
      }

      try {
        const value = await getStorageItemWithTimeout(getOnboardingStorageKey(sessionUserId));
        if (!cancelled) setStorageOnboardingComplete(value === 'true');
      } catch {
        if (!cancelled) setStorageOnboardingComplete(false);
      }
    };

    // Intentionally do NOT reset storageOnboardingComplete to null first — that would
    // drop the boot gate to null on every token refresh. We just (re)load and set.
    void loadOnboardingStatus();

    return () => {
      cancelled = true;
    };
  }, [sessionResolved, sessionUserId]);

  useEffect(() => {
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    // A null session caused by a slow or failed token refresh is "unknown", not
    // "signed out": keep whatever we already trust (the device's saved session) and
    // only fall back to null when we had nothing. Real sign-outs arrive as SIGNED_OUT.
    const keepOrNull = () => setSession((prev) => prev ?? null);

    void (async () => {
      // Boot on the session saved on this device right away. getSession() first
      // refreshes an expired token over the network, which on slow wifi meant up to
      // 6 s of logo and then a wrong bounce to sign-in. If the server rejects the
      // saved session, supabase-js emits SIGNED_OUT and routing sends them to sign-in.
      const stored = await readStoredSession();
      if (cancelled) return;
      if (stored) setSession((prev) => (prev === undefined ? stored : prev));

      // Cap the wait for users with no saved session so boot always resolves.
      fallbackTimer = setTimeout(() => {
        if (!cancelled) keepOrNull();
      }, 6000);

      supabase.auth.getSession().then(({ data: { session: s }, error }) => {
        clearTimeout(fallbackTimer);
        if (cancelled) return;
        if (s) setSession(s);
        else if (error) keepOrNull();
        else setSession(null);
      }).catch(() => {
        clearTimeout(fallbackTimer);
        if (!cancelled) keepOrNull();
      });

      subscription = supabase.auth.onAuthStateChange((event, s) => {
        clearTimeout(fallbackTimer);
        // Device-wide keys: a pending invite or browse city must not carry over to the next account.
        if (event === 'SIGNED_OUT') {
          void AsyncStorage.multiRemove([INVITE_PENDING_KEY, BROWSE_LOCATION_STORAGE_KEY, APPLE_NAME_STORAGE_KEY]).catch(() => {});
        }
        // INITIAL_SESSION is null when the refresh failed on the network, not only
        // when signed out; don't let it override the saved session.
        if (!s && event === 'INITIAL_SESSION') keepOrNull();
        else setSession(s ?? null);
      }).data.subscription;
    })();

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
      subscription?.unsubscribe();
    };
  }, []);

  // Magic links (sign-in screen) open synth://#access_token=...; detectSessionInUrl is off
  // in React Native, so without this the link opened the app and left them on sign-in.
  const authLinkUrl = Linking.useURL();
  useEffect(() => {
    if (!authLinkUrl) return;
    // join.getsynth.app/i/CODE: keep the code even if routing bounces them to sign-in/onboarding.
    const inviteCode = inviteCodeFromUrl(authLinkUrl);
    if (inviteCode) {
      void InviteService.savePending(inviteCode);
      return;
    }
    const { params, errorCode } = QueryParams.getQueryParams(authLinkUrl);
    if (errorCode || params.error_description) {
      console.warn('[auth] sign-in link rejected', errorCode ?? params.error_description);
      const linkError = describeEmailLinkError({
        error: errorCode,
        error_code: params.error_code,
        error_description: params.error_description,
      });
      Alert.alert(
        linkError?.title ?? 'That link has expired',
        linkError?.message ?? 'Request a new link from the sign-in screen.',
      );
      return;
    }
    if (params.access_token && params.refresh_token) {
      const { access_token, refresh_token } = params;
      void (async () => {
        // Only honour a token link the user asked for on this device; otherwise any web page
        // or app could open synth://#access_token=... and sign them in as someone else.
        const requestedAt = Number(await AsyncStorage.getItem(MAGIC_LINK_PENDING_KEY).catch(() => null));
        if (!requestedAt || Date.now() - requestedAt > MAGIC_LINK_MAX_AGE_MS) {
          console.warn('[auth] ignored token link with no pending magic-link request');
          // The link still did its job server-side (email confirmed); tell them what to do next.
          Alert.alert(
            params.type === 'signup' ? 'Email confirmed' : 'Open the link on this phone',
            params.type === 'signup'
              ? 'Sign in with your email and password to continue.'
              : 'That sign-in link was requested on another device or too long ago. Request a new one here.',
          );
          return;
        }
        await AsyncStorage.removeItem(MAGIC_LINK_PENDING_KEY).catch(() => {});
        const { error } = await supabase.auth.setSession({ access_token, refresh_token });
        if (error) console.warn('[auth] sign-in link setSession failed', error.message);
      })();
    } else if (params.code) {
      void supabase.auth
        .exchangeCodeForSession(params.code)
        .then(({ error }) => error && console.warn('[auth] sign-in link code exchange failed', error.message));
    }
  }, [authLinkUrl]);

  useEffect(() => {
    if (!session?.user?.id) {
      return;
    }

    let cancelled = false;

    const recoverProfileRow = async () => {
      const result = await ensurePublicUserProfile();
      if (cancelled) return;
      if (!result.success) {
        console.error('[root] Failed to ensure public.users row:', result.error);
      }
    };

    void recoverProfileRow();

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    if (!sessionResolved) return;
    if (storageOnboardingComplete === null) return;

    if (!sessionUserId) {
      setIsOnboardingComplete(storageOnboardingComplete);
      setOnboardingEffectiveReady(true);
      setOnboardingResolvedFor(null); // same user signing back in must wait for a fresh read
      return;
    }

    let cancelled = false;

    // A server read that times out or throws means "unknown", never "not onboarded".
    // When a late answer arrives saying they ARE onboarded, correct the decision: the
    // routing effect re-runs on isOnboardingComplete, so anyone parked on the wizard by a
    // slow or failed read is pulled back into the app instead of being made to redo it.
    const applyLateAnswer = (pending: Promise<boolean>) => {
      void pending
        .then(async (late) => {
          if (cancelled || !late) return;
          setIsOnboardingComplete(true);
          try {
            await AsyncStorage.setItem(getOnboardingStorageKey(sessionUserId), 'true');
          } catch {
            /* ignore */
          }
        })
        .catch(() => {
          /* already booted on the local flag; nothing further to do */
        });
    };

    // Intentionally do NOT reset onboardingEffectiveReady to false on re-run — that
    // would drop the boot gate on every token refresh and hang the loading logo.
    // Local flag already says onboarded: boot now. The server check below still runs
    // in the background, but only to repair a lost server flag, never to gate boot.
    if (storageOnboardingComplete === true) {
      setIsOnboardingComplete(true);
      setOnboardingEffectiveReady(true);
      setOnboardingResolvedFor(sessionUserId);
    }

    void (async () => {
      try {
        // Never let a slow/hanging profile fetch block boot: fall back to the local
        // per-user flag after 4s so routingReady always resolves.
        //
        // The timeout resolves to a sentinel rather than `false`, because "the server did
        // not answer" and "the server said this user has not onboarded" are different
        // facts and only the second one justifies showing the wizard. Conflating them
        // meant a slow network plus a wiped local flag (reinstall) sent a fully onboarded
        // user back through onboarding — a transient failure causing permanent-looking
        // rework, which is the exact class of problem being ruled out here.
        const serverPromise = OnboardingService.isOnboardingCompletedInProfile(sessionUserId);
        const UNKNOWN = 'unknown' as const;
        const fromServer = await Promise.race<boolean | typeof UNKNOWN>([
          serverPromise,
          new Promise<typeof UNKNOWN>((resolve) => setTimeout(() => resolve(UNKNOWN), 4000)),
        ]);
        if (cancelled) return;

        if (fromServer === UNKNOWN) {
          // Boot on whatever the local flag says so routingReady resolves, but keep
          // listening: when the server does answer, correct the decision. The routing
          // effect re-runs on isOnboardingComplete, so someone parked on the wizard by a
          // slow answer is pulled back out into the app once the truth arrives.
          setIsOnboardingComplete(storageOnboardingComplete === true);
          applyLateAnswer(serverPromise);
          return;
        }

        const effective = storageOnboardingComplete || fromServer;
        setIsOnboardingComplete(effective);
        if (fromServer) {
          try {
            await AsyncStorage.setItem(getOnboardingStorageKey(sessionUserId), 'true');
          } catch {
            /* ignore */
          }
        } else if (storageOnboardingComplete === true) {
          // Local says onboarded, server disagrees. The only way to reach this state is a
          // completion whose server write was lost — the `.upsert()` 23502 bug shipped
          // 2026-07-26..2026-09-02 did exactly that, and left users looking fine until
          // they reinstalled and the local flag went with the app. Repair the server here
          // so the disagreement heals itself on the next launch instead of waiting for a
          // manual backfill, and so gates keyed on the server flag stop being invisible.
          OnboardingService.completeOnboarding(sessionUserId).catch((repairErr) => {
            console.warn('[root] onboarding flag repair failed', repairErr);
          });
        }
      } catch (err) {
        if (cancelled) return;
        console.warn('[root] onboarding profile fetch', err);
        setIsOnboardingComplete(storageOnboardingComplete);
        // A failed read is "unknown" too. Retry once so a blip is not the reason an
        // onboarded user is sent back through the wizard.
        applyLateAnswer(OnboardingService.isOnboardingCompletedInProfile(sessionUserId));
      } finally {
        if (!cancelled) {
          setOnboardingEffectiveReady(true);
          setOnboardingResolvedFor(sessionUserId);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sessionResolved, sessionUserId, storageOnboardingComplete]);

  // Which signed-in user the onboarding read above answered for. A fresh sign-in keeps
  // onboardingEffectiveReady=true from the signed-out pass, so without this the wizard could
  // flash before the server said they had already onboarded. Keyed on the id, so token refreshes don't re-gate.
  const [onboardingResolvedFor, setOnboardingResolvedFor] = useState<string | null>(null);

  const updateRequired = useUpdateRequired();
  const [contactEmail, setContactEmail] = useState<string | null>(null);
  // Routing waits for this so a saved contact email isn't mistaken for a missing one on
  // cold start (which bounced Apple relay users to /email-required and dropped deep links).
  const [contactEmailLoaded, setContactEmailLoaded] = useState(false);
  const [contactEmailLookupFailed, setContactEmailLookupFailed] = useState(false);

  useEffect(() => {
    setContactEmailLoaded(false);
    setContactEmailLookupFailed(false);
    setContactEmail(null); // new user: never carry the previous account's email
    if (!sessionUserId) return;
    let cancelled = false;
    // Routing waits on this read and the client has no fetch timeout: cap it like the onboarding read.
    // Only routing waits 4s. A late answer may only ADD a found email: a late "missing"
    // must not yank someone to /email-required mid-session or wipe an email they just saved.
    let timedOut = false;
    const timeout = setTimeout(() => {
      if (cancelled) return;
      timedOut = true;
      setContactEmailLookupFailed(true);
      setContactEmailLoaded(true);
    }, 4000);
    supabase
      .from('users')
      .select('contact_email')
      .eq('user_id', sessionUserId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        clearTimeout(timeout);
        // A failed read is "unknown", never "missing": don't strand them on the email screen.
        if (timedOut) {
          if (data?.contact_email) {
            setContactEmail(prev => prev ?? data.contact_email);
            setContactEmailLookupFailed(false);
          }
          return;
        }
        setContactEmailLookupFailed(!!error);
        setContactEmail(prev => prev ?? data?.contact_email ?? null);
        setContactEmailLoaded(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [sessionUserId]);

  const markContactEmailSaved = useCallback((email: string) => {
    setContactEmail(email);
  }, []);

  useEffect(() => {
    ensureExpoPushNotificationHandler();
  }, []);

  useEffect(() => {
    setOpenPathForPush(pathname);
  }, [pathname]);

  useEffect(() => {
    if (fontError) {
      console.warn('[root] Inter fonts failed to load; continuing with system fonts', fontError);
    }
  }, [fontError]);

  useEffect(() => {
    if (fontsLoaded || fontError) return;
    const t = setTimeout(() => {
      console.warn('[root] Inter fonts still loading after timeout; continuing with system fonts');
      setFontLoadTimedOut(true);
    }, FONT_LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [fontsLoaded, fontError]);

  const fontsReady = fontsLoaded || Boolean(fontError) || fontLoadTimedOut;

  const routingReady =
    fontsReady &&
    session !== undefined &&
    storageOnboardingComplete !== null &&
    onboardingEffectiveReady &&
    (!sessionUserId || (contactEmailLoaded && onboardingResolvedFor === sessionUserId));

  // Deliberately NOT gated on `isOnboardingComplete`. Whether we can reach someone by
  // email has nothing to do with whether they finished the wizard, and coupling the two
  // made the gate invisible to the exact people it exists for: anyone who onboarded
  // before contact-email collection was added to the profile step (2026-08-07), plus
  // anyone whose completion flag was lost. Onboarding still wins on every routing
  // branch below, so an unfinished user is sent to the wizard, never here.
  const needsEmail = Boolean(
    session?.user && !contactEmailLookupFailed && needsContactEmail(session.user, contactEmail)
  );

  // SplashScreen is hidden immediately on JS mount (see top of file).
  // No further hide call needed here.

  useEffect(() => {
    if (!session?.user) return;
    const userId = session.user.id;

    syncExpoPushTokenWithBackend().catch((err) => {
      console.warn('[push] token sync failed on sign-in', err);
    });

    // Sync the system badge with DB unread counts on login/boot.
    // This prevents the icon from getting stuck at an old value.
    void (async () => {
      try {
        const unread = await NotificationService.getUnreadCount(userId);
        await Notifications.setBadgeCountAsync(unread);
      } catch {
        /* best-effort */
      }
    })();
    // By person, not session object: that changes on every token refresh and twice at launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  // Re-register the push token whenever the app returns to the foreground. This is
  // the main lever for token COVERAGE: it catches users who enabled notifications
  // in iOS Settings after a denial, whose Expo token rotated, or whose first
  // registration failed silently — without it, a user who fixes their permission
  // never gets a token until the next cold launch. Throttled so a quick
  // background/foreground bounce doesn't spam the RPC.
  const lastPushSyncRef = useRef(0);
  useEffect(() => {
    const maybeSync = (state: AppStateStatus) => {
      if (state !== 'active') return;
      if (!session?.user) return;
      const now = Date.now();
      if (now - lastPushSyncRef.current < 60_000) return; // at most once/min
      lastPushSyncRef.current = now;
      syncExpoPushTokenWithBackend().catch((err) => {
        console.warn('[push] token re-sync on foreground failed', err);
      });
    };
    const sub = AppState.addEventListener('change', maybeSync);
    return () => sub.remove();
  }, [session]);

  // Reading a chat clears its notifications in the database, so bring the app icon's number
  // down with it. Also on return to the app: things may have been read on the web meanwhile.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;
    const refresh = () => void NotificationService.syncExpoBadgeToUnread(userId);
    const chatRead = DeviceEventEmitter.addListener(CHAT_READ_EVENT, refresh);
    const opened = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      chatRead.remove();
      opened.remove();
    };
  }, [session?.user?.id]);

  // Log app opens (cold start + every foreground) for the churn-score re-engagement
  // pushes. The RPC collapses opens within 30 min server-side, so no client throttle.
  useEffect(() => {
    if (!session?.user) return;
    const recordOpen = () => {
      supabase.rpc('record_app_open').then(({ error }) => {
        if (error) console.warn('[churn] record_app_open failed', error.message);
      });
    };
    recordOpen();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') recordOpen();
    });
    return () => sub.remove();
  }, [session?.user?.id]);

  useShareDeepLink(Boolean(session?.user && isOnboardingComplete));

  // Push taps: open the screen the notification is about. Cold-start taps wait
  // until routing has landed the user in the app, or the guard would overwrite them.
  const appReadyForPushNav = Boolean(routingReady && session?.user && isOnboardingComplete && !needsEmail);
  const pendingPushPathRef = useRef<string | null>(null);
  const handledPushIdsRef = useRef(new Set<string>());
  useEffect(() => {
    const onResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handledPushIdsRef.current.has(id)) return;
      handledPushIdsRef.current.add(id);
      // Otherwise the next normal launch would replay this tap.
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      const data = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
      // Opening it from the lock screen counts as reading it, same as tapping it in the list.
      const notificationId = notificationIdFromPushData(data);
      if (notificationId) void NotificationService.markAsRead(notificationId);
      const dest = resolveNotificationExpoPath(String(data.type ?? ''), data);
      if (!dest) return;
      if (appReadyForPushNav) router.push(dest.path as never);
      else pendingPushPathRef.current = dest.path;
    };
    void Notifications.getLastNotificationResponseAsync().then(onResponse).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(onResponse);
    return () => sub.remove();
  }, [appReadyForPushNav, router]);
  useEffect(() => {
    if (!appReadyForPushNav || !pendingPushPathRef.current) return;
    const path = pendingPushPathRef.current;
    pendingPushPathRef.current = null;
    // Let the guard's replace('/(tabs)') settle first so the tab stays under the pushed screen.
    const t = setTimeout(() => router.push(path as never), 300);
    return () => clearTimeout(t);
  }, [appReadyForPushNav, router]);

  useEffect(() => {
    if (!routingReady) return;

    const seg0 = segments[0];

    // `useSegments()` can be empty at `/` before `app/index.tsx` resolves — otherwise no branch matches and the UI can stall.
    if (seg0 === undefined) {
      void (async () => {
        const pendingShare = await loadPendingShareLink();
        // Let useShareDeepLink route to /event or /review instead of overwriting with home.
        if (pendingShare && session && isOnboardingComplete) {
          return;
        }
        if (!session) {
          router.replace('/(auth)/sign-in');
        } else if (!isOnboardingComplete) {
          router.replace(ONBOARDING_FLOW_ENTRY);
        } else if (needsEmail) {
          router.replace('/email-required');
        } else {
          router.replace('/(tabs)');
        }
      })();
      return;
    }

    const inAuth = seg0 === '(auth)';
    const inOnboarding = seg0 === '(onboarding)';
    const inEmailRequired = seg0 === 'email-required';
    const needsAuth =
      seg0 === '(tabs)' ||
      seg0 === 'chat' ||
      seg0 === 'chat-members' ||
      seg0 === 'event' ||
      seg0 === 'review' ||
      seg0 === 'notifications' ||
      seg0 === 'friend-requests' ||
      seg0 === 'profile-friends' ||
      seg0 === 'profile-following' ||
      seg0 === 'entity-followers' ||
      seg0 === 'stats' ||
      seg0 === 'modal' ||
      seg0 === 'profile-edit' ||
      (seg0 as string) === 'rewind' ||
      seg0 === 'my-events' ||
      seg0 === 'settings' ||
      seg0 === 'app-menu' ||
      seg0 === 'admin' || // TOP SECRET Lauren-only; still requires auth before gate
      seg0 === 'connect' ||
      seg0 === 'user' ||
      (seg0 as string) === 'u' ||
      seg0 === 'artist' ||
      seg0 === 'venue' ||
      (seg0 as string) === 'i'; // new route: typed-routes list regenerates on next expo start

    if (!session && seg0 === 'profile-edit') pendingProfileEdit = true;
    if (!session && (seg0 as string) === 'u') {
      const usernameSeg = String(segments[1] || '')
        .trim()
        .toLowerCase()
        .replace(/^@+/, '');
      if (usernameSeg) {
        pendingProfileUsername = usernameSeg;
        void loadPendingProfileLink().then((pending) => {
          if (pending?.username) pendingProfileUsername = pending.username;
        });
      }
    }
    if (!session && (seg0 as string) === 'rewind') {
      pendingRewindLaunch = { year: SYNTH_REWIND_YEAR };
      void loadPendingRewind().then((pending) => {
        if (pending?.year) pendingRewindLaunch = { year: pending.year };
      });
    }

    if (!session && needsAuth) {
      router.replace('/(auth)/sign-in');
      return;
    }

    // Synth Rewind is allowed for incomplete onboarding / missing email — do not
    // unlock other protected screens, only this immersive experience.
    const onRewind = (seg0 as string) === 'rewind';

    // `inEmailRequired` is included so that now that `needsEmail` no longer implies a
    // finished wizard, someone unfinished can never be parked on the email gate.
    if (!isOnboardingComplete && (needsAuth || inEmailRequired) && session && !onRewind) {
      void (async () => {
        const reconciled = sessionUserId ? await refreshOnboardingFromStorage(sessionUserId) : false;
        if (!reconciled) {
          router.replace(ONBOARDING_FLOW_ENTRY);
        }
      })();
      return;
    }

    if (needsEmail && needsAuth && session && !inEmailRequired && !onRewind) {
      router.replace('/email-required');
      return;
    }

    if (session && inAuth) {
      router.replace(homeAfterAuth(!isOnboardingComplete ? ONBOARDING_FLOW_ENTRY : needsEmail ? '/email-required' : '/(tabs)'));
      // Existing account that opened an invite link while signed out: the code was saved, but
      // only new-user onboarding read it, so the invite was silently dropped. Show it now.
      if (isOnboardingComplete && !needsEmail) {
        void InviteService.getPending().then((code) => {
          if (code) router.push(`/i/${code}` as Href);
        });
        void loadPendingRewind().then((pending) => {
          if (pending?.autoLaunch) {
            pendingRewindLaunch = { year: pending.year };
            router.replace(`/rewind?year=${pending.year}` as Href);
          }
        });
        void openPendingProfileIfAny(router);
      }
      return;
    }

    if (isOnboardingComplete && inOnboarding) {
      if (session) {
        router.replace(homeAfterAuth(needsEmail ? '/email-required' : '/(tabs)'));
        if (!needsEmail) void openPendingProfileIfAny(router);
      } else {
        router.replace('/(auth)/sign-in');
      }
      return;
    }

    if (inEmailRequired && !needsEmail) {
      router.replace(session ? homeAfterAuth('/(tabs)') : '/(auth)/sign-in');
      // Finishing onboarding sends Apple relay users here, which skipped the invite onboarding saved.
      if (session && isOnboardingComplete) {
        void InviteService.getPending().then((code) => {
          if (code) router.push(`/i/${code}?welcome=1` as Href);
        });
        void openPendingProfileIfAny(router);
      }
      return;
    }

    if (!isOnboardingComplete && !inOnboarding && !inAuth) {
      if (session) {
        void (async () => {
          const reconciled = sessionUserId ? await refreshOnboardingFromStorage(sessionUserId) : false;
          if (!reconciled) {
            router.replace(ONBOARDING_FLOW_ENTRY);
          }
        })();
      } else {
        router.replace('/(auth)/sign-in');
      }
    }
  }, [routingReady, isOnboardingComplete, session, segments, router, sessionUserId, refreshOnboardingFromStorage, needsEmail]);

  if (updateRequired) {
    return <ForceUpdateScreen />;
  }

  if (!routingReady) {
    return <AppLoadingSkeleton />;
  }

  return (
    <ContactEmailContext.Provider value={{ markContactEmailSaved }}>
    <InterestedProvider>
    <BrowseLocationProvider enabled={Boolean(sessionUserId) && isOnboardingComplete === true}>
    <StatusBar style="auto" />
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: SynthTokens.colors.neutral50 } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="(onboarding)" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="email-required" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="(auth)" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="profile-edit" options={{ headerShown: false }} />
      <Stack.Screen name="rewind" options={{ headerShown: false, animation: 'fade' }} />
      <Stack.Screen name="my-events" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="app-menu" options={{ headerShown: false, animation: 'slide_from_right' }} />
      {/* TOP SECRET: Lauren-only admin WebView. Route is fail-safe gated in admin.tsx. */}
      <Stack.Screen name="admin" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="i/[code]" options={{ headerShown: false, gestureEnabled: false }} />
    </Stack>
    <TicketStubHost />
    <ToastHost />
    </BrowseLocationProvider>
    </InterestedProvider>
    </ContactEmailContext.Provider>
  );
}

export default Sentry.wrap(RootLayout);
