import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareInFlight, withDeadline } from './shareInFlight.ts';

const later = <T>(value: T, ms = 5) => new Promise<T>((r) => setTimeout(() => r(value), ms));

test('callers share one running request, and the next call asks again', async () => {
  let calls = 0;
  const load = () => later(++calls);
  assert.deepEqual(await Promise.all([shareInFlight('a', load), shareInFlight('a', load)]), [1, 1]);
  assert.equal(await shareInFlight('a', load), 2);
});

test('different keys never share', async () => {
  assert.deepEqual(await Promise.all([shareInFlight('user:1', () => later(1)), shareInFlight('user:2', () => later(2))]), [1, 2]);
});

test('a failure reaches every caller and is not remembered', async () => {
  const bad = () => later(0).then(() => { throw new Error('down'); });
  const results = await Promise.allSettled([shareInFlight('b', bad), shareInFlight('b', bad)]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  assert.equal(await shareInFlight('b', () => later('ok')), 'ok');
});

test('withDeadline stops waiting for slow or failed work', async () => {
  assert.equal(await withDeadline(later('real', 1), 50, 'fallback'), 'real');
  assert.equal(await withDeadline(later('real', 200), 5, 'fallback'), 'fallback');
  assert.equal(await withDeadline(Promise.reject(new Error('x')), 50, 'fallback'), 'fallback');
});
