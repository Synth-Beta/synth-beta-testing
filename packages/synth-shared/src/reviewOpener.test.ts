import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  reviewTotalSteps,
  reviewTotalStepsFor,
  toBaseStep,
  withOpenerStepLabel,
  openerReviewFields,
  openerRatingError,
  asOpenerReviewRow,
  withOpenerCategoryRow,
  openedForLabel,
} from './reviewOpener.ts';

const OPENER = { id: '11111111-1111-4111-8111-111111111111' };
const HEAD = '22222222-2222-4222-8222-222222222222';

test('step counts and mapping', () => {
  assert.equal(reviewTotalSteps('1min'), 4);
  assert.equal(reviewTotalStepsFor({ reviewDuration: '3min', selectedOpener: OPENER }), 7);
  assert.equal(reviewTotalStepsFor({ reviewDuration: '5min', selectedOpener: OPENER }), 10);
  assert.equal(reviewTotalStepsFor({ reviewDuration: '1min', selectedOpener: OPENER }), 4);
  assert.equal(reviewTotalStepsFor({ reviewDuration: '5min', selectedOpener: null }), 9);

  const d = { reviewDuration: '3min' as const, selectedOpener: OPENER };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((s) => toBaseStep(s, d)), [1, 2, 3, 'opener', 4, 5, 6]);
  assert.equal(toBaseStep(4, { reviewDuration: '3min', selectedOpener: null }), 4);
  assert.equal(toBaseStep(4, { reviewDuration: '1min', selectedOpener: OPENER }), 4);
});

test('step labels', () => {
  const base = ['Review length', 'The show', 'Artist performance', 'Venue', 'Your story', 'Share'];
  assert.deepEqual(withOpenerStepLabel(base, { reviewDuration: '3min', selectedOpener: OPENER }), [
    'Review length', 'The show', 'Artist performance', 'Opener', 'Venue', 'Your story', 'Share',
  ]);
  assert.deepEqual(withOpenerStepLabel(base, { reviewDuration: '3min', selectedOpener: null }), base);
});

test('saved columns', () => {
  const base = { reviewDuration: '5min' as const, openerId: OPENER.id, headlinerId: HEAD, rating: 4.5, feedback: ' great ' };
  assert.deepEqual(openerReviewFields(base), { opener_artist_id: OPENER.id, opener_rating: 4.5, opener_feedback: 'great' });
  const empty = { opener_artist_id: null, opener_rating: null, opener_feedback: null };
  assert.deepEqual(openerReviewFields({ ...base, reviewDuration: '1min' }), empty);
  assert.deepEqual(openerReviewFields({ ...base, headlinerId: OPENER.id }), empty);
  assert.deepEqual(openerReviewFields({ ...base, openerId: 'manual-Foo' }), empty);
  assert.deepEqual(openerReviewFields({ ...base, rating: 0 }), empty);
  assert.equal(openerReviewFields({ ...base, feedback: 'x'.repeat(600) }).opener_feedback?.length, 500);
  assert.equal(openerReviewFields({ ...base, feedback: '  ' }).opener_feedback, null);
  assert.equal(openerRatingError(0) !== null, true);
  assert.equal(openerRatingError(3), null);
});

test('artist page and detail rows', () => {
  const r = asOpenerReviewRow({ id: 'r', opener_rating: '4.0', opener_feedback: null, review_text: 'night', production_rating: 5 }, 'Head');
  assert.equal(r.rating, 4);
  assert.equal(r.production_rating, null);
  assert.equal(r.review_text, 'night');
  assert.equal(openedForLabel('Op', 'Head'), 'Op · opened for Head');
  assert.equal(openedForLabel('Op', null), 'Op');

  const rows = [
    { key: 'artist_performance', label: 'Artist', score: 5, note: null },
    { key: 'venue', label: 'Venue', score: 4, note: null },
  ];
  assert.deepEqual(withOpenerCategoryRow(rows, { name: 'Op', rating: 3.5, feedback: 'ok' }).map((x) => x.key), [
    'artist_performance', 'opener', 'venue',
  ]);
  assert.equal(withOpenerCategoryRow(rows, { name: null, rating: 3 }).length, 2);
});
