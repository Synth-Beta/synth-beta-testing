import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessAcquisitionSource } from './acquisitionSources.ts';

test('invite wins over everything', () => {
  assert.equal(guessAcquisitionSource({ hasInvite: true, utmSource: 'tiktok' }), 'Friends or Family');
});

test('utm_source and referrer map to a listed source', () => {
  assert.equal(guessAcquisitionSource({ utmSource: 'IG' }), 'Instagram');
  assert.equal(guessAcquisitionSource({ utmSource: 'tiktok' }), 'TikTok');
  assert.equal(guessAcquisitionSource({ referrerHost: 'l.instagram.com' }), 'Instagram');
  assert.equal(guessAcquisitionSource({ referrerHost: 'www.reddit.com' }), 'Reddit');
  assert.equal(guessAcquisitionSource({ referrerHost: 't.co' }), 'X');
  assert.equal(guessAcquisitionSource({ utmSource: 'newsletter', referrerHost: 'm.facebook.com' }), 'Facebook');
});

test('unknown or empty gives no guess', () => {
  assert.equal(guessAcquisitionSource({}), null);
  assert.equal(guessAcquisitionSource({ utmSource: 'synth', referrerHost: 'getsynth.app' }), null);
  assert.equal(guessAcquisitionSource({ referrerHost: 'nextstep.com' }), null);
});
