/**
 * 24-hour onboarding reminder email.
 *
 * Pure eligibility, template rendering, and the send loop live here so completed
 * and incomplete onboarding can be tested without Brevo. The cron wires this to
 * Supabase, newsletter_unsubscribes, Brevo suppression events, and sendBrevoNewsletter.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ONBOARDING_REMINDER_SUBJECT = 'Your next great show is waiting';
export const ONBOARDING_REMINDER_DELAY_MS = 24 * 60 * 60 * 1000;
export const ONBOARDING_REMINDER_MAX_ATTEMPTS = 8;
export const ONBOARDING_REMINDER_STALE_CLAIM_MS = 10 * 60 * 1000;
export const ONBOARDING_REMINDER_BATCH = 100;
export const ONBOARDING_URL = 'https://join.getsynth.app/';
export const ONBOARDING_PLACEHOLDER = '__SYNTH_ONBOARDING_URL__';
export const UNSUBSCRIBE_PLACEHOLDER = '__SYNTH_UNSUBSCRIBE_URL__';
export const ONBOARDING_REMINDER_STARTED_AT_KEY = 'onboarding_reminder_started_at';
export const SUPPRESSION_EVENT_TYPES = [
  'hard_bounce',
  'blocked',
  'spam',
  'invalid',
  'unsubscribed',
] as const;

const TEMPLATE_CANDIDATES = [
  join(process.cwd(), 'api/_lib/templates/synth-onboarding-reminder.html'),
  join(process.cwd(), 'synth-onboarding-reminder.html'),
];

export type ReminderStatus = 'claimed' | 'sent' | 'failed' | 'uncertain' | 'skipped';

export type ReminderUser = {
  user_id: string;
  email: string | null;
  contact_email: string | null;
  /** users.delivery_email: a confirmed contact email, else the auth email. */
  delivery_email?: string | null;
  /** From auth.users.email_confirmed_at; the cron fills it in. */
  email_confirmed?: boolean;
  created_at: string;
  onboarding_completed: boolean | null;
  onboarding_skipped: boolean | null;
  account_status: string | null;
  is_bot: boolean | null;
  newsletter_subscription: string | null;
};

export type ReminderRow = {
  user_id: string;
  email: string;
  status: ReminderStatus;
  skip_reason: string | null;
  attempt_count: number;
  claimed_at: string | null;
  attempts: unknown[];
};

export type ReminderAttempt = {
  at: string;
  outcome: string;
  error?: string;
  messageId?: string;
};

export type Eligibility =
  | { ok: true; email: string }
  | { ok: false; reason: string; permanent: boolean };

export interface ReminderGateway {
  loadStartedAt(): Promise<string>;
  listDueUsers(input: { startedAt: string; dueBefore: string; limit: number }): Promise<ReminderUser[]>;
  reloadUser(userId: string): Promise<ReminderUser | null>;
  isBlocked(email: string): Promise<boolean>;
  getReminder(userId: string): Promise<ReminderRow | null>;
  claim(userId: string, email: string, nowIso: string): Promise<boolean>;
  saveReminder(row: ReminderRow & {
    sent_at?: string | null;
    brevo_message_id?: string | null;
    last_error?: string | null;
    last_attempt_at?: string | null;
    claimed_at?: string | null;
  }): Promise<void>;
}

export const loadOnboardingReminderTemplate = (): string => {
  for (const path of TEMPLATE_CANDIDATES) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      // try next
    }
  }
  throw new Error('Onboarding reminder template synth-onboarding-reminder.html was not found.');
};

export const normalizeEmail = (value: string | null | undefined): string =>
  String(value ?? '').trim().toLowerCase();

export const isValidEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Same address as every other sender: users.delivery_email, else the auth email. An unconfirmed contact_email is never mailed. */
export const deliveryEmail = (user: Pick<ReminderUser, 'email' | 'delivery_email'>): string => {
  const delivery = normalizeEmail(user.delivery_email);
  if (isValidEmail(delivery)) return delivery;
  const auth = normalizeEmail(user.email);
  return isValidEmail(auth) ? auth : '';
};

