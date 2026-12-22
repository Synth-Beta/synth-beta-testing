/**
 * Run: node --experimental-strip-types --test api/_lib/onboardingReminderEmail.test.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DeliveryRejectedError, DeliveryUncertainError } from './brevoNewsletter.ts';
import {
  ONBOARDING_PLACEHOLDER,
  ONBOARDING_REMINDER_DELAY_MS,
  ONBOARDING_URL,
  UNSUBSCRIBE_PLACEHOLDER,
  evaluateReminderEligibility,
  loadOnboardingReminderTemplate,
  renderOnboardingReminderHtml,
  sendOnboardingReminders,
  type ReminderGateway,
  type ReminderRow,
  type ReminderUser,
} from './onboardingReminderEmail.ts';

const STARTED_AT = '2026-12-21T12:00:00.000Z';
const NOW = new Date('2026-12-23T12:00:00.000Z');

const user = (overrides: Partial<ReminderUser> = {}): ReminderUser => ({
  user_id: 'user-1',
  email: 'fan@example.com',
  contact_email: null,
  created_at: '2026-12-22T11:00:00.000Z',
  onboarding_completed: false,
  onboarding_skipped: false,
  account_status: 'active',
  is_bot: false,
  newsletter_subscription: 'subscribed',
  ...overrides,
});

test('template placeholders resolve to onboarding and unsubscribe URLs', () => {
  const html = renderOnboardingReminderHtml({
    templateHtml: loadOnboardingReminderTemplate(),
    onboardingUrl: ONBOARDING_URL,
    unsubscribeUrl: 'https://example.supabase.co/functions/v1/newsletter-unsubscribe?email=fan%40example.com&token=abc',
  });
  assert.match(html, /https:\/\/join\.getsynth\.app\//);
  assert.match(html, /newsletter-unsubscribe/);
  assert.equal(html.includes(`href="${ONBOARDING_PLACEHOLDER}"`), false);
  assert.equal(html.includes(`href="${UNSUBSCRIBE_PLACEHOLDER}"`), false);
  assert.equal(html.includes(ONBOARDING_PLACEHOLDER), false);
  assert.equal(html.includes(UNSUBSCRIBE_PLACEHOLDER), false);
});

test('incomplete onboarding after 24 hours is eligible', () => {
  const decision = evaluateReminderEligibility({
    user: user(),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: null,
  });
  assert.deepEqual(decision, { ok: true, email: 'fan@example.com' });
});

test('completed onboarding is never eligible', () => {
  const decision = evaluateReminderEligibility({
    user: user({ onboarding_completed: true }),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: null,
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.reason, 'completed');
});

test('accounts created before deployment are not eligible', () => {
  const decision = evaluateReminderEligibility({
    user: user({ created_at: '2026-12-20T12:00:00.000Z' }),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: null,
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.reason, 'created before deployment');
});

test('accounts younger than 24 hours are not eligible yet', () => {
  const created = new Date(NOW.getTime() - ONBOARDING_REMINDER_DELAY_MS + 60_000).toISOString();
  const decision = evaluateReminderEligibility({
    user: user({ created_at: created }),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: null,
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) assert.equal(decision.reason, 'too early');
});

test('unsubscribed or already sent accounts are not eligible', () => {
  const unsubscribed = evaluateReminderEligibility({
    user: user({ newsletter_subscription: 'unsubscribed' }),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: null,
  });
  assert.equal(unsubscribed.ok, false);

  const sent = evaluateReminderEligibility({
    user: user(),
    now: NOW,
    startedAt: STARTED_AT,
    blocked: false,
    reminder: {
      user_id: 'user-1',
      email: 'fan@example.com',
      status: 'sent',
      skip_reason: null,
      attempt_count: 1,
      claimed_at: NOW.toISOString(),
      attempts: [],
    },
  });
  assert.equal(sent.ok, false);
  if (!sent.ok) assert.equal(sent.reason, 'already sent');
});

type Memory = {
  users: Map<string, ReminderUser>;
  reminders: Map<string, ReminderRow & { sent_at?: string | null; brevo_message_id?: string | null; last_error?: string | null }>;
  blocked: Set<string>;
};

const memoryGateway = (memory: Memory): ReminderGateway => ({
  async loadStartedAt() {
    return STARTED_AT;
  },
  async listDueUsers() {
    return [...memory.users.values()];
  },
  async reloadUser(userId) {
    return memory.users.get(userId) ?? null;
  },
  async isBlocked(email) {
    return memory.blocked.has(email);
  },
  async getReminder(userId) {
    return memory.reminders.get(userId) ?? null;
  },
  async claim(userId, email, nowIso) {
    const existing = memory.reminders.get(userId);
    if (existing && existing.status !== 'failed') return false;
    memory.reminders.set(userId, {
      user_id: userId,
      email,
      status: 'claimed',
      skip_reason: null,
      attempt_count: (existing?.attempt_count ?? 0) + 1,
      claimed_at: nowIso,
      attempts: [...(existing?.attempts ?? []), { at: nowIso, outcome: 'claimed' }],
    });
    return true;
  },
  async saveReminder(row) {
    memory.reminders.set(row.user_id, row);
  },
});

const run = async (
  memory: Memory,
  sendEmail: (message: { to: string; html: string }) => Promise<string>,
) =>
  sendOnboardingReminders({
    gateway: memoryGateway(memory),
    now: NOW,
    templateHtml: `<a href="${ONBOARDING_PLACEHOLDER}">Go</a><a href="${UNSUBSCRIBE_PLACEHOLDER}">Stop</a>`,
    buildUnsubscribeUrl: (email) => `https://unsub.test/?email=${encodeURIComponent(email)}`,
    sendEmail: async (message) => sendEmail(message),
  });

test('incomplete onboarding sends one reminder with resolved placeholders', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user()]]),
    reminders: new Map(),
    blocked: new Set(),
  };
  const sent: string[] = [];
  const first = await run(memory, async (message) => {
    sent.push(message.html);
    assert.match(message.html, /https:\/\/join\.getsynth\.app\//);
    assert.match(message.html, /unsub\.test/);
    assert.doesNotMatch(message.html, /__SYNTH_/);
    return 'msg-1';
  });
  assert.equal(first.sent, 1);
  assert.equal(memory.reminders.get('user-1')?.status, 'sent');

  const second = await run(memory, async () => {
    throw new Error('duplicate send');
  });
  assert.equal(second.sent, 0);
  assert.equal(sent.length, 1);
});

test('completed onboarding never sends', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user({ onboarding_completed: true })]]),
    reminders: new Map(),
    blocked: new Set(),
  };
  const result = await run(memory, async () => {
    throw new Error('must not send');
  });
  assert.equal(result.sent, 0);
  assert.equal(memory.reminders.size, 0);
});

test('completion immediately before send is rechecked and skipped', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user()]]),
    reminders: new Map(),
    blocked: new Set(),
  };
  const gateway = memoryGateway(memory);
  const originalClaim = gateway.claim.bind(gateway);
  gateway.claim = async (userId, email, nowIso) => {
    const claimed = await originalClaim(userId, email, nowIso);
    memory.users.set(userId, user({ onboarding_completed: true }));
    return claimed;
  };

  const result = await sendOnboardingReminders({
    gateway,
    now: NOW,
    templateHtml: `<a href="${ONBOARDING_PLACEHOLDER}">Go</a><a href="${UNSUBSCRIBE_PLACEHOLDER}">Stop</a>`,
    buildUnsubscribeUrl: () => 'https://unsub.test/',
    sendEmail: async () => {
      throw new Error('must not send after completion');
    },
  });

  assert.equal(result.sent, 0);
  assert.equal(memory.reminders.get('user-1')?.status, 'skipped');
  assert.equal(memory.reminders.get('user-1')?.skip_reason, 'completed');
});

test('temporary Brevo rejection retries on the next run', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user()]]),
    reminders: new Map(),
    blocked: new Set(),
  };
  let attempts = 0;
  const first = await run(memory, async () => {
    attempts += 1;
    throw new DeliveryRejectedError('temporary upstream failure');
  });
  assert.equal(first.failed, 1);
  assert.equal(memory.reminders.get('user-1')?.status, 'failed');

  const second = await run(memory, async () => {
    attempts += 1;
    return 'msg-retry';
  });
  assert.equal(second.sent, 1);
  assert.equal(attempts, 2);
  assert.equal(memory.reminders.get('user-1')?.status, 'sent');
});

test('uncertain delivery is logged and not retried', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user()]]),
    reminders: new Map(),
    blocked: new Set(),
  };
  const first = await run(memory, async () => {
    throw new DeliveryUncertainError('timeout');
  });
  assert.equal(first.uncertain, 1);
  assert.equal(memory.reminders.get('user-1')?.status, 'uncertain');

  const second = await run(memory, async () => {
    throw new Error('must not retry uncertain');
  });
  assert.equal(second.sent, 0);
});

test('suppressed addresses are not sent', async () => {
  const memory: Memory = {
    users: new Map([['user-1', user()]]),
    reminders: new Map(),
    blocked: new Set(['fan@example.com']),
  };
  const result = await run(memory, async () => {
    throw new Error('must not send suppressed');
  });
  assert.equal(result.sent, 0);
});

test('reminder goes to delivery_email and skips unconfirmed sign-ups', () => {
  const base = { now: NOW, startedAt: STARTED_AT, blocked: false, reminder: null };
  const contact = evaluateReminderEligibility({ ...base, user: user({ delivery_email: 'Real@Example.com', email: 'x@privaterelay.appleid.com' }) });
  assert.deepEqual(contact, { ok: true, email: 'real@example.com' });
  const unconfirmedContact = evaluateReminderEligibility({ ...base, user: user({ delivery_email: null, contact_email: 'other@example.com' }) });
  assert.deepEqual(unconfirmedContact, { ok: true, email: 'fan@example.com' });
  const unconfirmed = evaluateReminderEligibility({ ...base, user: user({ email_confirmed: false }) });
  assert.equal(unconfirmed.ok, false);
});
