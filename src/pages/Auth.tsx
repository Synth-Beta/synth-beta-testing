import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getCanonicalSiteUrl } from '@/utils/canonicalSiteUrl';
import { EmailVerificationPending, type ResendResult } from '@/components/auth/EmailVerificationPending';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES_HINT,
  RESEND_COOLDOWN_SECONDS,
  describeSignupAuthError,
  signupFormError,
  isEmailNotConfirmedError,
  readEmailLinkErrorFromUrl,
  type EmailLinkError,
} from '@synth/shared';

// Stage light that pans slowly across the top. Transform-only so it stays on the compositor.
const styles = `
  @keyframes auth-light-sweep {
    from { transform: translateX(-18%); }
    to { transform: translateX(18%); }
  }
  .auth-light {
    animation: auth-light-sweep 9s ease-in-out infinite alternate;
    will-change: transform;
  }
  @media (prefers-reduced-motion: reduce) {
    .auth-light { animation: none; }
  }
`;

// Inject styles into the document head
if (typeof document !== 'undefined') {
  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);
}

interface AuthProps {
  onAuthSuccess: () => void;
}

export default function Auth({ onAuthSuccess }: AuthProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [activeTab, setActiveTab] = useState<'signin' | 'signup'>('signin');
  const [loading, setLoading] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [signupEmailAlreadyRegistered, setSignupEmailAlreadyRegistered] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resetPasswordSent, setResetPasswordSent] = useState(false);
  const [pendingVerification, setPendingVerification] = useState<{
    email: string;
    notice: string | null;
    cooldownSeconds: number;
  } | null>(null);
  const [linkError, setLinkError] = useState<EmailLinkError | null>(() =>
    typeof window === 'undefined' ? null : readEmailLinkErrorFromUrl(window.location.hash, window.location.search),
  );
  const signInEmailInputRef = useRef<HTMLInputElement | null>(null);
  const signUpEmailInputRef = useRef<HTMLInputElement | null>(null);

  // Drop the error params from a failed confirmation link so a refresh doesn't re-show it.
  useEffect(() => {
    if (linkError) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [linkError]);

  // While they verify, coming back to this tab (after tapping the link elsewhere) signs
  // them in with what they typed, so they continue into onboarding without re-entering it.
  useEffect(() => {
    if (!pendingVerification || !password) return;
    let cancelled = false;
    let lastTry = 0;
    const tryContinue = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastTry < 5000) return;
      lastTry = Date.now();
      const { data, error } = await supabase.auth.signInWithPassword({ email: pendingVerification.email, password });
      if (!cancelled && !error && data.session) onAuthSuccess();
    };
    window.addEventListener('focus', tryContinue);
    document.addEventListener('visibilitychange', tryContinue);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', tryContinue);
      document.removeEventListener('visibilitychange', tryContinue);
    };
  }, [pendingVerification, password, onAuthSuccess]);

  const handleEmailChange = (value: string) => {
    setEmail(value);
    if (emailError) setEmailError(null);
    if (signupEmailAlreadyRegistered) setSignupEmailAlreadyRegistered(false);
  };

  useEffect(() => {
    // Don't carry errors across tabs
    setEmailError(null);
    setSignupEmailAlreadyRegistered(false);
    setAuthError(null);
    setResetPasswordSent(false);
  }, [activeTab]);

  const getSiteOrigin = (): string => {
    // Prefer an explicit deploy-time URL that is also allowlisted in Supabase Auth redirect URLs.
    const envUrlRaw = (import.meta.env.VITE_SITE_URL as string | undefined)?.trim();
    const envUrl = envUrlRaw
      ? /^https?:\/\//i.test(envUrlRaw)
        ? envUrlRaw
        : `https://${envUrlRaw}`
      : null;

    const fallback = getCanonicalSiteUrl();

    const candidate = envUrl ?? fallback;
    try {
      // Ensure we always return a clean origin (no path/query/hash).
      return new URL(candidate).origin;
    } catch {
      return fallback;
    }
  };

  // Helper function to get redirect URLs for Supabase emails.
  // IMPORTANT: Supabase rejects redirectTo/emailRedirectTo that isn't allowlisted.
  const getRedirectUrl = (path: string): string => {
    const origin = getSiteOrigin();
    try {
      return new URL(path, origin).toString();
    } catch {
      // Last-resort fallback to just the origin.
      return origin;
    }
  };

  const logSupabaseAuthError = (context: string, error: any) => {
    console.error(`❌ Supabase auth error (${context}):`, {
      name: error?.name,
      status: error?.status,
      message: error?.message,
      error_description: error?.error_description,
    });
  };

  const getSupabaseAuthErrorDescription = (error: any): string | null => {
    const desc = error?.error_description ?? error?.description ?? null;
    if (typeof desc === 'string' && desc.trim().length > 0) return desc.trim();
    return null;
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupEmailAlreadyRegistered(false);
    const formError = signupFormError(email, password);
    setAuthError(formError);
    if (formError) return;
    setLoading(true);

    const signupEmail = email.trim();
    try {
      const { data, error } = await supabase.auth.signUp({
        email: signupEmail,
        password,
        options: {
          // No fragment: Supabase appends #access_token=… to this URL, and a second
          // fragment made the session unreadable. Signed-in new users land in onboarding.
          emailRedirectTo: getRedirectUrl('/'),
          data: {
            name: name,
          }
        }
      });

      if (error) throw error;

      // An already-confirmed email comes back as a user with no identities (enumeration
      // protection). Show the same check-email state; it offers Sign in for that case.
      const isNewIdentity = !!data?.user?.identities?.length;
      if (isNewIdentity) {
        (window as Window & { synthTrack?: (name: string) => void }).synthTrack?.('signup');
      }

      if (import.meta.env.DEV && data?.user) {
        console.log("Sign-up success: user id:", data.user.id, "email confirmed:", !!data.user.email_confirmed_at);
      }

      if (data?.session) {
        onAuthSuccess();
        return;
      }

      setLinkError(null);
      setPendingVerification({ email: signupEmail, notice: null, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
    } catch (error: any) {
      logSupabaseAuthError('signUp', error);
      const described = describeSignupAuthError(error);

      if (described.kind === 'duplicate') {
        setSignupEmailAlreadyRegistered(true);
        return;
      }

      // A confirmation went out moments ago (double submit, or an unconfirmed account).
      if (described.kind === 'recently_sent') {
        setPendingVerification({
          email: signupEmail,
          notice: null,
          cooldownSeconds: described.retryAfterSeconds ?? RESEND_COOLDOWN_SECONDS,
        });
        return;
      }

      setAuthError(described.kind === 'unknown' ? error?.message || described.message : described.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);

    try {
      // Always log for debugging
      console.log('🔐 Attempting sign in...');
      console.log('Email:', email ? `${email.substring(0, 3)}***` : 'empty');
      console.log('Supabase client initialized:', !!supabase);

      // Check if Supabase credentials are configured
      const supabaseUrl = (supabase as any).supabaseUrl;
      if (!supabaseUrl || supabaseUrl.includes('your-project.supabase.co')) {
        throw new Error('Supabase not configured. Environment variables missing at build time. Check build settings.');
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        // Always log errors in production for debugging
        logSupabaseAuthError('signInWithPassword', error);
        if (import.meta.env.DEV) {
          console.error('Full error object:', JSON.stringify(error, null, 2));
        }

        // Provide more helpful error messages
        let userMessage =
          getSupabaseAuthErrorDescription(error) ||
          error.message ||
          'Sign in failed. Please try again.';

        // Only show network error for actual network failures (no response from server)
        const isNetworkError = error.status === 0 && (
          error.message?.includes('Failed to fetch') ||
          error.message?.includes('NetworkError') ||
          error.message?.includes('Network request failed')
        );

        if (isEmailNotConfirmedError(error)) {
          setLinkError(null);
          setPendingVerification({
            email: email.trim(),
            notice: 'Confirm your email to finish signing in.',
            cooldownSeconds: 0,
          });
          return;
        }
        if ((error as any).code === 'invalid_credentials' || error.message?.includes('Invalid login credentials')) {
          userMessage = 'Invalid email or password. Please check your credentials.';
        } else if (isNetworkError) {
          userMessage = 'Network error. Please check your internet connection.';
        } else if (error.status === 429) {
          userMessage = 'Too many attempts. Please wait a moment and try again.';
        } else if (error.status === 500 || error.status === 502 || error.status === 503) {
          userMessage = 'Server error. Please try again in a moment.';
        }

        throw new Error(userMessage);
      }

      if (!data.session) {
        if (import.meta.env.DEV) {
          console.error('❌ No session returned after sign in');
        }
        throw new Error('Sign in succeeded but no session was created');
      }

      if (import.meta.env.DEV) {
        console.log('✅ Sign in successful, session created');
        console.log('User ID:', data.user?.id);
      }
      onAuthSuccess();
    } catch (error: any) {
      console.error('❌ Sign in failed:', error);
      setAuthError(error?.message || 'Sign in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async (): Promise<ResendResult> => {
    if (!pendingVerification) return { ok: false, message: 'Enter your email to get a new link.' };
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingVerification.email,
        options: { emailRedirectTo: getRedirectUrl('/') },
      });
      if (!error) return { ok: true };
      logSupabaseAuthError('resend', error);
      const described = describeSignupAuthError(error);
      return {
        ok: false,
        message: described.kind === 'unknown' ? "We couldn't resend the email. Please try again." : described.message,
        retryAfterSeconds: described.retryAfterSeconds,
      };
    } catch (error) {
      return { ok: false, message: describeSignupAuthError(error).message };
    }
  };

  const handleChangeEmail = () => {
    setPendingVerification(null);
    setActiveTab('signup');
    requestAnimationFrame(() => signUpEmailInputRef.current?.focus());
  };

  const handleSignInInstead = () => {
    setPendingVerification(null);
    setSignupEmailAlreadyRegistered(false);
    setActiveTab('signin');
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setEmailError('Please enter your email address.');
      // Focus the email field for quick correction
      requestAnimationFrame(() => {
        signInEmailInputRef.current?.focus();
      });
      return;
    }

    setIsResettingPassword(true);
    setAuthError(null);
    setResetPasswordSent(false);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: getRedirectUrl('/reset-password'),
      });

      if (error) {
        logSupabaseAuthError('resetPasswordForEmail', error);

        // Provide better error messages
        let errorMessage =
          getSupabaseAuthErrorDescription(error) ||
          error.message ||
          'Failed to send password reset email.';
        if (error.status === 429) {
          errorMessage = 'Too many attempts. Please wait a moment and try again.';
        } else if (error.status === 0) {
          errorMessage = 'Network error. Please check your internet connection.';
        }

        throw new Error(errorMessage);
      }

      setResetPasswordSent(true);
    } catch (error: any) {
      console.error('❌ Password reset failed:', error);
      setAuthError(error?.message || 'Failed to send password reset email.');
    } finally {
      setIsResettingPassword(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden flex items-center justify-center p-4" style={{
      background: 'linear-gradient(180deg, var(--brand-pink-050) 0%, var(--neutral-0) 70%)',
    }}>
      {/* One stage light from above, panning slowly; the card sits where it lands. */}
      <div
        aria-hidden
        className="auth-light pointer-events-none absolute inset-y-0 -left-1/4 w-[150%]"
        style={{ background: 'radial-gradient(ellipse 45% 65% at 50% 0%, #FFC2DF 0%, rgba(255,194,223,0.45) 45%, rgba(255,194,223,0) 75%)' }}
      />
      <Card className="relative w-full max-w-md bg-[var(--neutral-0)] rounded-3xl border-0 shadow-[0_8px_24px_rgba(123,21,89,0.08)]">
        <CardHeader className={`text-center ${pendingVerification ? 'pb-2' : 'pb-8'}`}>
          <div className={`flex justify-center ${pendingVerification ? 'mb-0' : 'mb-6'}`}>
            <img
              src="/Logos/Main logo black background.png"
              alt="Synth Logo"
              className={pendingVerification ? 'w-12 h-12 rounded-xl' : 'w-20 h-20 rounded-2xl'}
            />
          </div>
          {pendingVerification ? null : (
            <>
              <CardTitle className="text-[32px] font-semibold leading-[1.2] text-black mb-1" style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}>
                Synth
              </CardTitle>
              <CardDescription className="text-[var(--neutral-600)] text-[18px] font-normal leading-[1.5]" style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}>
                Connect with people at events you love
              </CardDescription>
            </>
          )}
        </CardHeader>
        <CardContent className="px-10 pb-10">
          {pendingVerification ? (
            <EmailVerificationPending
              key={pendingVerification.email}
              email={pendingVerification.email}
              notice={pendingVerification.notice}
              initialCooldownSeconds={pendingVerification.cooldownSeconds}
              onResend={handleResendConfirmation}
              onChangeEmail={handleChangeEmail}
              onSignIn={handleSignInInstead}
            />
          ) : (
          <>
          {linkError && (
            <div
              role="alert"
              className="mb-4 rounded-xl px-4 py-3 text-left"
              style={{ background: 'var(--neutral-100)', fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
            >
              <p className="text-[15px] font-semibold leading-[1.4]" style={{ color: 'var(--neutral-900)' }}>
                {linkError.title}
              </p>
              <p className="mt-1 text-[14px] leading-[1.5]" style={{ color: 'var(--neutral-600)' }}>
                {linkError.message}
              </p>
            </div>
          )}
          <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as 'signin' | 'signup')}>
            <TabsList className="grid w-full grid-cols-2 bg-[var(--neutral-100)] rounded-xl p-1">
              <TabsTrigger
                value="signin"
                className="data-[state=active]:bg-white data-[state=active]:text-black text-[var(--neutral-600)] font-medium rounded-lg transition"
                style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
              >
                Sign in
              </TabsTrigger>
              <TabsTrigger
                value="signup"
                className="data-[state=active]:bg-white data-[state=active]:text-black text-[var(--neutral-600)] font-medium rounded-lg transition"
                style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
              >
                Sign up
              </TabsTrigger>
            </TabsList>

            <TabsContent value="signin" className="mt-6">
              <div className="py-4">
                <form onSubmit={handleSignIn} className="space-y-6">
                  <div>
                    <Input
                      ref={signInEmailInputRef}
                      id="signin-email"
                      name="signinEmail"
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => handleEmailChange(e.target.value)}
                      required
                      aria-invalid={!!emailError}
                      aria-describedby={emailError ? 'signin-email-error' : undefined}
                      className={`w-full px-4 py-3 border rounded-lg focus:border-[#FF3399] focus:ring-2 focus:ring-[#FF3399]/20 transition ${
                        emailError ? 'border-red-500' : 'border-gray-300'
                      }`}
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    />
                    {emailError && (
                      <p
                        id="signin-email-error"
                        className="mt-2 text-[16px] font-medium leading-[1.5] text-red-600"
                        style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                      >
                        {emailError}
                      </p>
                    )}
                  </div>
                  <div>
                    <Input
                      id="signin-password"
                      name="signinPassword"
                      type="password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:border-[#FF3399] focus:ring-2 focus:ring-[#FF3399]/20 transition"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      disabled={isResettingPassword}
                      className="text-[14px] font-medium leading-[1.5] text-[var(--neutral-600)] hover:text-[var(--neutral-900)] transition-colors disabled:opacity-50"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    >
                      {isResettingPassword ? 'Sending...' : 'Forgot password?'}
                    </button>
                  </div>
                  {authError && (
                    <p
                      className="text-[15px] font-medium leading-[1.5] text-red-600 text-center bg-red-50 rounded-lg px-3 py-2"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    >
                      {authError}
                    </p>
                  )}
                  {resetPasswordSent && (
                    <p
                      className="text-[15px] font-medium leading-[1.5] text-green-700 text-center bg-green-50 rounded-lg px-3 py-2"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    >
                      Password reset email sent. Check your inbox.
                    </p>
                  )}
                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-[#FF3399] hover:bg-[#E6007A] text-white font-semibold py-3 px-6 rounded-lg transition"
                    style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                  >
                    {loading ? 'Signing in...' : 'Sign in'}
                  </Button>
                </form>
              </div>
            </TabsContent>

            <TabsContent value="signup" className="mt-6">
              <div className="py-4">
                <form onSubmit={handleSignUp} className="space-y-6">
                  {signupEmailAlreadyRegistered && (
                    <p
                      role="alert"
                      style={{
                        color: 'var(--status-error-500)',
                        fontSize: 'var(--typography-meta-size, 16px)',
                        fontWeight: 'var(--typography-meta-weight, 500)',
                        lineHeight: 'var(--typography-meta-line-height, 1.5)',
                        fontFamily: 'var(--font-family)',
                      }}
                    >
                      An account with this email already exists.{' '}
                      <button
                        type="button"
                        onClick={handleSignInInstead}
                        className="font-semibold underline underline-offset-4"
                        style={{ color: 'var(--neutral-900)' }}
                      >
                        Sign in instead
                      </button>
                    </p>
                  )}
                  <div>
                    <Input
                      id="signup-name"
                      name="signupName"
                      type="text"
                      placeholder="Your name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:border-[#FF3399] focus:ring-2 focus:ring-[#FF3399]/20 transition"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    />
                  </div>
                  <div>
                    <Input
                      ref={signUpEmailInputRef}
                      id="signup-email"
                      name="signupEmail"
                      type="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => handleEmailChange(e.target.value)}
                      required
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:border-[#FF3399] focus:ring-2 focus:ring-[#FF3399]/20 transition"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    />
                  </div>
                  <div>
                    <Input
                      id="signup-password"
                      name="signupPassword"
                      type="password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={PASSWORD_MIN_LENGTH}
                      aria-describedby="signup-password-hint"
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:border-[#FF3399] focus:ring-2 focus:ring-[#FF3399]/20 transition"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    />
                    <p
                      id="signup-password-hint"
                      className="mt-2 text-[14px] leading-[1.5] text-[var(--neutral-600)]"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    >
                      {PASSWORD_RULES_HINT}
                    </p>
                  </div>
                  {authError && (
                    <p
                      role="alert"
                      className="text-[15px] font-medium leading-[1.5] text-red-600 text-center bg-red-50 rounded-lg px-3 py-2"
                      style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                    >
                      {authError}
                    </p>
                  )}
                  <Button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-[#FF3399] hover:bg-[#E6007A] text-white font-semibold py-3 px-6 rounded-lg transition"
                    style={{ fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' }}
                  >
                    {loading ? 'Creating account...' : 'Create account'}
                  </Button>
                </form>
              </div>
            </TabsContent>
          </Tabs>
          </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
