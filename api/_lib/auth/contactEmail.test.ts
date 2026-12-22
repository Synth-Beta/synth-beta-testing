import { test } from 'node:test';
import assert from 'node:assert/strict';
import contactEmail, { CONFIRM_ORIGIN, MAX_SENDS_PER_DAY, claimContactEmailSend, confirmLink, contactEmailLinkValid, shouldReleaseSend, signContactEmail } from './contactEmail.ts';

test('contact email links verify only for the same user, address and unexpired time', () => {
  const now = 1_000_000;
  const x = now + 1000;
  const s = signContactEmail('k', 'u1', 'Me@X.com', x);
  assert.equal(contactEmailLinkValid('k', { u: 'u1', e: 'me@x.com', x: String(x), s }, now), true);
  assert.equal(contactEmailLinkValid('k', { u: 'u2', e: 'me@x.com', x: String(x), s }, now), false);
  assert.equal(contactEmailLinkValid('k', { u: 'u1', e: 'you@x.com', x: String(x), s }, now), false);
  assert.equal(contactEmailLinkValid('k', { u: 'u1', e: 'me@x.com', x: String(x), s }, x + 1), false);
  assert.equal(contactEmailLinkValid('other', { u: 'u1', e: 'me@x.com', x: String(x), s }, now), false);
  assert.equal(contactEmailLinkValid('k', { u: 'u1', e: 'me@x.com', x: String(x), s: 'short' }, now), false);
});

test('send clock: 60s cooldown, then at most MAX_SENDS_PER_DAY per rolling 24h', () => {
  const t0 = Date.parse('2026-12-21T12:00:00Z');
  const first = claimContactEmailSend({}, t0);
  assert.ok('patch' in first);
  assert.equal(first.patch.contact_email_verify_day_count, 1);

  // Inside the cooldown: refused, whatever address is saved now.
  assert.ok('error' in claimContactEmailSend(first.patch, t0 + 30_000));

  let row: Parameters<typeof claimContactEmailSend>[0] = first.patch;
  let t = t0;
  for (let i = 2; i <= MAX_SENDS_PER_DAY; i++) {
    t += 61_000;
    const c = claimContactEmailSend(row, t);
    assert.ok('patch' in c, `send ${i} allowed`);
    row = c.patch;
  }
  t += 61_000;
  const capped = claimContactEmailSend(row, t);
  assert.ok('error' in capped && /today/.test(capped.error));

  // 24h after the first send of the window, the count starts over.
  const nextDay = claimContactEmailSend(row, t0 + 24 * 60 * 60 * 1000);
  assert.ok('patch' in nextDay);
  assert.equal(nextDay.patch.contact_email_verify_day_count, 1);
});

test('only a definite Brevo rejection releases the send', () => {
  const rejected = Object.assign(new Error('bad address'), { name: 'DeliveryRejectedError' });
  const uncertain = Object.assign(new Error('timeout'), { name: 'DeliveryUncertainError' });
  assert.equal(shouldReleaseSend(rejected), true);
  assert.equal(shouldReleaseSend(uncertain), false);
  assert.equal(shouldReleaseSend(new Error('boom')), false);
});

test('confirm link always uses the canonical origin', () => {
  const link = confirmLink('k', 'u1', 'me@x.com', 123);
  assert.ok(link.startsWith(`${CONFIRM_ORIGIN}/api/auth/session?job=contact-email-confirm&`));
  assert.equal(CONFIRM_ORIGIN, 'https://join.getsynth.app');
});

test('GET shows a button that POSTs the signed params and never writes', async () => {
  process.env.SUPABASE_URL = 'http://127.0.0.1:1';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'x';
  process.env.NEWSLETTER_UNSUBSCRIBE_SECRET = 'k';
  process.env.BREVO_API_KEY = 'x';
  const x = Date.now() + 60_000;
  const s = signContactEmail('k', 'u1', 'me@x.com', x);
  const out: { status?: number; body?: string } = {};
  const res = {
    setHeader() {},
    status(c: number) { out.status = c; return this; },
    send(b: string) { out.body = b; return this; },
    json(b: unknown) { out.body = JSON.stringify(b); return this; },
  };
  const req = { method: 'GET', headers: {}, query: { job: 'contact-email-confirm', u: 'u1', e: 'me@x.com', x: String(x), s } };
  // The DB URL is unreachable, so any write attempt would surface as a 500.
  await contactEmail(req as never, res as never, 'confirm');
  assert.equal(out.status, 200);
  assert.match(out.body!, /<form method="post" action="\/api\/auth\/session\?job=contact-email-confirm&amp;u=u1&amp;e=me%40x\.com&amp;x=\d+&amp;s=[0-9a-f]{64}">/);
  assert.match(out.body!, /Confirm email<\/button>/);
  assert.doesNotMatch(out.body!, /Email confirmed/);

  out.status = undefined;
  await contactEmail({ ...req, query: { ...req.query, s: 'bad' } } as never, res as never, 'confirm');
  assert.equal(out.status, 400);
});
