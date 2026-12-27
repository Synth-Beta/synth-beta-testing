import { ME, inDays, person, uuid, type Source } from './fakeBackend';

// Home for one person with a friend, a bucket list and a long ranked feed. Shared by web and mobile.
export const FRIEND = uuid(2);
export const artist = (n: number) => uuid(300 + n);
export const show = (n: number, extra: Record<string, unknown> = {}) => ({
  id: uuid(500 + n), title: `Show ${n}`, artist_id: artist(n), venue_id: null, venue_city: 'Washington', venue_state: 'DC', event_date: inDays(3 + (n % 60)),
  images: null, event_media_url: null, media_urls: null, ...extra,
});
const ranked = (n: number) => {
  const s = show(n);
  return { section: 'recommending', id: s.id, score: n, payload: { ...s, artist_name: `Artist ${n}` }, context: { event_type: 'recommending' } };
};

export type FeedState = { total: number; friendShows: number[]; saved: number[]; hiddenArtists: number[]; bucketArtists?: number[]; moreDown?: boolean; hideDown?: boolean; fail: () => unknown };

export function fakeFeed(state: FeedState): { tables: Record<string, Source>; rpcs: Record<string, Source> } {
  const page: Source = ({ body }) => {
    if (state.moreDown && body.p_offset > 0) return state.fail();
    return Array.from({ length: state.total }, (_, i) => ranked(i + 1)).slice(body.p_offset, body.p_offset + body.p_limit);
  };
  const artistRow = (n: number) => ({ id: artist(n), name: `Artist ${n}`, image_url: `https://img.example/${n}.jpg` });
  return {
    tables: {
      users: [person(ME, 'Me Tester'), person(FRIEND, 'Pat Friend')],
      artists: Array.from({ length: 200 }, (_, i) => artistRow(i + 1)),
      user_relationships: [{ id: 'f', user_id: ME, related_user_id: FRIEND, relationship_type: 'friend', status: 'accepted', created_at: inDays(-9) }],
      user_event_relationships: ({ url }) => url.searchParams.get('user_id') === `eq.${ME}`
        ? state.saved.map((n) => ({ event_id: show(n).id, relationship_type: 'interested', user_id: ME }))
        : state.friendShows.map((n) => ({ event_id: show(n).id, relationship_type: 'interested', user_id: FRIEND, created_at: inDays(-1), users: person(FRIEND, 'Pat Friend'), events: show(n) })),
      user_artist_exclusions: ({ request }) => (request.method() === 'POST' && state.hideDown ? state.fail() as any : state.hiddenArtists.map((n) => ({ user_id: ME, artist_id: artist(n) }))),
      bucket_list: (state.bucketArtists ?? []).map((n, i) => ({ id: `b${n}`, user_id: ME, entity_type: 'artist', entity_id: `ent-${n}`, entity_name: `Artist ${n}`, rank_order: i, added_at: inDays(-5) })),
      entities: (state.bucketArtists ?? []).map((n) => ({ id: `ent-${n}`, entity_type: 'artist', entity_uuid: artist(n) })),
      events: Array.from({ length: 200 }, (_, i) => ({ ...show(i + 1), artists: { name: `Artist ${i + 1}` }, venues: null })),
    },
    rpcs: { get_or_refresh_feed_v5_cached: page, get_personalized_feed_v5: page },
  };
}
