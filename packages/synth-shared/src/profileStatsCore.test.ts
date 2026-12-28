import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchProfileStatsSummary } from './profileStatsCore.ts';

const client = (answers: Record<string, unknown>): any => ({
  from: (table: string) => {
    const q: any = {};
    for (const m of ['select', 'eq', 'or']) q[m] = () => q;
    q.then = (done: (v: unknown) => unknown) =>
      Promise.resolve({ data: [], count: 0, error: null, ...(answers[table] as object) }).then(done);
    return q;
  },
});

test('each friend counts once, though a friendship is stored as a row each way', async () => {
  const data = [
    { user_id: 'me', related_user_id: 'a' },
    { user_id: 'a', related_user_id: 'me' },
    { user_id: 'b', related_user_id: 'me' },
  ];
  const stats = await fetchProfileStatsSummary(
    client({ user_relationships: { data, count: 3 }, artist_follows: { count: 4 }, user_venue_relationships: { count: 1 } }),
    'me'
  );
  assert.equal(stats.friend_count, 2);
  assert.equal(stats.following_count, 5);
});

test('a failed count throws instead of reading as zero', async () => {
  await assert.rejects(fetchProfileStatsSummary(client({ artist_follows: { count: null, error: { message: 'down' } } }), 'me'), { message: 'down' });
});
