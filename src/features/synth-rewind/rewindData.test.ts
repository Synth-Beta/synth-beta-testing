import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlides,
  personalities,
  questions,
  sanitizeCommunityForClient,
  score,
} from './rewindData.ts';

test('all five personalities are reachable with unanimous answers', () => {
  for (const k of Object.keys(personalities) as (keyof typeof personalities)[]) {
    assert.equal(score(Object.fromEntries(questions.map((_, i) => [i, k]))), k);
  }
});

test('quiz scoring requires complete answers and resolves ties deterministically', () => {
  assert.equal(score({}), null);
  assert.equal(
    score({ 0: 'rail', 1: 'festival', 2: 'rail', 3: 'festival', 4: 'scholar', 5: 'explorer', 6: 'spontaneous' }),
    'festival',
  );
});

test('buildSlides omits zeros and unsupported community placeholders', () => {
  const empty = { artists: [], genres: [] };
  assert.deepEqual(buildSlides(empty).map((s) => s.id), ['intro', 'quiz', 'bucket', 'end']);
  assert.deepEqual(buildSlides(empty, { shows: 0, artists: [] }).map((s) => s.id), ['intro', 'quiz', 'bucket', 'end']);
  assert.ok(buildSlides(empty, { shows: 1, artists: [] }).some((s) => s.id === 'personal-shows'));
  assert.ok(!buildSlides({ ...empty, peakMonth: 'fake' }).some((s) => s.id === 'month'));
  assert.ok(buildSlides({ ...empty, peakMonth: 'August' }).some((s) => s.id === 'month'));
});

test('sanitizeCommunityForClient keeps only public ranking fields', () => {
  const cleaned = sanitizeCommunityForClient({
    artists: [{ id: '1', label: 'A', imageUrl: 'x' }],
    genres: [],
    peakMonth: 'August',
    venues: [{ id: 'v', label: 'V' }],
  } as any);
  assert.equal(cleaned.peakMonth, 'August');
  assert.equal(cleaned.artists[0].label, 'A');
  assert.equal(Object.keys(cleaned.artists[0]).sort().join(','), 'id,imageUrl,label');
});
