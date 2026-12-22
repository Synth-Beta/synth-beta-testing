import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLimits, isDailyOrLess } from './check-vercel-limits.mjs';

test('cron schedule must be once a day or less', () => {
  assert.equal(isDailyOrLess('0 16 * * *'), true);
  assert.equal(isDailyOrLess('30 9 * * 1'), true);
  assert.equal(isDailyOrLess('*/15 * * * *'), false);
  assert.equal(isDailyOrLess('0 */6 * * *'), false);
  assert.equal(isDailyOrLess('0 9,17 * * *'), false);
});

test('this repo stays inside Vercel Hobby limits', () => {
  const { errors } = checkLimits(process.cwd());
  assert.deepEqual(errors, []);
});
