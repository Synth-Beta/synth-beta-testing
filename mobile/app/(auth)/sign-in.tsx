import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PressableScale, useShake } from '../../src/motion';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import {
  PASSWORD_RULES_HINT,
  RESEND_COOLDOWN_SECONDS,
  describeSignupAuthError,
  getAuthRedirectOrigin,
  isEmailNotConfirmedError,
  signupFormError,
} from '@synth/shared';
import { EmailVerificationPending, type ResendResult } from '../../src/components/auth/EmailVerificationPending';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isSupabaseConfigured, MAGIC_LINK_PENDING_KEY, supabase } from '../../src/integrations/supabase/client';
import { getAppleSignInCredential, persistAppleDisplayName, saveAppleNameLocally } from '../../lib/appleAuth';
import { AppleLogoGlyph } from '../../src/components/auth/AppleLogoGlyph';
import { HorizonGlow } from '../../src/components/auth/HorizonGlow';
import { useDarkMode } from '../../src/theme/themePreference';
import {
  AndroidGoogleSignInPlaceholder,
  AndroidGoogleSignInRow,
} from '../../src/components/auth/AndroidGoogleSignInRow';

/** Matches web `Auth.tsx` primary / link pink. */
const AUTH_PINK = '#FF3399';
/** The screen is always night: a stage under lights, in both themes. */
const INK = '#0E0E0E';
const SHEET = '#1B1918';
const PAPER = '#FFFDFA';
const MUTED = 'rgba(255,253,250,0.72)';
const LAST_USED_KEY = 'synth_last_auth_method';
type Method = 'apple' | 'google' | 'email';

/* Sheet: 280ms in on the iOS sheet curve, exit ~30% faster. */
const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
const SHEET_IN_MS = 280;
const SHEET_OUT_MS = 200;

const COLORS = {
  dark: {
    ink: INK, text: PAPER, muted: MUTED, sheet: SHEET, field: '#121110',
    fieldBorder: 'rgba(255,253,250,0.18)', placeholder: 'rgba(255,253,250,0.45)',
    main: PAPER, mainText: INK, quiet: 'rgba(255,253,250,0.10)', quietBorder: 'rgba(255,253,250,0.18)',
    error: '#F07167',
    badge: '#3A3634',
  },
  light: {
    ink: PAPER, text: INK, muted: '#5E5A55', sheet: '#FFFFFF', field: '#FBF9F6',
    fieldBorder: 'rgba(14,14,14,0.14)', placeholder: '#8A857F',
    main: INK, mainText: PAPER, quiet: 'rgba(14,14,14,0.05)', quietBorder: 'rgba(14,14,14,0.14)',
    error: '#C62828',
    badge: '#0E0E0E',
  },
};

WebBrowser.maybeCompleteAuthSession();

