import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SYNTH_REWIND_YEAR,
  buildRewindAppUrl,
  buildRewindSchemeUrl,
  parseRewindUrl,
} from './synthRewind.ts';

test('builds hosted Safari URL (not AASA-claimed query form)', () => {
  assert.equal(buildRewindAppUrl(), `https://join.getsynth.app/rewind/${SYNTH_REWIND_YEAR}`);
  assert.equal(buildRewindSchemeUrl(2026), 'synth://rewind/2026');
});

test('parses rewind universal and scheme links', () => {
  assert.deepEqual(parseRewindUrl('https://join.getsynth.app/rewind/2026'), {
    year: 2026,
    autoLaunch: true,
  });
  assert.deepEqual(parseRewindUrl('https://join.getsynth.app/rewind?year=2026'), {
    year: 2026,
    autoLaunch: true,
  });
  assert.deepEqual(parseRewindUrl('synth://rewind/2026'), {
    year: 2026,
    autoLaunch: true,
  });
  assert.equal(parseRewindUrl('https://join.getsynth.app/share?event=1'), null);
});
