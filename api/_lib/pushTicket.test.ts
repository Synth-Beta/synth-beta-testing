import assert from 'node:assert/strict';
import test from 'node:test';
import { readExpoTicket } from './pushTicket.ts';

const failed = (error: string, message: string) => ({ data: { status: 'error', message, details: { error } } });

test('a phone that removed the app is switched off, though the message never names the code', () => {
  const result = readExpoTicket(true, 'OK', failed('DeviceNotRegistered', '"ExponentPushToken[x]" is not a registered push notification recipient'));
  assert.equal(result.ok, false);
  assert.ok(!result.ok && result.deactivate);
  assert.ok(!result.ok && result.error.startsWith('DeviceNotRegistered: '));
});

test('our own mistakes never switch a working phone off', () => {
  for (const [code, message] of [
    ['MessageTooBig', 'MessageTooBig: the payload was too large'],
    ['InvalidCredentials', 'InvalidCredentials: the push key is not valid'],
    ['MessageRateExceeded', 'Too many messages'],
  ]) {
    const result = readExpoTicket(true, 'OK', failed(code, message));
    assert.ok(!result.ok && !result.deactivate, code);
  }
  const rejected = readExpoTicket(false, 'Bad Request', { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: 'nope' }] });
  assert.deepEqual(rejected, { ok: false, error: 'nope', deactivate: false });
});

test('sent pushes and unreadable answers', () => {
  assert.deepEqual(readExpoTicket(true, 'OK', { data: { status: 'ok', id: '1' } }), { ok: true });
  assert.deepEqual(readExpoTicket(true, 'OK', { data: [{ status: 'ok', id: '1' }] }), { ok: true });
  assert.deepEqual(readExpoTicket(false, 'Bad Gateway', {}), { ok: false, error: 'Bad Gateway', deactivate: false });
});
