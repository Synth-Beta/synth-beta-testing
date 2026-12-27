import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupGuests,
  guestCountsLabel,
  guestFriendsLabel,
  guestRsvpFromRelationship,
  loadEventGuests,
  type EventGuest,
} from './eventGuests.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EVENT = uuid(999_999);
const ME = uuid(1);

const guest = (name: string, over: Partial<EventGuest> = {}): EventGuest => ({
  user_id: name, name, username: null, avatar_url: null, rsvp: 'going', isFriend: false, isSelf: false, ...over,
});

type Rel = { user_id: string; relationship_type: string; is_public?: boolean | null; event_id?: string };
type Friendship = { user_id: string; related_user_id: string; status?: string };

/** Applies the filters the loader sends, and caps each reply like the real API does. */
function fakeClient(rels: Rel[], friendships: Friendship[] = [], opts: { cap?: number; failTable?: string } = {}) {
  const requests: string[] = [];
  const cap = opts.cap ?? 1000;
  const from = (table: string) => {
    requests.push(table);
    let rows: any[] =
      table === 'user_event_relationships'
        ? rels.map((r) => ({
            event_id: EVENT, ...r,
            users: { name: `n${r.user_id}`, username: null, avatar_url: null, is_public_profile: r.is_public === undefined ? true : r.is_public },
          }))
        : friendships.map((f, i) => ({ id: uuid(i + 1), relationship_type: 'friend', status: 'accepted', ...f }));
    let limit = Infinity;
    const value = (row: any, col: string) => col.split('.').reduce((v, k) => v?.[k], row);
    const query: any = {
      select: () => query,
      eq: (col: string, v: unknown) => ((rows = rows.filter((r) => value(r, col) === v)), query),
      in: (col: string, vs: unknown[]) => ((rows = rows.filter((r) => vs.includes(value(r, col)))), query),
      gt: (col: string, v: string) => ((rows = rows.filter((r) => value(r, col) > v)), query),
      or: (expr: string) => {
        const id = expr.split('.eq.')[1].split(',')[0];
        rows = rows.filter((r) => r.user_id === id || r.related_user_id === id);
        return query;
      },
      order: (col: string) => ((rows = [...rows].sort((a, b) => (value(a, col) < value(b, col) ? -1 : 1))), query),
      limit: (n: number) => ((limit = n), query),
      then: (resolve: (v: unknown) => unknown) =>
        resolve(
          opts.failTable === table
            ? { data: null, error: new Error('offline'), count: null }
            : { data: rows.slice(0, Math.min(limit, cap)), error: null, count: rows.length }
        ),
    };
    return query;
  };
  return { client: { from }, requests };
}

test('maybe is shown as interested, never as going; not_going is not shown', () => {
  assert.equal(guestRsvpFromRelationship('going'), 'going');
  assert.equal(guestRsvpFromRelationship('interested'), 'interested');
  assert.equal(guestRsvpFromRelationship('maybe'), 'interested');
  assert.equal(guestRsvpFromRelationship('not_going'), null);
  assert.equal(guestRsvpFromRelationship(null), null);
});

test('groups put you first, then friends, then others, A to Z', () => {
  const guests = [
    guest('zoe'), guest('Bea', { isFriend: true }), guest('adam'), guest('me', { isSelf: true }),
    guest('al', { isFriend: true }), guest('ivy', { rsvp: 'interested' }),
  ];
  const groups = groupGuests(guests);
  assert.deepEqual(groups.going.map((g) => g.name), ['me', 'al', 'Bea', 'adam', 'zoe']);
  assert.deepEqual(groups.interested.map((g) => g.name), ['ivy']);
  assert.equal(guestCountsLabel(groups), '5 going · 1 interested');
});

test('Friends shows friends only, not you', () => {
  const groups = groupGuests([guest('me', { isSelf: true }), guest('al', { isFriend: true }), guest('zoe')], 'friends');
  assert.deepEqual(groups, { going: [guest('al', { isFriend: true })], interested: [] });
});

test('friend summary', () => {
  const f = (n: string) => guest(n, { isFriend: true });
  assert.equal(guestFriendsLabel([guest('zoe')]), null);
  assert.equal(guestFriendsLabel([f('Al')]), 'Al');
  assert.equal(guestFriendsLabel([f('Bea'), f('Al')]), 'Al and Bea');
  assert.equal(guestFriendsLabel([f('Bea'), f('Al'), f('Cy')]), 'Al and 2 other friends');
});

test('friends are found in either column; pending requests are not friends', async () => {
  const { client } = fakeClient(
    [2, 3, 4].map((n) => ({ user_id: uuid(n), relationship_type: 'going' })),
    [
      { user_id: ME, related_user_id: uuid(2) },
      { user_id: uuid(3), related_user_id: ME },
      { user_id: uuid(4), related_user_id: ME, status: 'pending' },
    ]
  );
  const guests = await loadEventGuests(client, EVENT, ME);
  assert.deepEqual(guests.filter((g) => g.isFriend).map((g) => g.user_id).sort(), [uuid(2), uuid(3)]);
  assert.equal(guests.length, 3);
});

test('private profiles show to themselves and friends only', async () => {
  const rels = [
    { user_id: ME, relationship_type: 'going', is_public: false },
    { user_id: uuid(2), relationship_type: 'going', is_public: false },
    { user_id: uuid(3), relationship_type: 'going', is_public: false },
    { user_id: uuid(4), relationship_type: 'going', is_public: null },
    { user_id: uuid(5), relationship_type: 'maybe' },
  ];
  const { client } = fakeClient(rels, [{ user_id: uuid(2), related_user_id: ME }]);
  const guests = await loadEventGuests(client, EVENT, ME);
  assert.deepEqual(guests.map((g) => g.user_id).sort(), [ME, uuid(2), uuid(5)]);
  assert.equal(guests.find((g) => g.isSelf)?.user_id, ME);
  assert.equal(guestCountsLabel(groupGuests(guests)), '2 going · 1 interested');
});

test('large lists are complete even when the server caps replies below the requested size', async () => {
  const rels = Array.from({ length: 2350 }, (_, i) => ({ user_id: uuid(i + 10), relationship_type: i % 2 ? 'going' : 'interested' }));
  const friendships = rels.slice(0, 730).map((r) => ({ user_id: ME, related_user_id: r.user_id }));
  const { client } = fakeClient(rels, friendships, { cap: 300 });
  const guests = await loadEventGuests(client, EVENT, ME);
  assert.equal(guests.length, 2350);
  assert.equal(guests.filter((g) => g.isFriend).length, 730);
});

test('a failed request throws instead of returning a short list', async () => {
  const rels = [{ user_id: uuid(2), relationship_type: 'going' }];
  for (const failTable of ['user_relationships', 'user_event_relationships']) {
    await assert.rejects(loadEventGuests(fakeClient(rels, [], { failTable }).client, EVENT, ME), /offline/);
  }
});

test('other events are ignored, and an id that is not ours sends no request', async () => {
  const { client, requests } = fakeClient([{ user_id: uuid(2), relationship_type: 'going', event_id: uuid(5) }]);
  assert.deepEqual(await loadEventGuests(client, EVENT, ME), []);
  requests.length = 0;
  assert.deepEqual(await loadEventGuests(client, 'jambase:123', ME), []);
  assert.deepEqual(requests, []);
});
