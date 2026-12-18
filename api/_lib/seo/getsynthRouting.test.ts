import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getsynthPage } from './getsynthPage.ts';

test('getsynth routes map to their own html; unknown paths 404 instead of soft-404 200', () => {
  const cases: [string, string][] = [
    ['/', '/index.html'],
    ['/admin', '/index.html'],
    ['/pr/', '/pr/index.html'],
    ['/newsletter', '/newsletter/index.html'],
    ['/newsletter/august-5-2026', '/newsletter/august-5-2026/index.html'],
    ['/privacy-policy', '/privacy-policy.html'],
    ['/auth/spotify/callback', '/index.html'],
    ['/nonexistent-xyz', '/404-not-found'],
    ['/newsletter/a/b', '/404-not-found'],
  ];
  for (const [path, file] of cases) assert.equal(getsynthPage(path), file, path);
});
