import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SYNTH_WELCOME_PROFILE_USERNAME,
  buildProfileAppUrl,
  buildWelcomeLaurenProfileUrl,
  normalizeProfileUsername,
  parseProfileUrl,
} from './profileDeepLink.ts';

test('normalizes @lauren', () => {
  assert.equal(normalizeProfileUsername('@Lauren'), 'lauren');
  assert.equal(normalizeProfileUsername(SYNTH_WELCOME_PROFILE_USERNAME), 'lauren');
});

test('builds join.getsynth.app /u/lauren URL', () => {
  assert.equal(buildWelcomeLaurenProfileUrl(), 'https://join.getsynth.app/u/lauren');
  assert.equal(buildProfileAppUrl('@Lauren'), 'https://join.getsynth.app/u/lauren');
});

test('parses profile universal links', () => {
  assert.deepEqual(parseProfileUrl('https://join.getsynth.app/u/lauren'), { username: 'lauren' });
  assert.deepEqual(parseProfileUrl('https://join.getsynth.app/u/lauren/'), { username: 'lauren' });
  assert.equal(parseProfileUrl('https://join.getsynth.app/rewind'), null);
});
