import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChatCore, peerLeftNotice } from './chatCore.ts';
import { loadMemberFriendStatuses } from './chatMembers.ts';

type Row = Record<string, any>;

/** Just enough of supabase-js: filters rows in memory. `cap` is the server's row limit. */
function fakeClient(tables: Record<string, Row[]>, { failing = [] as string[], cap = 1000 } = {}) {
  const queries: string[] = [];
  const client = {
    rpc: async () => ({ data: null, error: { message: 'none' } }),
    from(table: string) {
      queries.push(table);
      let rows = tables[table] ?? [];
      let single = false;
      const q: any = {
        select: () => q,
        order: () => q,
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q),
        neq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] !== v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        limit: (n: number) => ((rows = rows.slice(0, n)), q),
        maybeSingle: () => ((single = true), q),
        then: (done: (v: unknown) => unknown) => {
          const out = rows.slice(0, cap);
          const answer = failing.includes(table) ? { data: null, error: { message: 'down' } } : { data: single ? (out[0] ?? null) : out, error: null };
          return Promise.resolve(answer).then(done);
        },
      };
      return q;
    },
  };
  return { client: client as any, queries };
}
const crypto = { decryptChatMessage: async (m: { content: string }) => m.content } as any;
const chat = (id: string, extra: Row = {}) => ({ id, chat_name: 'Direct Chat', is_group_chat: false, entity_type: null, created_at: 't', updated_at: 't', messages: null, ...extra });
const users = [{ user_id: 'pat', name: 'Pat Peer', username: 'pat', avatar_url: 'pat.jpg' }];
const list = async (tables: Record<string, Row[]>, opts = {}) => (await createChatCore({ supabase: fakeClient(tables, opts).client, crypto }).fetchUserChats('me')).data!;

test('a direct chat keeps its name after the other person leaves, and says they left', async () => {
  const [row] = await list({
    users, chats: [chat('c1')], chat_participants: [{ chat_id: 'c1', user_id: 'me' }],
    messages: [{ chat_id: 'c1', sender_id: 'me' }, { chat_id: 'c1', sender_id: 'pat' }],
  });
  assert.deepEqual([row!.display_name, row!.peer_id, row!.peer_left, row!.peer_avatar_url], ['Pat Peer', 'pat', true, 'pat.jpg']);
});

test('someone is not reported as gone when a big room uses up the participant row limit', async () => {
  const room = Array.from({ length: 5 }, (_, i) => ({ chat_id: 'room', user_id: `u${i}` }));
  const [row] = await list({
    users, chats: [chat('c1'), chat('room', { is_group_chat: true, chat_name: 'Rock' })],
    chat_participants: [{ chat_id: 'c1', user_id: 'me' }, { chat_id: 'room', user_id: 'me' }, ...room, { chat_id: 'c1', user_id: 'pat' }],
  }, { cap: 4 });
  assert.deepEqual([row!.display_name, row!.peer_left], ['Pat Peer', false]);
});

test('a normal list costs no extra lookups, and groups never have a missing person', async () => {
  const { client, queries } = fakeClient({
    users, chats: [chat('c1'), chat('g', { is_group_chat: true, chat_name: 'Trip' })],
    chat_participants: [{ chat_id: 'c1', user_id: 'me' }, { chat_id: 'c1', user_id: 'pat' }, { chat_id: 'g', user_id: 'me' }],
  });
  const { data } = await createChatCore({ supabase: client, crypto }).fetchUserChats('me');
  assert.deepEqual(data!.map((c) => c.peer_left), [false, false]);
  assert.deepEqual(queries.sort(), ['chat_participants', 'chat_participants', 'chats', 'users']);
});

test('a failed lookup never claims the other person left', async () => {
  const { client } = fakeClient({}, { failing: ['chat_participants'] });
  assert.equal(await createChatCore({ supabase: client, crypto }).findDirectPeer('c1', 'me'), null);
});

test('the notice uses a name only when there is one', () => {
  assert.match(peerLeftNotice('Pat'), /^Pat is no longer in this chat/);
  assert.match(peerLeftNotice('Direct Chat'), /^The other person is/);
  assert.match(peerLeftNotice(null), /^The other person is/);
});

test('member friend statuses: friends, sent and received requests', async () => {
  const rel = (id: string, user_id: string, related_user_id: string, status: string) => ({ id, user_id, related_user_id, status, relationship_type: 'friend' });
  const tables = { user_relationships: [rel('1', 'me', 'a', 'accepted'), rel('2', 'me', 'b', 'pending'), rel('3', 'c', 'me', 'pending'), rel('4', 'me', 'outsider', 'accepted')] };
  assert.deepEqual(await loadMemberFriendStatuses(fakeClient(tables).client, 'me', ['me', 'a', 'b', 'c', 'd']), {
    statusByUserId: { a: 'friends', b: 'pending', c: 'pending', d: 'none' }, pendingRequestIdByUserId: { b: '2' },
  });
  assert.equal(await loadMemberFriendStatuses(fakeClient(tables, { failing: ['user_relationships'] }).client, 'me', ['a']), null);
});
