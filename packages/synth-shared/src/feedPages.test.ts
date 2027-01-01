/**
 * Run: node --experimental-strip-types packages/synth-shared/src/feedPages.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFeedPage, isSameFeedArea } from './feedPages.ts';

const ids = (from: number, count: number) => Array.from({ length: count }, (_, i) => `e${from + i}`);
const append = (shown: string[], next: string[], friends: string[]) => appendFeedPage(shown, next, friends, (e) => e, 'seed');

test('what is on screen stays put, and nothing appears twice', () => {
  const shown = [...ids(1, 20), 'f1'];
  const out = append(shown, [...ids(15, 40), 'f1'], ['f1', 'f2', 'f3']);
  assert.deepEqual(out.slice(0, shown.length), shown);
  assert.equal(new Set(out).size, out.length);
  for (const id of [...ids(1, 54), 'f1', 'f2', 'f3']) assert.ok(out.includes(id), id);
});

test("friends' shows are spread out, never side by side", () => {
  const out = append([], ids(1, 60), ['f1', 'f2', 'f3', 'f4']);
  const at = ['f1', 'f2', 'f3', 'f4'].map((f) => out.indexOf(f));
  assert.ok(at.every((i) => i > 0), String(at));
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 4, String(at));
});

test('a show both ranked and saved by a friend keeps its ranked place', () => {
  assert.deepEqual(append([], ['e1', 'e2', 'f1'], ['f1']), ['e1', 'e2', 'f1']);
});

test('small moves are the same area; another city, radius or nowhere is not', () => {
  const dc = { latitude: 38.9, longitude: -77.04, radiusMiles: 50 };
  assert.ok(isSameFeedArea(dc, { ...dc, latitude: 38.95 }));
  assert.ok(!isSameFeedArea(dc, { latitude: 39.29, longitude: -76.61, radiusMiles: 50 })); // Baltimore
  assert.ok(!isSameFeedArea(dc, { ...dc, radiusMiles: 10 }));
  assert.ok(!isSameFeedArea(dc, null));
});
