import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFeedHidden, isHiddenFromFeed } from './feedHidden.ts';

function client(answers: Record<string, { data?: unknown; error?: unknown }>) {
  return {
    from: (table: string) => {
      const answer = Promise.resolve({ data: null, error: null, ...answers[table] });
      const query: any = { select: () => query, eq: () => query, in: () => query, then: answer.then.bind(answer) };
      return query;
    },
  } as any;
}

test('saved shows and hidden artists are left out, everything else stays', async () => {
  const hidden = await fetchFeedHidden(client({
    user_event_relationships: { data: [{ event_id: 'e1' }] },
    user_artist_exclusions: { data: [{ artist_id: 'a1' }] },
  }), 'me');
  assert.equal(isHiddenFromFeed(hidden, 'e1', 'a2'), true);
  assert.equal(isHiddenFromFeed(hidden, 'e2', 'a1'), true);
  assert.equal(isHiddenFromFeed(hidden, 'e2', 'a2'), false);
  assert.equal(isHiddenFromFeed(hidden, 'e2'), false);
});

test('one failed lookup does not lose the other or reject', async () => {
  const hidden = await fetchFeedHidden(client({
    user_event_relationships: { error: { message: 'down' } },
    user_artist_exclusions: { data: [{ artist_id: 'a1' }] },
  }), 'me');
  assert.equal(hidden.savedEventIds.size, 0);
  assert.equal(isHiddenFromFeed(hidden, 'e1', 'a1'), true);
});
