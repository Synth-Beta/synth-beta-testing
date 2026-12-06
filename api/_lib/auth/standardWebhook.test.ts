import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { parseSendEmailHookSecret, verifyStandardWebhook } from './standardWebhook.ts';

test('parses v1,whsec_ secrets', () => {
  const key = Buffer.from('super-secret-bytes-here!!', 'utf8');
  const raw = `v1,whsec_${key.toString('base64')}`;
  assert.equal(parseSendEmailHookSecret(raw).toString('base64'), key.toString('base64'));
});

test('verifies a valid Standard Webhooks signature', () => {
  const key = Buffer.from('super-secret-bytes-here!!', 'utf8');
  const secret = `v1,whsec_${key.toString('base64')}`;
  const payload = JSON.stringify({ user: { email: 'a@b.com' }, email_data: { email_action_type: 'signup' } });
  const id = 'msg_123';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed = `${id}.${timestamp}.${payload}`;
  const sig = createHmac('sha256', key).update(signed, 'utf8').digest('base64');
  assert.doesNotThrow(() =>
    verifyStandardWebhook(payload, {
      'webhook-id': id,
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${sig}`,
    }, secret),
  );
});

test('rejects a bad signature', () => {
  const key = Buffer.from('super-secret-bytes-here!!', 'utf8');
  const secret = `v1,whsec_${key.toString('base64')}`;
  assert.throws(() =>
    verifyStandardWebhook('{}', {
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
      'webhook-signature': 'v1,not-valid',
    }, secret),
  );
});
