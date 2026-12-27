import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFriendStatus } from './friendStatus.ts';

const client = (answer: { data?: unknown; error?: unknown }) => {
  const q: any = {};
  for (const m of ['from', 'select', 'eq', 'in', 'or']) q[m] = () => q;
  q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...answer }).then(done);
  return q;
};

test('an accepted friendship wins over an old pending request', async () => {
  const data = [
    { id: 'old', user_id: 'me', status: 'pending' },
    { id: 'now', user_id: 'them', status: 'accepted' },
  ];
  assert.deepEqual(await fetchFriendStatus(client({ data }), 'me', 'them'), { status: 'friends', requestId: null });
});

test('a pending request knows who sent it', async () => {
  const from = (user_id: string) => client({ data: [{ id: 'r', user_id, status: 'pending' }] });
  assert.deepEqual(await fetchFriendStatus(from('me'), 'me', 'them'), { status: 'pending_sent', requestId: 'r' });
  assert.deepEqual(await fetchFriendStatus(from('them'), 'me', 'them'), { status: 'pending_received', requestId: 'r' });
  assert.deepEqual(await fetchFriendStatus(client({ data: [] }), 'me', 'them'), { status: 'none', requestId: null });
});

test('a failed check throws instead of answering "not friends"', async () => {
  await assert.rejects(fetchFriendStatus(client({ error: { message: 'down' } }), 'me', 'them'), { message: 'down' });
});
