import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearEmptiedReviewFields, isDuplicateReview, OtherNightReviewError, photosLeftOutMessage, ReviewConflictError, SameNightReviewError, showLocalDate,
} from './reviewSave.ts';

test('a plain show day is that same day in every time zone', () => {
  const before = process.env.TZ;
  try {
    for (const tz of ['America/Los_Angeles', 'UTC', 'Asia/Tokyo']) {
      process.env.TZ = tz;
      const d = showLocalDate('2026-05-01')!;
      assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 4, 1], tz);
      // 11 PM Eastern on May 1 is on the ticket as May 1, whatever the device says.
      const late = showLocalDate('2026-05-02T03:00:00Z')!;
      assert.deepEqual([late.getMonth(), late.getDate(), late.getHours()], [4, 1, 23], tz);
      const read = new Date(2026, 4, 1);
      assert.equal(showLocalDate(read), read, tz);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
  assert.equal(showLocalDate(null), null);
  assert.equal(showLocalDate('soon'), null);
});

test('emptied fields clear, filled fields and ratings stay as sent', () => {
  const out = clearEmptiedReviewFields({ photos: undefined, videos: ['v'], venue_feedback: undefined, value_feedback: 'ok', recommend_at_price: false, venue_rating: undefined } as Record<string, unknown>);
  assert.deepEqual(out.photos, []);
  assert.deepEqual(out.videos, ['v']);
  assert.equal(out.venue_feedback, null);
  assert.equal(out.value_feedback, 'ok');
  assert.equal(out.recommend_at_price, false);
  assert.equal(out.venue_rating, undefined);
});

test('the other-night message names the earlier night', () => {
  assert.match(new OtherNightReviewError('2026-05-01').message, /from May 1, 2026/);
  assert.match(new OtherNightReviewError(null).message, /at this venue\./);
});

test('left-out photos are counted and explained, and nothing is said when all were added', () => {
  assert.equal(photosLeftOutMessage({ tooMany: 0, failed: 0 }), null);
  assert.equal(photosLeftOutMessage({ tooMany: 2 }), '2 photos were left out: a review holds up to 5.');
  assert.match(photosLeftOutMessage({ tooBig: 1, failed: 1 })!, /1 photo is over the 5 MB limit\. 1 photo did not upload\..*add it again/);
});

test('a refused duplicate is recognised and both conflicts can be shown to the user', () => {
  assert.ok(isDuplicateReview({ code: '23505' }));
  assert.ok(!isDuplicateReview({ code: '23514' }) && !isDuplicateReview(null));
  assert.ok(new SameNightReviewError() instanceof ReviewConflictError && new OtherNightReviewError() instanceof ReviewConflictError);
});
