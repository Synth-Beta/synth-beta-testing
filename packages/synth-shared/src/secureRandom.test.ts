import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constantTimeEqual, secureRandomString } from './secureRandom.ts';

test('Math.random tokens: secure strings have the right length/alphabet and do not repeat', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const s = secureRandomString(16);
    assert.match(s, /^[A-Za-z0-9]{16}$/);
    seen.add(s);
  }
  assert.equal(seen.size, 2000);
  assert.equal(secureRandomString(0), '');
  assert.match(secureRandomString(64, 'ab'), /^[ab]{64}$/);
  assert.throws(() => secureRandomString(-1));
});

test('secure strings are roughly uniform (no modulo bias)', () => {
  const counts = new Map<string, number>();
  const s = secureRandomString(62 * 2000);
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  assert.equal(counts.size, 62);
  for (const c of counts.values()) assert.ok(c > 1600 && c < 2400, `count ${c}`);
});

test('timing attack: constantTimeEqual is correct for equal, unequal and different lengths', () => {
  assert.equal(constantTimeEqual('abc', 'abc'), true);
  assert.equal(constantTimeEqual('abc', 'abd'), false);
  assert.equal(constantTimeEqual('abc', 'abcd'), false);
  assert.equal(constantTimeEqual('', ''), true);
  assert.equal(constantTimeEqual('é', 'é'), false);
  assert.equal(constantTimeEqual(undefined as unknown as string, 'x'), false);
});
