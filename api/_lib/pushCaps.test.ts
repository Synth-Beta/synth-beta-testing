import assert from 'node:assert/strict';
import test from 'node:test';
import { pushCapReached, type CapRow } from './pushCaps.ts';

const NOW = Date.parse('2026-12-29T15:00:00Z');
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const row = (id: string, minutesAgo: number, type = 'event_interest', chat_id?: string): CapRow => ({ id, type, created_at: at(minutesAgo), chat_id });
const sent = (...rows: CapRow[]) => new Map(rows.map((r) => [r.id, r.created_at]));

test('someone who gets many notifications every day still gets 3 pushes a day', () => {
  // One an hour for four days: the old count never dropped below 3, so pushes stopped for good.
  const all = Array.from({ length: 96 }, (_, i) => row(`n${i}`, (95 - i) * 60));
  const log = new Map<string, string>();
  const perDay = [0, 0, 0, 0];
  all.forEach((r, i) => {
    const now = Date.parse(r.created_at);
    const day = (when: string) => now - Date.parse(when) < 24 * 3600_000;
    const recentLog = new Map([...log].filter(([, when]) => day(when)));
    const reason = pushCapReached(r, all.slice(0, i + 1).filter((o) => day(o.created_at)), recentLog, now);
    if (!reason) { log.set(r.id, r.created_at); perDay[Math.floor(i / 24)] += 1; }
  });
  assert.deepEqual(perDay, [3, 3, 3, 3]);
});

test('three pushes sent today hold the fourth back', () => {
  const earlier = [row('a', 600), row('b', 400), row('c', 200)];
  const next = row('d', 0, 'friend_request');
  assert.equal(pushCapReached(next, [...earlier, next], sent(...earlier), NOW), 'daily-cap-reached');
  assert.equal(pushCapReached(next, [...earlier, next], sent(earlier[0], earlier[1]), NOW), null);
});

test('five created at the same moment: three go out, not none and not all', () => {
  const batch = ['a', 'b', 'c', 'd', 'e'].map((id) => row(id, 0, 'event_reminder_1_day'));
  assert.deepEqual(batch.map((r) => pushCapReached(r, batch, new Map(), NOW)),
    [null, null, null, 'daily-cap-reached', 'daily-cap-reached']);
});

test('messages from several people at once all push', () => {
  const chats = ['x', 'y', 'z'].map((c, i) => row(c, 0.5 - i / 10, 'chat_message', c));
  assert.equal(pushCapReached(chats[2], chats, sent(chats[0], chats[1]), NOW), null);
});

test('one busy chat still pushes at most twice in 2 minutes', () => {
  const chat = ['1', '2', '3'].map((id, i) => row(id, 1 - i / 4, 'chat_message', 'x'));
  assert.equal(pushCapReached(chat[2], chat, sent(chat[0], chat[1]), NOW), 'burst-cap-reached');
});

test('chats do not use up the limit for everything else', () => {
  const chats = [row('1', 1, 'chat_message', 'x'), row('2', 1, 'chat_message', 'y'), row('3', 1, 'chat_message', 'z')];
  const next = row('n', 0, 'friend_request');
  assert.equal(pushCapReached(next, [...chats, next], sent(...chats), NOW), null);
});

test('the week-one nudge and the review ask ignore the daily limit but not a burst', () => {
  const earlier = [row('a', 600), row('b', 400), row('c', 200)];
  const ask = row('d', 0, 'event_reminder_day_after');
  assert.equal(pushCapReached(ask, [...earlier, ask], sent(...earlier), NOW), null);
  const justNow = [row('a', 1), row('b', 1)];
  assert.equal(pushCapReached(ask, [...justNow, ask], sent(...justNow), NOW), 'burst-cap-reached');
});
