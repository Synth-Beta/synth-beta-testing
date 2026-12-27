/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/venueScore.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { venueScore } from './venueScore.ts';

test('a venue is scored on its own rating, not the night as a whole', () => {
  assert.equal(venueScore({ venue_rating: 2, rating: 5 }), 2);
  assert.equal(venueScore({ venue_rating: null, rating: 4.5 }), 4.5);
  assert.equal(venueScore({ venue_rating: '3.5', rating: null }), 3.5);
  assert.equal(venueScore({ venue_rating: null, rating: null }), null);
  assert.equal(venueScore({ venue_rating: 0, rating: 0 }), null);
});
