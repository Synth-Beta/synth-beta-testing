/**
 * Vercel Cron: one onboarding reminder, 24 hours after signup, only if onboarding
 * is still incomplete.
 *
 * Uses the existing notification-email unsubscribe HMAC, newsletter_unsubscribes,
 * Brevo suppression events, and sendBrevoNewsletter. Claims
 * onboarding_reminder_emails before sending so a rerun cannot deliver twice.
 *
 * Required env vars: CRON_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * BREVO_API_KEY, NEWSLETTER_UNSUBSCRIBE_SECRET.
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sendBrevoNewsletter } from '../brevoNewsletter.js';
import {
  ONBOARDING_REMINDER_STARTED_AT_KEY,
  SUPPRESSION_EVENT_TYPES,
  normalizeEmail,
  sendOnboardingReminders,
  type ReminderGateway,
  type ReminderRow,
  type ReminderStatus,
  type ReminderUser,
} from '../onboardingReminderEmail.js';

const APP_URL = 'https://join.getsynth.app';

function secureEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const USER_COLUMNS =
  'user_id, email, contact_email, delivery_email, created_at, onboarding_completed, onboarding_skipped, account_status, is_bot, newsletter_subscription';

const readAll = async (makeQuery: () => any) => {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
};

const asReminderRow = (row: any): ReminderRow => ({
  user_id: String(row.user_id),
  email: String(row.email ?? ''),
  status: row.status as ReminderStatus,
  skip_reason: row.skip_reason ?? null,
  attempt_count: Number(row.attempt_count ?? 0),
  claimed_at: row.claimed_at ?? null,
  attempts: Array.isArray(row.attempts) ? row.attempts : [],
});

const withEmailConfirmed = async (db: SupabaseClient, user: ReminderUser): Promise<ReminderUser> => {
  const { data, error } = await db.auth.admin.getUserById(user.user_id);
  return { ...user, email_confirmed: !error && Boolean(data.user?.email_confirmed_at) };
};

export const createSupabaseReminderGateway = (
  db: SupabaseClient,
  blockedEmails: Set<string>,
): ReminderGateway => ({
  async loadStartedAt() {
    const { data, error } = await db
      .from('app_config')
      .select('value')
      .eq('key', ONBOARDING_REMINDER_STARTED_AT_KEY)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const value = String(data?.value ?? '').trim();
    if (!value || !Number.isFinite(Date.parse(value))) {
      throw new Error('onboarding_reminder_started_at is not configured.');
    }
    return value;
  },

  async listDueUsers({ startedAt, dueBefore, limit }) {
    const due: ReminderUser[] = [];
    for (let offset = 0; due.length < limit; offset += 200) {
      const { data, error } = await db
        .from('users')
        .select(USER_COLUMNS)
        .gte('created_at', startedAt)
        .lte('created_at', dueBefore)
        .not('onboarding_completed', 'is', true)
        .eq('account_status', 'active')
        .or('is_bot.is.false,is_bot.is.null')
        .order('created_at', { ascending: true })
        .range(offset, offset + 199);
      if (error) throw new Error(error.message);
      const users = (data ?? []) as ReminderUser[];
      if (!users.length) break;

      const ids = users.map((user) => user.user_id);
      const { data: rows, error: reminderError } = await db
        .from('onboarding_reminder_emails')
        .select('user_id, email, status, skip_reason, attempt_count, claimed_at, attempts')
        .in('user_id', ids);
      if (reminderError) throw new Error(reminderError.message);
      const byUser = new Map((rows ?? []).map((row) => [String(row.user_id), asReminderRow(row)]));
      for (const user of users) {
        const reminder = byUser.get(user.user_id);
        if (reminder && reminder.status !== 'failed' && reminder.status !== 'claimed') continue;
        // Leave unconfirmed users out of the batch so they can't crowd out confirmed ones.
        const checked = await withEmailConfirmed(db, user);
        if (!checked.email_confirmed) continue;
        due.push(checked);
        if (due.length >= limit) break;
      }
      if (users.length < 200) break;
    }
    return due;
  },

  async reloadUser(userId) {
    const { data, error } = await db
      .from('users')
      .select(USER_COLUMNS)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? withEmailConfirmed(db, data as ReminderUser) : null;
  },

  async isBlocked(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return true;
    if (blockedEmails.has(normalized)) return true;
    const { data, error } = await db
      .from('newsletter_unsubscribes')
      .select('email')
      .eq('email', normalized)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data);
  },

  async getReminder(userId) {
    const { data, error } = await db
      .from('onboarding_reminder_emails')
      .select('user_id, email, status, skip_reason, attempt_count, claimed_at, attempts')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? asReminderRow(data) : null;
  },

  async claim(userId, email, nowIso) {
    const existing = await this.getReminder(userId);
    if (!existing) {
      const { error } = await db.from('onboarding_reminder_emails').insert({
        user_id: userId,
        email,
        status: 'claimed',
        attempt_count: 1,
        claimed_at: nowIso,
        last_attempt_at: nowIso,
        attempts: [{ at: nowIso, outcome: 'claimed' }],
        updated_at: nowIso,
      });
      if (!error) return true;
      if (error.code === '23505') return false;
      throw new Error(error.message);
    }
    if (existing.status !== 'failed') return false;
    const { data, error } = await db
      .from('onboarding_reminder_emails')
      .update({
        email,
        status: 'claimed',
        skip_reason: null,
        attempt_count: existing.attempt_count + 1,
        claimed_at: nowIso,
        last_attempt_at: nowIso,
        last_error: null,
        attempts: [...existing.attempts, { at: nowIso, outcome: 'claimed' }],
        updated_at: nowIso,
      })
      .eq('user_id', userId)
      .eq('status', 'failed')
      .select('user_id');
    if (error) throw new Error(error.message);
    return Boolean(data?.length);
  },

  async saveReminder(row) {
    const { error } = await db
      .from('onboarding_reminder_emails')
      .update({
        email: row.email,
        status: row.status,
        skip_reason: row.skip_reason,
        attempt_count: row.attempt_count,
        claimed_at: row.claimed_at ?? null,
        sent_at: row.sent_at ?? null,
        brevo_message_id: row.brevo_message_id ?? null,
        last_error: row.last_error ?? null,
        last_attempt_at: row.last_attempt_at ?? null,
        attempts: row.attempts,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', row.user_id);
    if (error) throw new Error(error.message);
  },
});

async function loadBlockedEmails(db: SupabaseClient): Promise<Set<string>> {
  const unsubs = await readAll(() => db.from('newsletter_unsubscribes').select('email').order('email'));
  const blocked = new Set(unsubs.map((row) => normalizeEmail(row.email)).filter(Boolean));

  const events = await readAll(() =>
    db
      .from('brevo_email_events')
      .select('email, event_type')
      .in('event_type', [...SUPPRESSION_EVENT_TYPES])
      .order('event_at'),
  );
  for (const event of events) {
    const email = normalizeEmail(event.email);
    if (email) blocked.add(email);
  }
  return blocked;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return res.status(500).json({ error: 'Cron not configured' });
  if (!secureEquals((req.headers.authorization as string) ?? '', `Bearer ${cronSecret}`)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const brevoKey = process.env.BREVO_API_KEY;
  const unsubscribeSecret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  if (!supabaseUrl || !serviceKey || !brevoKey || !unsubscribeSecret) {
    return res.status(500).json({ ok: false, error: 'Onboarding reminder emails are not configured.' });
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const blockedEmails = await loadBlockedEmails(db);
    const gateway = createSupabaseReminderGateway(db, blockedEmails);
    const result = await sendOnboardingReminders({
      gateway,
      buildUnsubscribeUrl: (email) => {
        const token = createHmac('sha256', unsubscribeSecret).update(email).digest('hex');
        return `${supabaseUrl}/functions/v1/newsletter-unsubscribe?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}&slug=onboarding-reminder&next=${encodeURIComponent(APP_URL)}`;
      },
      sendEmail: (message) =>
        sendBrevoNewsletter(brevoKey, {
          ...message,
          senderName: 'Synth',
          tag: 'synth-onboarding-reminder',
        }),
    });
    console.log('[cron/onboarding-reminder-emails]', result);
    return res.status(200).json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[cron/onboarding-reminder-emails] failed:', message);
    return res.status(500).json({ ok: false, error: message });
  }
}