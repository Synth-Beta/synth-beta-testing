/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/contactEmailGate.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactEmailError, deliveryEmail } from './contactEmailGate.ts';

test('contactEmailError allows blank (clear) and rejects what signup rejects', () => {
  assert.equal(contactEmailError(''), null);
  assert.equal(contactEmailError('   '), null);
  assert.equal(contactEmailError(' fan+tag@Mail.co.uk '), null);
  assert.equal(contactEmailError('sam@gmail.com'), null); // old mobile regex rejected any "s"
  assert.match(contactEmailError('fan@gmail') ?? '', /doesn't look right/);
  assert.match(contactEmailError('fan @gmail.com') ?? '', /doesn't look right/);
});

test('deliveryEmail uses a contact email only once confirmed', () => {
  const relay = 'abc@privaterelay.appleid.com';
  assert.equal(deliveryEmail({ email: relay }), relay);
  assert.equal(deliveryEmail({ email: relay, contact_email: 'Me@X.com', contact_email_verified_at: null }), relay);
  assert.equal(
    deliveryEmail({ email: relay, contact_email: ' Me@X.com ', contact_email_verified_at: '2026-12-21T00:00:00Z' }),
    'me@x.com'
  );
  assert.equal(deliveryEmail({ email: relay, contact_email: '  ', contact_email_verified_at: '2026-12-21T00:00:00Z' }), relay);
  assert.equal(deliveryEmail({ email: null }), null);
});
