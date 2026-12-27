import type { SynthSupabaseClient } from './supabaseClientType';

/** The two groups people see. 'maybe' rows are shown under Interested; 'not_going' is never shown. */
export type GuestRsvp = 'going' | 'interested';
export type GuestScope = 'friends' | 'everyone';

export interface EventGuest {
  user_id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  rsvp: GuestRsvp;
  isFriend: boolean;
  isSelf: boolean;
}

export interface GuestGroups {
  going: EventGuest[];
  interested: EventGuest[];
}

const PAGE_SIZE = 1000;
/** Ids travel in the URL, so long friend lists go out in chunks. */
const ID_CHUNK = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function guestRsvpFromRelationship(type: string | null | undefined): GuestRsvp | null {
  if (type === 'going') return 'going';
  if (type === 'interested' || type === 'maybe') return 'interested';
  return null;
}

export function guestDisplayName(guest: Pick<EventGuest, 'name' | 'username'>): string {
  return guest.name?.trim() || guest.username?.trim() || 'Synth user';
}

/** You first, then friends, then everyone else, each A to Z. */
export function sortGuests(guests: readonly EventGuest[]): EventGuest[] {
  const rank = (g: EventGuest) => (g.isSelf ? 0 : g.isFriend ? 1 : 2);
  return [...guests].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      guestDisplayName(a).localeCompare(guestDisplayName(b), undefined, { sensitivity: 'base' }) ||
      (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0)
  );
}

export function filterGuests(guests: readonly EventGuest[], scope: GuestScope): EventGuest[] {
  return scope === 'friends' ? guests.filter((g) => g.isFriend) : [...guests];
}

/** Every count and every list on the event page comes from here, so they cannot disagree. */
export function groupGuests(guests: readonly EventGuest[], scope: GuestScope = 'everyone'): GuestGroups {
  const sorted = sortGuests(filterGuests(guests, scope));
  return {
    going: sorted.filter((g) => g.rsvp === 'going'),
    interested: sorted.filter((g) => g.rsvp === 'interested'),
  };
}

/** "3 going · 12 interested" */
export function guestCountsLabel(groups: GuestGroups): string {
  return `${groups.going.length} going · ${groups.interested.length} interested`;
}

/** "Ana", "Ana and Ben", "Ana and 4 other friends"; null with no friends on the list. */
export function guestFriendsLabel(guests: readonly EventGuest[]): string | null {
  const names = sortGuests(filterGuests(guests, 'friends')).map(guestDisplayName);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} other friends`;
}

/**
 * Reads every row in key order. The server caps each reply, so one request would silently drop people.
 * Stops on the first reply's exact total, or on an empty page.
 */
async function readAll<T>(
  fetchPage: (after: string | null) => PromiseLike<{ data: T[] | null; error: unknown; count?: number | null }>,
  keyOf: (row: T) => string
): Promise<T[]> {
  const rows: T[] = [];
  let total: number | null = null;
  let after: string | null = null;
  for (;;) {
    const { data, error, count } = await fetchPage(after);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (after === null) total = count ?? null;
    if (page.length === 0 || (total !== null && rows.length >= total)) return rows;
    after = keyOf(page[page.length - 1]);
  }
}

/** Accepted friends. Either column can hold the viewer. */
async function loadFriendIds(client: SynthSupabaseClient, viewerId: string): Promise<string[]> {
  type Row = { id: string; user_id: string; related_user_id: string };
  const rows = await readAll<Row>(
    (after) => {
      let query = client
        .from('user_relationships')
        .select('id, user_id, related_user_id', after ? undefined : { count: 'exact' })
        .eq('relationship_type', 'friend')
        .eq('status', 'accepted')
        .or(`user_id.eq.${viewerId},related_user_id.eq.${viewerId}`);
      if (after) query = query.gt('id', after);
      return query.order('id').limit(PAGE_SIZE);
    },
    (row) => row.id
  );
  const ids = rows.map((r) => (r.user_id === viewerId ? r.related_user_id : r.user_id));
  return [...new Set(ids)].filter((friendId) => friendId && friendId !== viewerId);
}

type GuestRow = {
  user_id: string;
  relationship_type: string;
  users: { name: string | null; username: string | null; avatar_url: string | null } | null;
};

/**
 * Everyone the viewer may see on an event's guest list.
 *
 * - Blocked people (either direction) are removed by the database's hide_blocked row rules.
 * - A private profile is visible only to itself and its friends: the same rule both apps already use
 *   for a profile's Interested tab. It is part of the query, so hidden names never reach the device.
 *
 * Throws when any part fails: a partial list would show wrong counts.
 */
export async function loadEventGuests(
  client: SynthSupabaseClient,
  eventId: string,
  viewerId: string
): Promise<EventGuest[]> {
  // An event that is not in our database yet has no RSVPs.
  if (!UUID_RE.test(eventId)) return [];

  const guestRows = (count: boolean) =>
    client
      .from('user_event_relationships')
      .select('user_id, relationship_type, users!inner(name, username, avatar_url)', count ? { count: 'exact' } : undefined)
      .eq('event_id', eventId)
      .in('relationship_type', ['going', 'interested', 'maybe']);

  const loadCircle = async () => {
    const friendIds = await loadFriendIds(client, viewerId);
    const circle = [viewerId, ...friendIds];
    const chunks: string[][] = [];
    for (let i = 0; i < circle.length; i += ID_CHUNK) chunks.push(circle.slice(i, i + ID_CHUNK));
    const replies = await Promise.all(chunks.map((ids) => guestRows(false).in('user_id', ids)));
    const rows = replies.flatMap(({ data, error }) => {
      if (error) throw error;
      return (data ?? []) as GuestRow[];
    });
    return { friendIds: new Set(friendIds), rows };
  };

  const loadPublic = () =>
    readAll<GuestRow>(
      (after) => {
        let query = guestRows(after === null).eq('users.is_public_profile', true);
        if (after) query = query.gt('user_id', after);
        return query.order('user_id').limit(PAGE_SIZE);
      },
      (row) => row.user_id
    );

  const [circle, publicRows] = await Promise.all([loadCircle(), loadPublic()]);

  const guests = new Map<string, EventGuest>();
  for (const row of [...circle.rows, ...publicRows]) {
    const rsvp = guestRsvpFromRelationship(row.relationship_type);
    if (!rsvp || !row.users || guests.has(row.user_id)) continue;
    guests.set(row.user_id, {
      user_id: row.user_id,
      name: row.users.name,
      username: row.users.username,
      avatar_url: row.users.avatar_url,
      rsvp,
      isFriend: circle.friendIds.has(row.user_id),
      isSelf: row.user_id === viewerId,
    });
  }
  return [...guests.values()];
}
