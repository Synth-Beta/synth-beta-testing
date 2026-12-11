/**
 * Email-confirmation signup helpers shared by web `Auth.tsx` and Expo `sign-in.tsx`.
 *
 * Enumeration: Supabase answers signUp for an already-confirmed email with an obfuscated
 * user (no identities, no error) and sends nothing. Treat that like any other signup and
 * show the "check your email" state with a sign-in escape hatch. Only an explicit
 * `user_already_exists` / `email_exists` error may say the email is taken.
 */

/** Matches Supabase's default per-address email frequency (60 s). */
export const RESEND_COOLDOWN_SECONDS = 60;

type AuthErrorLike = {
  message?: string;
  code?: string;
  error_code?: string;
  status?: number;
  name?: string;
};

export type SignupErrorKind =
  | 'duplicate'
  | 'recently_sent'
  | 'rate_limited'
  | 'email_delivery'
  | 'weak_password'
  | 'invalid_email'
  | 'network'
  | 'unknown';

export type DescribedAuthError = {
  kind: SignupErrorKind;
  message: string;
  /** Seconds Supabase asked us to wait, when it said. */
  retryAfterSeconds?: number;
};

const asAuthError = (err: unknown): AuthErrorLike =>
  err && typeof err === 'object' ? (err as AuthErrorLike) : { message: typeof err === 'string' ? err : '' };

/** "For security purposes, you can only request this after 37 seconds." */
export function retryAfterSecondsFromMessage(message: string | undefined | null): number | undefined {
  const m = /after\s+(\d+)\s*seconds?/i.exec(message ?? '');
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function isEmailNotConfirmedError(err: unknown): boolean {
  const e = asAuthError(err);
  return e.code === 'email_not_confirmed' || /email not confirmed/i.test(e.message ?? '');
}

/**
 * Maps a signUp or resend failure to copy. `recently_sent` means a confirmation email went
 * out moments ago, so the caller should show the check-email state, not an error.
 */
export function describeSignupAuthError(err: unknown): DescribedAuthError {
  const e = asAuthError(err);
  const code = e.code ?? e.error_code ?? '';
  const message = e.message ?? '';
  const status = typeof e.status === 'number' ? e.status : undefined;

  if (code === 'user_already_exists' || code === 'email_exists' || /user already registered/i.test(message)) {
    return { kind: 'duplicate', message: 'An account with this email already exists. Sign in instead.' };
  }

  const retryAfterSeconds = retryAfterSecondsFromMessage(message);
  const rateLimited =
    status === 429 || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || /rate limit/i.test(message);
  if (rateLimited) {
    if (retryAfterSeconds) {
      return {
        kind: 'recently_sent',
        message: `We just sent you an email. You can request another in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
      };
    }
    return {
      kind: 'rate_limited',
      message: 'Too many emails requested. Wait a few minutes, then try again.',
      retryAfterSeconds: RESEND_COOLDOWN_SECONDS,
    };
  }

  if (code === 'weak_password' || /password should be|password is too weak/i.test(message)) {
    return { kind: 'weak_password', message: 'Choose a stronger password with at least 6 characters.' };
  }

  if (code === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(message)) {
    return { kind: 'invalid_email', message: "That email address doesn't look right. Check it and try again." };
  }

  if (
    status === 0 ||
    e.name === 'AuthRetryableFetchError' ||
    /failed to fetch|network ?error|network request failed/i.test(message)
  ) {
    return { kind: 'network', message: 'Network error. Check your connection and try again.' };
  }

  if (
    (status !== undefined && status >= 500) ||
    code.startsWith('hook_') ||
    /sending.*email|send.*email|confirmation email/i.test(message)
  ) {
    return {
      kind: 'email_delivery',
      message: "We couldn't send your confirmation email just now. Try again in a moment.",
    };
  }

  return { kind: 'unknown', message: 'Something went wrong. Please try again.' };
}

export type EmailLinkError = {
  kind: 'expired' | 'invalid';
  title: string;
  message: string;
};

/**
 * Supabase redirects a failed confirmation to `redirect_to#error=…&error_code=…&error_description=…`.
 * Returns null when the params carry no auth error.
 */
export function describeEmailLinkError(params: {
  error?: string | null;
  error_code?: string | null;
  error_description?: string | null;
}): EmailLinkError | null {
  const code = (params.error_code ?? '').trim();
  const desc = (params.error_description ?? '').replace(/\+/g, ' ').trim();
  if (!params.error && !code && !desc) return null;

  // Supabase uses otp_expired for both expired and already-used links.
  if (code === 'otp_expired' || /expired|invalid or has expired/i.test(desc)) {
    return {
      kind: 'expired',
      title: 'That link has expired',
      message:
        "Email links work once and expire after a while. Sign in below. If your email still needs confirming, we'll help you send a new link.",
    };
  }
  return {
    kind: 'invalid',
    title: "That link didn't work",
    message:
      "We couldn't verify that link. Sign in below. If your email still needs confirming, we'll help you send a new link.",
  };
}

/** Reads auth error params from both the hash and the query string of a URL or location. */
export function readEmailLinkErrorFromUrl(hash: string, search: string): EmailLinkError | null {
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  const queryParams = new URLSearchParams(search.replace(/^\?/, ''));
  const pick = (k: string) => hashParams.get(k) ?? queryParams.get(k);
  return describeEmailLinkError({
    error: pick('error'),
    error_code: pick('error_code'),
    error_description: pick('error_description'),
  });
}

export type MailboxShortcut = {
  /** Button label, e.g. "Open Gmail". */
  label: string;
  webUrl: string;
  /** iOS app URL scheme to try first on native. */
  iosAppUrl?: string;
};

const MAILBOXES: Array<{ domains: string[]; shortcut: MailboxShortcut }> = [
  {
    domains: ['gmail.com', 'googlemail.com'],
    shortcut: { label: 'Open Gmail', webUrl: 'https://mail.google.com/mail/u/0/#inbox', iosAppUrl: 'googlegmail://' },
  },
  {
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'],
    shortcut: { label: 'Open Outlook', webUrl: 'https://outlook.live.com/mail/0/inbox', iosAppUrl: 'ms-outlook://' },
  },
  {
    domains: ['yahoo.com', 'ymail.com', 'rocketmail.com'],
    shortcut: { label: 'Open Yahoo Mail', webUrl: 'https://mail.yahoo.com/', iosAppUrl: 'ymail://' },
  },
  {
    domains: ['icloud.com', 'me.com', 'mac.com'],
    shortcut: { label: 'Open iCloud Mail', webUrl: 'https://www.icloud.com/mail' },
  },
  {
    domains: ['proton.me', 'protonmail.com', 'pm.me'],
    shortcut: { label: 'Open Proton Mail', webUrl: 'https://mail.proton.me/u/0/inbox' },
  },
];

/** Known webmail inbox for an address, or null for custom domains. */
export function mailboxShortcutForEmail(email: string): MailboxShortcut | null {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  if (!domain) return null;
  return MAILBOXES.find((m) => m.domains.includes(domain))?.shortcut ?? null;
}

/** "0:42" for countdown buttons. */
export function formatCooldown(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