export const onboardingFinished = (user: Pick<ReminderUser, 'onboarding_completed'>): boolean =>
  user.onboarding_completed === true;

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const renderOnboardingReminderHtml = (input: {
  templateHtml: string;
  onboardingUrl: string;
  unsubscribeUrl: string;
}): string => {
  let html = input.templateHtml;
  html = html.split(ONBOARDING_PLACEHOLDER).join(escapeAttr(input.onboardingUrl));
  html = html.split(UNSUBSCRIBE_PLACEHOLDER).join(escapeAttr(input.unsubscribeUrl));
  const visible = html.replace(/<!--[\s\S]*?-->/g, '');
  if (
    visible.includes(ONBOARDING_PLACEHOLDER)
    || visible.includes(UNSUBSCRIBE_PLACEHOLDER)
    || /__SYNTH_[A-Z0-9_]+__/.test(visible)
  ) {
    throw new Error('Onboarding reminder still contains unresolved __SYNTH_*__ placeholders.');
  }
  return html;
};

export const evaluateReminderEligibility = (input: {
  user: ReminderUser | null;
  now: Date;
  startedAt: string;
  blocked: boolean;
  reminder: ReminderRow | null;
}): Eligibility => {
  const { user, now, startedAt, blocked, reminder } = input;
  if (!user) return { ok: false, reason: 'missing user', permanent: true };
  if (user.is_bot) return { ok: false, reason: 'bot', permanent: true };
  if (user.account_status && user.account_status !== 'active') {
    return { ok: false, reason: 'inactive', permanent: true };
  }
  if (onboardingFinished(user)) return { ok: false, reason: 'completed', permanent: true };
  // Unconfirmed: they can't sign in to finish, and the address may be a typo or someone else's.
  if (user.email_confirmed === false) return { ok: false, reason: 'email not confirmed', permanent: false };

  const created = Date.parse(user.created_at);
  const started = Date.parse(startedAt);
  if (!Number.isFinite(created) || !Number.isFinite(started)) {
    return { ok: false, reason: 'invalid timestamps', permanent: true };
  }
  if (created < started) return { ok: false, reason: 'created before deployment', permanent: true };
  if (now.getTime() - created < ONBOARDING_REMINDER_DELAY_MS) {
    return { ok: false, reason: 'too early', permanent: false };
  }

  const email = deliveryEmail(user);
  if (!email) return { ok: false, reason: 'no email', permanent: true };
  if (user.newsletter_subscription === 'unsubscribed' || blocked) {
    return { ok: false, reason: 'unsubscribed or suppressed', permanent: false };
  }

  if (reminder) {
    if (reminder.status === 'sent' || reminder.status === 'uncertain' || reminder.status === 'skipped') {
      return { ok: false, reason: reminder.status === 'sent' ? 'already sent' : reminder.status, permanent: true };
    }
    if (reminder.status === 'claimed') {
      return { ok: false, reason: 'already claimed', permanent: true };
    }
    if (reminder.status === 'failed' && reminder.attempt_count >= ONBOARDING_REMINDER_MAX_ATTEMPTS) {
      return { ok: false, reason: 'retry limit', permanent: true };
    }
  }

  return { ok: true, email };
};

const appendAttempt = (row: ReminderRow, attempt: ReminderAttempt): unknown[] =>
  [...(Array.isArray(row.attempts) ? row.attempts : []), attempt];

