import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreUnsentDraft } from './unsentDraft.ts';

test('a failed message comes back, ahead of anything typed since', () => {
  assert.equal(restoreUnsentDraft('hello', ''), 'hello');
  assert.equal(restoreUnsentDraft('hello', '   '), 'hello');
  assert.equal(restoreUnsentDraft('hello ', 'there'), 'hello there');
});
