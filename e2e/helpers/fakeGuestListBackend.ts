import type { Page, Route } from '@playwright/test';

/**
 * A pretend Supabase for the guest list tests (web and mobile): every auth and data request is answered here,
 * so the tests need no account and never read or write real data.
 */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ME = id(1);
export const EVENT = id(900_000);

export type FakeGuest = {
  user_id: string;
  name: string;
  rsvp: 'going' | 'interested' | 'maybe';
  isPublic?: boolean;
  isFriend?: boolean;
};

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function fakeGuestListBackend(page: Page, guests: FakeGuest[]) {
  let held: Promise<void> | null = null;
  let release = () => {};
  const state = {
    guests: [...guests],
    failGuests: false,
    /** Keeps guest requests waiting, so a test can look at the loading state. */
    holdGuests: () => { held = new Promise((resolve) => { release = resolve; }); },
    releaseGuests: () => release(),
  };
  const now = new Date().toISOString();
  const expires = Math.floor(Date.now() / 1000) + 86_400;
  const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'fake@example.com', email_confirmed_at: now, created_at: now, app_metadata: {}, user_metadata: {} };
  const session = {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, exp: expires, role: 'authenticated', aud: 'authenticated' })}.fake`,
    refresh_token: 'fake', token_type: 'bearer', expires_in: 86_400, expires_at: expires, user,
  };
  const profile = (userId: string, name: string, isPublic = true) => ({
    id: userId, user_id: userId, name, username: name.toLowerCase().replace(/\W/g, ''), avatar_url: null, bio: null,
    is_public_profile: isPublic, account_type: 'user', account_status: 'active', onboarding_completed: true, onboarding_skipped: false,
    tour_completed: true, contact_email: 'fake@example.com', email: 'fake@example.com', birthday: '1990-01-01', gender: null,
    location_city: 'Washington', location_state: 'DC', created_at: now, updated_at: now, last_active_at: now,
  });
  const event = {
    id: EVENT, title: 'Guest List Test Show', artist_name: 'The Fakes', venue_name: 'Pretend Hall', venue_city: 'Washington', venue_state: 'DC',
    artist_id: null, venue_id: null, event_date: new Date(Date.now() + 14 * 86_400_000).toISOString(), genres: ['rock'], description: null,
  };

  const reply = async (route: Route, rows: unknown, status = 200) => {
    const request = route.request();
    const single = (request.headers()['accept'] ?? '').includes('pgrst.object');
    const list = Array.isArray(rows) ? rows : null;
    const headers = {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
      'access-control-expose-headers': 'content-range',
      ...(list ? { 'content-range': `0-${Math.max(list.length - 1, 0)}/${list.length}` } : {}),
    };
    if (single && list && list.length === 0) return route.fulfill({ status: 406, headers, json: { code: 'PGRST116', details: 'The result contains 0 rows', message: 'no rows' } });
    return route.fulfill({ status, headers, json: single && list ? list[0] : rows });
  };
  const inList = (value: string | null) => value?.match(/^in\.\((.*)\)$/)?.[1].split(',') ?? null;

  await page.route('**/functions/v1/**', (route) => reply(route, {}));
  await page.route('**/auth/v1/**', (route) => reply(route, /\/user(\?|$)/.test(route.request().url()) ? user : session));
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.split('/rest/v1/')[1];
    const q = url.searchParams;

    if (path === 'rpc/set_event_rsvp') {
      const { p_target, p_force } = request.postDataJSON();
      const mine = state.guests.find((g) => g.user_id === ME);
      // Same ladder as the database: hearting never demotes going.
      const target = p_target === 'interested' && mine?.rsvp === 'going' && !p_force ? 'going' : p_target;
      state.guests = state.guests.filter((g) => g.user_id !== ME);
      if (target) state.guests.push({ user_id: ME, name: 'Me Myself', rsvp: target });
      return reply(route, target);
    }
    if (path.startsWith('rpc/')) return reply(route, []);
    if (request.method() !== 'GET') return reply(route, [], 201);

    if (path === 'user_event_relationships' && q.get('event_id') === `eq.${EVENT}`) {
      if (q.get('user_id') === `eq.${ME}`) {
        return reply(route, state.guests.filter((g) => g.user_id === ME).map((g) => ({ relationship_type: g.rsvp })));
      }
      if (held) await held;
      if (state.failGuests) return reply(route, { message: 'fake outage' }, 500);
      const ids = inList(q.get('user_id'));
      const publicOnly = q.get('users.is_public_profile') === 'eq.true';
      return reply(
        route,
        state.guests
          .filter((g) => (!ids || ids.includes(g.user_id)) && (!publicOnly || g.isPublic !== false))
          .map((g) => ({ user_id: g.user_id, relationship_type: g.rsvp, users: profile(g.user_id, g.name) }))
      );
    }
    if (path === 'user_relationships') {
      // Alternate which column holds the viewer: both directions are real friendships.
      return reply(
        route,
        state.guests.filter((g) => g.isFriend).map((g, i) => ({
          id: id(800_000 + i), relationship_type: 'friend', status: 'accepted',
          user_id: i % 2 ? ME : g.user_id, related_user_id: i % 2 ? g.user_id : ME,
        }))
      );
    }
    if (path === 'users') {
      const ids = inList(q.get('user_id')) ?? [q.get('user_id')?.replace('eq.', '') ?? ME];
      return reply(route, ids.map((userId) => profile(userId, state.guests.find((g) => g.user_id === userId)?.name ?? 'Me Myself')));
    }
    if (path === 'events') return reply(route, [event]);
    return reply(route, []);
  });
  return state;
}

/** Two friends (one each way round), a maybe, and a private stranger who must stay hidden. */
export const SAMPLE_GUESTS: FakeGuest[] = [
  { user_id: id(2), name: 'Ana Friend', rsvp: 'going', isFriend: true, isPublic: false },
  { user_id: id(3), name: 'Ben Friend', rsvp: 'maybe', isFriend: true },
  { user_id: id(4), name: 'Cara Stranger', rsvp: 'going' },
  { user_id: id(5), name: 'Dov Stranger', rsvp: 'interested' },
  { user_id: id(6), name: 'Private Stranger', rsvp: 'going', isPublic: false },
];
