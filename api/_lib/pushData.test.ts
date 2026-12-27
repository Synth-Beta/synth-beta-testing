import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPushData } from './pushData.ts';
import { notificationIdFromPushData, resolveNotificationExpoPath } from '../../packages/synth-shared/src/notificationNavigation.ts';

test('a tapped push knows which notification it was', () => {
  const data = buildPushData({ id: 'n1', type: 'review_liked', data: { review_id: 'r1' } });
  assert.equal(notificationIdFromPushData(data), 'n1');
  assert.deepEqual(resolveNotificationExpoPath(String(data.type), data), { path: '/review/r1' });
});

test('the person is carried when only the row names them', () => {
  const data = buildPushData({ id: 'n1', type: 'event_interest', data: { event_count: 3 }, actor_user_id: 'sam' });
  assert.deepEqual(resolveNotificationExpoPath(String(data.type), data), { path: '/user/sam' });
});

test('missing data is not a crash, and empty fields are left out', () => {
  assert.deepEqual(buildPushData({ type: 'week1_nudge', data: null }), { type: 'week1_nudge' });
});
