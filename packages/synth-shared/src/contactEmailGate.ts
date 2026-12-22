import type { User } from '@supabase/supabase-js';
import { PASSWORD_MIN_LENGTH, signupFormError } from './emailVerification.ts';

const RELAY_EMAIL_SUFFIX = '@privaterelay.appleid.com';

type MinimalAuthUser = Pick<User, 'email' | 'app_metadata'>;

/**
 * True when a user signed up via Apple or Google, has no real contact email on
 * file yet, and their auth-provider email is either missing or an undeliverable
 * Apple private-relay address.
 */
export function needsContactEmail(
  user: MinimalAuthUser | null | undefined,
  contactEmail: string | null | undefined
): boolean {
  if (!user) return false;
  const provider = user.app_metadata?.provider;
  // Apple Guideline 4: Sign in with Apple users must never be asked for an email (the
  // relay address Apple provides is valid), so only Google is gated.
  if (provider !== 'google') return false;
  if (contactEmail && contactEmail.trim().length > 0) return false;
  const email = user.email;
  if (!email) return true;
  return email.toLowerCase().endsWith(RELAY_EMAIL_SUFFIX);
}

/** Same copy on web and mobile Settings. */
export const CONTACT_EMAIL_COPY = {
  title: 'Contact email',
  hint: "Optional. Where we send Synth emails (show alerts, newsletter, account notices). We'll send a link to confirm it first. Leave blank to use your sign-in email.",
  saved: (email: string) => `Check ${email} for a link to confirm it.`,
  cleared: 'Emails will go to your sign-in email.',
} as const;

/**
 * Checks what someone typed as a contact email. Blank is allowed (it clears the field).
 * Uses the signup email check so both forms accept and reject the same addresses.
 */
export function contactEmailError(input: string): string | null {
  const e = input.trim();
  if (!e) return null;
  // The password argument only satisfies signupFormError's length check.
  return signupFormError(e, 'x'.repeat(PASSWORD_MIN_LENGTH));
}

/**
 * The address Synth emails a user at. Mirrors the generated column public.users.delivery_email
 * (migration 20261221200000), which is what the server senders read: a contact email counts
 * only once its link was confirmed; otherwise the sign-in email (Apple relay addresses
 * deliver, because getsynth.app is a registered Apple email source).
 */
export function deliveryEmail(row: {
  email: string | null | undefined;
  contact_email?: string | null;
  contact_email_verified_at?: string | null;
}): string | null {
  const contact = row.contact_email?.trim();
  if (contact && row.contact_email_verified_at) return contact.toLowerCase();
  return row.email ?? null;
}

/**
 * Asks the API to email a confirm link to the user's saved contact email.
 * Returns an error message to show, or null when the email went out (or was already confirmed).
 */
export async function requestContactEmailConfirmation(apiBase: string, accessToken: string): Promise<string | null> {
  try {
    const rsp = await fetch(`${apiBase}/api/auth/session?job=contact-email-send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    });
    if (rsp.ok) return null;
    const body = (await rsp.json().catch(() => ({}))) as { error?: string };
    return body.error || `Could not send the confirmation email (${rsp.status}).`;
  } catch {
    return 'Could not reach Synth. Check your connection and try again.';
  }
}