/** Neutral, not pink: the accent is kept for the one main action (Von Restorff). */
function LastUsedBadge({ color }: { color: string }) {
  return (
    <View pointerEvents="none" style={[styles.badge, { backgroundColor: color }]}>
      <Text style={styles.badgeText}>Last used</Text>
    </View>
  );
}

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  // Sheet rides the keyboard on the UI thread. KeyboardAvoidingView missed the autoFocus
  // keyboard (it opens before KAV has measured itself), leaving the form under the keys.
  const keyboard = useAnimatedKeyboard();
  const sheetBottomPad = Math.max(insets.bottom, 16) + 8;
  const sheetKeyboardStyle = useAnimatedStyle(() => {
    const k = keyboard.height.value;
    return {
      marginBottom: k,
      paddingBottom: Math.max(16, sheetBottomPad - k),
      maxHeight: winH - k - insets.top - 12,
    };
  });
  const reduceMotion = useReducedMotion();
  const { isDark } = useDarkMode();
  const c = isDark ? COLORS.dark : COLORS.light;
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [emailOpen, setEmailOpen] = useState(false);
  const [lastUsed, setLastUsed] = useState<Method | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ email: string; notice: string | null; cooldownSeconds: number } | null>(null);
  const { shake, shakeStyle } = useShake();

  // Wiggle the email/password fields whenever a new error appears (wrong password, taken email…).
  useEffect(() => {
    if (error) shake();
  }, [error, shake]);

  useEffect(() => {
    AsyncStorage.getItem(LAST_USED_KEY)
      .then((v) => {
        if (v === 'apple' || v === 'google' || v === 'email') setLastUsed(v);
        // Never signed in on this phone: most likely a new user, so open the email form in sign-up.
        else setMode('signup');
      })
      .catch(() => {});
  }, []);

  const rememberMethod = useCallback((m: Method) => {
    // Peak-end: the one moment that should feel good gets a success tick, paired with the screen changing.
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setLastUsed(m);
    AsyncStorage.setItem(LAST_USED_KEY, m).catch(() => {});
  }, []);
  const rememberGoogle = useCallback(() => rememberMethod('google'), [rememberMethod]);

  // Android back closes the email sheet before leaving the screen.
  useEffect(() => {
    if (!emailOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setEmailOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [emailOpen]);

  const androidGoogleClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim();
  const webGoogleClientId =
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || androidGoogleClientId;
  const googleAndroidReady = Boolean(androidGoogleClientId && webGoogleClientId);

  useEffect(() => {
    setError(null);
    setMessage(null);
  }, [mode]);

  const openEmail = () => {
    setError(null);
    setMessage(null);
    setEmailOpen(true);
  };

  const ensureConfigured = () => {
    if (isSupabaseConfigured) return true;
    setError('Mobile auth is not configured yet. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.');
    setMessage(null);
    return false;
  };

  const formatAuthError = (err: unknown): string => {
    if (err instanceof Error) {
      const msg = err.message;
      // Supabase returns opaque messages in some cases — map to friendly text
      if (msg.includes('Invalid login credentials') || msg.includes('invalid_credentials')) {
        return 'Incorrect email or password. New to Synth? Tap "Create an account" below.';
      }
      if (msg.includes('Email not confirmed')) {
        return 'Please confirm your email before signing in. Check your inbox.';
      }
      if (msg.includes('fetch') || msg.toLowerCase().includes('network')) {
        return 'Network error — check your internet connection and try again.';
      }
      if (msg === 'type: default' || msg.startsWith('{') || msg.length > 200) {
        return 'Something went wrong. Check your connection and try again.';
      }
      return msg;
    }
    return 'Something went wrong. Please try again.';
  };

  const onSignInPassword = async () => {
    // The keyboard's Go key bypasses the disabled button; one request at a time.
    if (loading || !ensureConfigured()) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (e) throw e;
      rememberMethod('email');
    } catch (err: unknown) {
      if (isEmailNotConfirmedError(err)) {
        setPending({ email: email.trim(), notice: 'Confirm your email to finish signing in.', cooldownSeconds: 0 });
        return;
      }
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  // The confirmation link opens the app (synth://#access_token=…&type=signup) and the root
  // layout signs them in. It only trusts token links this device asked for, so mark it.
  const confirmationRedirect = () => Linking.createURL('/', { scheme: 'synth' });
  const markEmailLinkRequested = () =>
    AsyncStorage.setItem(MAGIC_LINK_PENDING_KEY, String(Date.now())).catch(() => {});

  const onSignUpPassword = async () => {
    if (loading || !ensureConfigured()) return;
    const formError = signupFormError(email, password);
    if (formError) {
      setError(formError);
      setMessage(null);
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    const signupEmail = email.trim();
    try {
      await markEmailLinkRequested();
      const { data, error: e } = await supabase.auth.signUp({
        email: signupEmail,
        password,
        options: {
          emailRedirectTo: confirmationRedirect(),
          data: { name: name.trim() || undefined },
        },
      });
      if (e) throw e;
      rememberMethod('email');
      // With a session the root layout takes over. Without one they must confirm first.
      // An already-confirmed email also lands here (no identities, nothing sent): the
      // check-email state offers Sign in, so we never reveal whether the email exists.
      if (!data.session) {
        setPending({ email: signupEmail, notice: null, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
      }
    } catch (err: unknown) {
      const described = describeSignupAuthError(err);
      if (described.kind === 'recently_sent') {
        setPending({
          email: signupEmail,
          notice: null,
          cooldownSeconds: described.retryAfterSeconds ?? RESEND_COOLDOWN_SECONDS,
        });
        return;
      }
      setError(described.kind === 'unknown' ? formatAuthError(err) : described.message);
    } finally {
      setLoading(false);
    }
  };

  const onResendConfirmation = async (): Promise<ResendResult> => {
    if (!pending) return { ok: false, message: 'Enter your email to get a new link.' };
    try {
      await markEmailLinkRequested();
      const { error: e } = await supabase.auth.resend({
        type: 'signup',
        email: pending.email,
        options: { emailRedirectTo: confirmationRedirect() },
      });
      if (!e) return { ok: true };
      const described = describeSignupAuthError(e);
      return {
        ok: false,
        message: described.kind === 'unknown' ? "We couldn't resend the email. Please try again." : described.message,
        retryAfterSeconds: described.retryAfterSeconds,
      };
    } catch (err: unknown) {
      return { ok: false, message: describeSignupAuthError(err).message };
    }
  };

  // If they confirmed somewhere the link couldn't reach the app (another device, or the
  // browser), coming back signs them in with what they typed and onboarding starts.
  useEffect(() => {
    if (!pending || !password) return;
    let lastTry = 0;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || Date.now() - lastTry < 5000) return;
      lastTry = Date.now();
      void supabase.auth.signInWithPassword({ email: pending.email, password }).then(({ data }) => {
        if (data.session) rememberMethod('email');
      });
    });
    return () => sub.remove();
  }, [pending, password, rememberMethod]);

  const onChangeEmail = () => {
    setPending(null);
    setMode('signup');
  };

  const onSignInInstead = () => {
    setPending(null);
    setMode('signin');
  };

  const onMagicLink = async () => {
    if (!ensureConfigured()) return;
    if (!email.trim()) {
      setError('Enter your email first.');
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const emailRedirectTo = Linking.createURL('/', { scheme: 'synth' });
      const { error: e } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo },
      });
      if (e) throw e;
      // The root layout only accepts a token link while this marker is fresh, so a
      // crafted synth://#access_token link can't swap the signed-in account.
      await AsyncStorage.setItem(MAGIC_LINK_PENDING_KEY, String(Date.now())).catch(() => {});
      rememberMethod('email');
      setMessage('Magic link sent. Open it on this device to sign in.');
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const onForgotPassword = async () => {
    if (!ensureConfigured()) return;
    if (!email.trim()) {
      setError('Enter your email above, then tap Forgot password.');
      return;
    }
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const origin = getAuthRedirectOrigin({
        siteUrlEnv: process.env.EXPO_PUBLIC_SITE_URL,
        fallback: 'https://join.getsynth.app',
      });
      const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${origin.replace(/\/$/, '')}/reset-password`,
      });
      if (e) throw e;
      setMessage('Check your email for a reset link. Open it in the browser to set a new password.');
    } catch (err: unknown) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const onApple = async () => {
    if (!ensureConfigured()) return;
    if (Platform.OS !== 'ios') return;
    setLoading(true);
    setError(null);
    try {
      const cred = await getAppleSignInCredential();
      if (!cred?.identityToken) {
        setError('Apple Sign In was cancelled or no token returned');
        return;
      }
      await saveAppleNameLocally(cred);
      const { error: e } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: cred.identityToken,
      });
      if (e) throw e;
      rememberMethod('apple');

      // Apple only sends the user's name on the FIRST sign-in — capture it now so
      // onboarding prefills it and the profile isn't stuck as "Synth User".
      await persistAppleDisplayName(cred);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      // ERR_REQUEST_CANCELED = user tapped Cancel — show nothing
      if (msg.includes('ERR_REQUEST_CANCELED') || msg.includes('cancel') || msg.includes('Cancel')) return;
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const showGoogle = Platform.OS !== 'ios' && googleAndroidReady && androidGoogleClientId && webGoogleClientId;

  return (
    <View style={[styles.root, { backgroundColor: c.ink }]}>
      <HorizonGlow dark={isDark} />

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.brand} accessible accessibilityRole="image" accessibilityLabel="Synth">
          <Image source={require('../../assets/images/synth-s-mark.png')} style={styles.mark} resizeMode="contain" />
          <Text style={[styles.wordmark, { color: c.text }]}>Synth</Text>
        </View>

        {/* Social errors show here; email errors show inside the sheet. */}
        {error && !emailOpen ? <Text style={[styles.heroError, { color: c.error }]}>{error}</Text> : null}

        <View style={styles.buttons}>
          {Platform.OS === 'ios' ? (
            <View>
              <PressableScale style={[styles.button, { backgroundColor: c.main }]} onPress={onApple} disabled={loading} accessibilityRole="button">
                {loading && !emailOpen ? (
                  <ActivityIndicator color={c.mainText} />
                ) : (
                  <>
                    <AppleLogoGlyph size={20} color={c.mainText} />
                    <Text style={[styles.mainText, { color: c.mainText }]}>Continue with Apple</Text>
                  </>
                )}
              </PressableScale>
              {lastUsed === 'apple' ? <LastUsedBadge color={c.badge} /> : null}
            </View>
          ) : showGoogle ? (
            <View>
              <AndroidGoogleSignInRow
                androidClientId={androidGoogleClientId!}
                webClientId={webGoogleClientId!}
                disabled={loading}
                setLoading={setLoading}
                setError={setError}
                variant={isDark ? 'light' : 'dark'}
                onSignedIn={rememberGoogle}
              />
              {lastUsed === 'google' ? <LastUsedBadge color={c.badge} /> : null}
            </View>
          ) : (
            <AndroidGoogleSignInPlaceholder />
          )}

          <View>
            <PressableScale
              style={[styles.button, styles.quiet, { backgroundColor: c.quiet, borderColor: c.quietBorder }]}
              onPress={openEmail} disabled={loading} accessibilityRole="button">
              <Text style={[styles.quietText, { color: c.text }]}>Continue with email</Text>
            </PressableScale>
            {lastUsed === 'email' ? <LastUsedBadge color={c.badge} /> : null}
          </View>
        </View>
      </View>

      {emailOpen ? (
        <>
          <Animated.View
            entering={FadeIn.duration(SHEET_IN_MS)}
            exiting={FadeOut.duration(SHEET_OUT_MS)}
            style={styles.backdrop}
          >
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setEmailOpen(false)} accessibilityLabel="Close" />
          </Animated.View>
          <View style={styles.sheetWrap} pointerEvents="box-none">
            <Animated.View
              entering={reduceMotion ? FadeIn.duration(SHEET_IN_MS) : SlideInDown.duration(SHEET_IN_MS).easing(EASE_SHEET)}
              exiting={reduceMotion ? FadeOut.duration(SHEET_OUT_MS) : SlideOutDown.duration(SHEET_OUT_MS)}
              style={[styles.sheet, { backgroundColor: c.sheet }, sheetKeyboardStyle]}
            >
              <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
                <View style={[styles.sheetHeader, pending ? styles.sheetHeaderBare : null]}>
                  <Text style={[styles.sheetTitle, { color: c.text }]}>
                    {pending ? '' : mode === 'signin' ? 'Sign in with email' : 'Create your account'}
                  </Text>
                  <Pressable onPress={() => setEmailOpen(false)} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
                    <Text style={[styles.closeText, { color: c.muted }]}>✕</Text>
                  </Pressable>
                </View>

                {pending ? (
                  <EmailVerificationPending
                    key={pending.email}
                    email={pending.email}
                    notice={pending.notice}
                    initialCooldownSeconds={pending.cooldownSeconds}
                    colors={c}
                    onResend={onResendConfirmation}
                    onChangeEmail={onChangeEmail}
                    onSignIn={onSignInInstead}
                  />
                ) : (
                <>
                {mode === 'signup' ? (
                  <TextInput
                    style={[styles.input, { backgroundColor: c.field, borderColor: c.fieldBorder, color: c.text }]}
                    placeholder="Your name"
                    placeholderTextColor={c.placeholder}
                    autoCapitalize="words"
                    autoComplete="name"
                    value={name}
                    onChangeText={setName}
                  />
                ) : null}

                <Animated.View style={shakeStyle}>
                  <TextInput
                    style={[styles.input, { backgroundColor: c.field, borderColor: c.fieldBorder, color: c.text }]}
                    placeholder="Email"
                    placeholderTextColor={c.placeholder}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    autoCorrect={false}
                    autoFocus
                    value={email}
                    onChangeText={setEmail}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: c.field, borderColor: c.fieldBorder, color: c.text }]}
                    placeholder="Password"
                    placeholderTextColor={c.placeholder}
                    secureTextEntry
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    textContentType={mode === 'signup' ? 'newPassword' : 'password'}
                    value={password}
                    onChangeText={setPassword}
                    returnKeyType="go"
                    onSubmitEditing={mode === 'signin' ? onSignInPassword : onSignUpPassword}
                  />
                  {mode === 'signup' ? (
                    <Text style={[styles.hint, { color: c.muted }]}>{PASSWORD_RULES_HINT}</Text>
                  ) : null}
                </Animated.View>

                {mode === 'signin' ? (
                  <Pressable onPress={onForgotPassword} disabled={loading} hitSlop={8} style={styles.forgot}>
                    <Text style={[styles.linkText, { color: c.muted }]}>Forgot password?</Text>
                  </Pressable>
                ) : null}

                {error ? <Text style={[styles.error, { color: c.error }]}>{error}</Text> : null}
                {message ? <Text style={[styles.message, { color: c.muted }]}>{message}</Text> : null}

                <PressableScale
                  style={[styles.button, styles.primary]}
                  onPress={mode === 'signin' ? onSignInPassword : onSignUpPassword}
                  disabled={loading}
                  accessibilityRole="button"
                >
                  {loading ? (
                    <ActivityIndicator color={PAPER} />
                  ) : (
                    <Text style={styles.primaryText}>{mode === 'signin' ? 'Sign in' : 'Create account'}</Text>
                  )}
                </PressableScale>

                {mode === 'signin' ? (
                  <Pressable onPress={onMagicLink} disabled={loading} style={styles.secondary}>
                    <Text style={[styles.linkText, { color: c.muted }]}>Email me a magic link instead</Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
                  disabled={loading}
                  style={styles.secondary}
                >
                  <Text style={[styles.switchText, { color: c.muted }]}>
                    {mode === 'signin' ? 'New to Synth? ' : 'Already have an account? '}
                    <Text style={[styles.switchStrong, { color: c.text }]}>{mode === 'signin' ? 'Create an account' : 'Sign in'}</Text>
                  </Text>
                </Pressable>
                </>
                )}
              </ScrollView>
            </Animated.View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: INK, overflow: 'hidden' },
  bottom: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 8, marginBottom: 48 },
  mark: { width: 26, height: 31 },
  wordmark: { fontSize: 30, fontWeight: '600', letterSpacing: -0.4 },
  heroError: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 12 },
  buttons: { gap: 12 },
  button: {
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  mainText: { fontWeight: '600', fontSize: 17 },
  quiet: { borderWidth: StyleSheet.hairlineWidth },
  quietText: { fontWeight: '500', fontSize: 17 },
  badge: {
    position: 'absolute',
    top: -9,
    right: 14,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  badgeText: { color: PAPER, fontSize: 11, fontWeight: '600', lineHeight: 16 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheetWrap: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: SHEET,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 20,
    paddingHorizontal: 24,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  sheetHeaderBare: { marginBottom: 0 },
  sheetTitle: { color: PAPER, fontSize: 22, fontWeight: '600' },
  close: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  closeText: { color: MUTED, fontSize: 18 },
  input: {
    height: 54,
    borderWidth: 1,
    borderColor: 'rgba(255,253,250,0.18)',
    borderRadius: 16,
    paddingHorizontal: 16,
    marginBottom: 12,
    fontSize: 16,
    backgroundColor: '#121110',
    color: PAPER,
  },
  hint: { fontSize: 13, lineHeight: 18, marginTop: -4, marginBottom: 8 },
  forgot: { alignSelf: 'flex-end', paddingVertical: 4, marginTop: -4, marginBottom: 4 },
  linkText: { color: MUTED, fontSize: 14, fontWeight: '500' },
  error: { marginTop: 4, marginBottom: 4, fontSize: 14, lineHeight: 20 },
  message: { color: MUTED, marginTop: 4, marginBottom: 4, fontSize: 14, lineHeight: 20 },
  primary: { backgroundColor: AUTH_PINK, marginTop: 8 },
  primaryText: { color: PAPER, fontWeight: '600', fontSize: 17 },
  secondary: { alignItems: 'center', minHeight: 44, justifyContent: 'center', marginTop: 4 },
  switchText: { color: MUTED, fontSize: 15 },
  switchStrong: { color: PAPER, fontWeight: '600' },
});