export async function sendOnboardingReminders(input: {
  gateway: ReminderGateway;
  now?: Date;
  templateHtml?: string;
  buildUnsubscribeUrl: (email: string) => string;
  sendEmail: (message: {
    to: string;
    subject: string;
    html: string;
    unsubscribeUrl: string;
    deliveryKey: string;
  }) => Promise<string>;
}): Promise<{ sent: number; skipped: number; failed: number; uncertain: number }> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const startedAt = await input.gateway.loadStartedAt();
  const dueBefore = new Date(now.getTime() - ONBOARDING_REMINDER_DELAY_MS).toISOString();
  const templateHtml = input.templateHtml ?? loadOnboardingReminderTemplate();
  const candidates = await input.gateway.listDueUsers({
    startedAt,
    dueBefore,
    limit: ONBOARDING_REMINDER_BATCH,
  });

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let uncertain = 0;

  for (const candidate of candidates) {
    const existing = await input.gateway.getReminder(candidate.user_id);
    if (existing?.status === 'claimed' && existing.claimed_at) {
      const claimedAt = Date.parse(existing.claimed_at);
      if (Number.isFinite(claimedAt) && now.getTime() - claimedAt >= ONBOARDING_REMINDER_STALE_CLAIM_MS) {
        await input.gateway.saveReminder({
          ...existing,
          status: 'uncertain',
          last_error: 'Send claim went stale before acceptance was recorded.',
          last_attempt_at: nowIso,
          attempts: appendAttempt(existing, {
            at: nowIso,
            outcome: 'uncertain',
            error: 'stale claim',
          }),
        });
        uncertain += 1;
        continue;
      }
    }

    const candidateEmails = [deliveryEmail(candidate), normalizeEmail(candidate.email), normalizeEmail(candidate.contact_email)]
      .filter((email, index, all) => email && all.indexOf(email) === index);
    let blocked = candidateEmails.length === 0;
    for (const email of candidateEmails) {
      if (await input.gateway.isBlocked(email)) blocked = true;
    }
    const preview = evaluateReminderEligibility({
      user: candidate,
      now,
      startedAt,
      blocked,
      reminder: existing,
    });
    if (!preview.ok) {
      skipped += 1;
      continue;
    }

    const claimed = await input.gateway.claim(candidate.user_id, preview.email, nowIso);
    if (!claimed) {
      skipped += 1;
      continue;
    }

    const claimedRow = (await input.gateway.getReminder(candidate.user_id)) ?? {
      user_id: candidate.user_id,
      email: preview.email,
      status: 'claimed' as const,
      skip_reason: null,
      attempt_count: (existing?.attempt_count ?? 0) + 1,
      claimed_at: nowIso,
      attempts: existing?.attempts ?? [],
    };

    // Recheck completion, unsubscribe, and suppression immediately before the send.
    const fresh = await input.gateway.reloadUser(candidate.user_id);
    const freshEmails = fresh
      ? [deliveryEmail(fresh), normalizeEmail(fresh.email), normalizeEmail(fresh.contact_email)]
        .filter((email, index, all) => email && all.indexOf(email) === index)
      : [];
    let freshBlocked = freshEmails.length === 0;
    for (const email of freshEmails) {
      if (await input.gateway.isBlocked(email)) freshBlocked = true;
    }
    const decision = evaluateReminderEligibility({
      user: fresh,
      now,
      startedAt,
      blocked: freshBlocked,
      reminder: null,
    });

    if (!decision.ok) {
      const permanent = decision.reason === 'completed' || decision.permanent;
      await input.gateway.saveReminder({
        ...claimedRow,
        status: permanent ? 'skipped' : 'failed',
        skip_reason: decision.reason,
        claimed_at: permanent ? claimedRow.claimed_at : null,
        last_error: decision.reason,
        last_attempt_at: nowIso,
        attempts: appendAttempt(claimedRow, { at: nowIso, outcome: permanent ? 'skipped' : 'deferred', error: decision.reason }),
      });
      skipped += 1;
      continue;
    }

    const unsubscribeUrl = input.buildUnsubscribeUrl(decision.email);
    try {
      const html = renderOnboardingReminderHtml({
        templateHtml,
        onboardingUrl: ONBOARDING_URL,
        unsubscribeUrl,
      });
      const messageId = await input.sendEmail({
        to: decision.email,
        subject: ONBOARDING_REMINDER_SUBJECT,
        html,
        unsubscribeUrl,
        deliveryKey: `onboarding-reminder:${candidate.user_id}`,
      });
      await input.gateway.saveReminder({
        ...claimedRow,
        email: decision.email,
        status: 'sent',
        skip_reason: null,
        sent_at: nowIso,
        brevo_message_id: messageId,
        last_error: null,
        last_attempt_at: nowIso,
        attempts: appendAttempt(claimedRow, { at: nowIso, outcome: 'sent', messageId }),
      });
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const rejected = error instanceof Error && error.name === 'DeliveryRejectedError';
      if (rejected) {
        await input.gateway.saveReminder({
          ...claimedRow,
          status: 'failed',
          claimed_at: null,
          last_error: message,
          last_attempt_at: nowIso,
          attempts: appendAttempt(claimedRow, { at: nowIso, outcome: 'failed', error: message }),
        });
        failed += 1;
        if ((error as { stopBatch?: boolean }).stopBatch) break;
        continue;
      }
      const uncertainMessage = error instanceof Error && error.name === 'DeliveryUncertainError'
        ? message
        : message || 'Acceptance was not confirmed.';
      await input.gateway.saveReminder({
        ...claimedRow,
        status: 'uncertain',
        last_error: uncertainMessage,
        last_attempt_at: nowIso,
        attempts: appendAttempt(claimedRow, { at: nowIso, outcome: 'uncertain', error: uncertainMessage }),
      });
      uncertain += 1;
    }
  }

  return { sent, skipped, failed, uncertain };
}
