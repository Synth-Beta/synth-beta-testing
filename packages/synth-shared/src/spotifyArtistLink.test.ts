/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/spotifyArtistLink.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spotifyArtistUrl } from './spotifyArtistLink.ts';

test('builds the artist URL from the stored spotify identifier', () => {
  assert.equal(
    spotifyArtistUrl([{ source: 'jambase', identifier: ['x'] }, { source: 'spotify', identifier: ['6I0liQbFH687PhtMjQ4WMK'] }]),
    'https://open.spotify.com/artist/6I0liQbFH687PhtMjQ4WMK',
  );
});

test('null when missing, malformed, or not an array', () => {
  assert.equal(spotifyArtistUrl(null), null);
  assert.equal(spotifyArtistUrl([{ source: 'jambase', identifier: ['x'] }]), null);
  assert.equal(spotifyArtistUrl([{ source: 'spotify', identifier: ['not-an-id'] }]), null);
});
