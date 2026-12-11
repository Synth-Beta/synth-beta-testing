/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/emailVerification.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeEmailLinkError,
  describeSignupAuthError,
  formatCooldown,
  isEmailNotConfirmedError,
  mailboxShortcutForEmail,
  readEmailLinkErrorFromUrl,
  retryAfterSecondsFromMessage,
} from './emailVerification.ts';

test('explicit duplicate error says the email is taken', () => {
  assert.equal(describeSignupAuthError({ code: 'user_already_exists', status: 422, message: 'User already registered' }).kind, 'duplicate');
  assert.equal(describeSignupAuthError({ code: 'email_exists', status: 422, message: 'Email address already exists' }).kind, 'duplicate');
  assert.equal(describeSignupAuthError({ status: 422, message: 'User already registered' }).kind, 'duplicate');
});

test('per-address frequency limit means an email was just sent', () => {
  const r = describeSignupAuthError({
    code: 'over_email_send_rate_limit',
    status: 429,
    message: 'For security purposes, you can only request this after 37 seconds.',
  });
  assert.equal(r.kind, 'recently_sent');
  assert.equal(r.retryAfterSeconds, 37);
});

test('project-wide email cap is a rate limit, not a success', () => {
  const r = describeSignupAuthError({ code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' });
  assert.equal(r.kind, 'rate_limited');
  assert.ok(r.retryAfterSeconds && r.retryAfterSeconds > 0);
});

test('hook or SMTP failure is an email delivery error', () => {
  assert.equal(describeSignupAuthError({ status: 500, message: 'Error sending confirmation email' }).kind, 'email_delivery');
  assert.equal(describeSignupAuthError({ code: 'hook_timeout', status: 500, message: 'Failed to reach hook' }).kind, 'email_delivery');
});

test('network, weak password and invalid email', () => {
  assert.equal(describeSignupAuthError(new TypeError('Failed to fetch')).kind, 'network');
  assert.equal(describeSignupAuthError({ code: 'weak_password', status: 422, message: 'Password should be at least 6 characters.' }).kind, 'weak_password');
  assert.equal(describeSignupAuthError({ code: 'email_address_invalid', status: 400, message: 'Email address "x" is invalid' }).kind, 'invalid_email');
});

test('unknown errors never leak raw text', () => {
  const r = describeSignupAuthError({ status: 418, message: 'pg: relation auth.users trigger failed at line 3' });
  assert.equal(r.kind, 'unknown');
  assert.doesNotMatch(r.message, /trigger|auth\.users/);
});

test('email_not_confirmed detection', () => {
  assert.ok(isEmailNotConfirmedError({ code: 'email_not_confirmed', message: 'Email not confirmed' }));
  assert.ok(isEmailNotConfirmedError(new Error('Email not confirmed')));
  assert.ok(!isEmailNotConfirmedError({ code: 'invalid_credentials', message: 'Invalid login credentials' }));
});

test('confirmation link errors', () => {
  assert.equal(
    describeEmailLinkError({ error: 'access_denied', error_code: 'otp_expired', error_description: 'Email+link+is+invalid+or+has+expired' })?.kind,
    'expired',
  );
  assert.equal(describeEmailLinkError({ error: 'server_error', error_description: 'Database error' })?.kind, 'invalid');
  assert.equal(describeEmailLinkError({}), null);
});

test('link errors are read from hash or query', () => {
  assert.equal(
    readEmailLinkErrorFromUrl('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', '')?.kind,
    'expired',
  );
  assert.equal(readEmailLinkErrorFromUrl('', '?error=access_denied&error_code=bad_code')?.kind, 'invalid');
  assert.equal(readEmailLinkErrorFromUrl('#onboarding', ''), null);
  assert.equal(readEmailLinkErrorFromUrl('#access_token=abc&type=signup', ''), null);
});

test('retry-after parsing and countdown formatting', () => {
  assert.equal(retryAfterSecondsFromMessage('you can only request this after 5 seconds.'), 5);
  assert.equal(retryAfterSecondsFromMessage('nope'), undefined);
  assert.equal(formatCooldown(60), '1:00');
  assert.equal(formatCooldown(42.2), '0:43');
  assert.equal(formatCooldown(-3), '0:00');
});

test('mailbox shortcuts only for known providers', () => {
  assert.equal(mailboxShortcutForEmail('Fan@Gmail.com')?.label, 'Open Gmail');
  assert.equal(mailboxShortcutForEmail('a@hotmail.com')?.iosAppUrl, 'ms-outlook://');
  assert.equal(mailboxShortcutForEmail('a@getsynth.app'), null);
  assert.equal(mailboxShortcutForEmail('nope'), null);
});
