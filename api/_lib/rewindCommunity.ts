/**
 * Builds a sanitized Synth Rewind 2026 community snapshot.
 * Output never includes counts, percentages, denominators, or user IDs.
 */
import type { Community, RankedItem } from '../../src/features/synth-rewind/rewindData.js';
import {
  SNAPSHOT_CUTOFF_UTC,
  YEAR,
  sanitizeCommunityForClient,
} from '../../src/features/synth-rewind/rewindData.js';

export { sanitizeCommunityForClient };

export const REWIND_SNAPSHOT_CUTOFF_UTC = SNAPSHOT_CUTOFF_UTC;

const MIN_CONTRIBUTING_USERS_OVERALL = 10;
const MIN_CONTRIBUTING_USERS_PER_ITEM = 5;
const MIN_LIST_ENTRIES = 3;
const MAX_LIST_ENTRIES = 5;

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

type Db = { from: (table: string) => any };

type AttendanceRow = {
  user_id: string;
  event_id: string | null;
  artist_id: string | null;
  venue_id: string | null;
  Event_date: string | null;
  rating: number | null;
  review_text: string | null;
  was_there: boolean | null;
  is_public: boolean | null;
  genre_tags: string[] | null;
  artists?: { name?: string | null; image_url?: string | null; genres?: string[] | null } | null;
  venues?: { name?: string | null } | null;
  events?: {
    event_status?: string | null;
    event_date?: string | null;
    genres?: string[] | null;
    artist_id?: string | null;
    venue_id?: string | null;
  } | null;
};

const readAll = async (makeQuery: () => any) => {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
};

const normalizeLabel = (value: string) => value.trim().replace(/\s+/g, ' ');
const normalizeGenre = (value: string) => normalizeLabel(value).toLowerCase();

const isCancelled = (status?: string | null) => /cancel/i.test(String(status ?? ''));

const eventDateOf = (row: AttendanceRow) =>
  String(row.events?.event_date ?? row.Event_date ?? '').slice(0, 10);

const withinSnapshot = (ymd: string, cutoffUtc: Date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  if (ymd < `${YEAR}-01-01` || ymd > `${YEAR}-12-31`) return false;
  const end = cutoffUtc.toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const cap = end < today ? end : today;
  return ymd <= cap;
};

/** Match personal Rewind eligibility: attended, real review, or rated — public only. */
const isEligiblePublicAttendance = (row: AttendanceRow) => {
  if (row.is_public === false) return false;
  if (row.was_there === true) return true;
  const text = String(row.review_text ?? '').trim();
  if (text && text !== 'ATTENDANCE_ONLY') return true;
  if (typeof row.rating === 'number' && row.rating > 0) return true;
  return false;
};

type RankBucket = {
  id: string;
  label: string;
  imageUrl?: string;
  users: Set<string>;
};

const rankItems = (buckets: Map<string, RankBucket>): RankedItem[] => {
  const eligible = [...buckets.values()]
    .filter((bucket) => bucket.users.size >= MIN_CONTRIBUTING_USERS_PER_ITEM)
    .sort((a, b) => {
      const byUsers = b.users.size - a.users.size;
      if (byUsers) return byUsers;
      const byLabel = a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
      if (byLabel) return byLabel;
      return a.id.localeCompare(b.id);
    })
    .slice(0, MAX_LIST_ENTRIES)
    .map(({ id, label, imageUrl }) => (imageUrl ? { id, label, imageUrl } : { id, label }));
  return eligible.length >= MIN_LIST_ENTRIES ? eligible : [];
};

export async function computeRewind2026Community(
  db: Db,
  cutoffUtc = REWIND_SNAPSHOT_CUTOFF_UTC,
): Promise<{ community: Community; cutoffAt: string; contributingUsers: number }> {
  const rows = (await readAll(() =>
    db
      .from('reviews')
      .select(
        'user_id, event_id, artist_id, venue_id, Event_date, rating, review_text, was_there, is_public, genre_tags, artists(name, image_url, genres), venues(name), events(event_status, event_date, genres, artist_id, venue_id)',
      )
      .eq('is_draft', false)
      .order('user_id'),
  )) as AttendanceRow[];

  // Distinct eligible attendance keys: one credit per user per event (or date+artist fallback).
  const seenAttendance = new Set<string>();
  const contributingUsers = new Set<string>();
  const artists = new Map<string, RankBucket>();
  const venues = new Map<string, RankBucket>();
  const genres = new Map<string, RankBucket>();
  const months = new Map<string, Set<string>>();

  for (const row of rows) {
    if (isCancelled(row.events?.event_status)) continue;
    if (!isEligiblePublicAttendance(row)) continue;
    const ymd = eventDateOf(row);
    if (!withinSnapshot(ymd, cutoffUtc)) continue;
    const userId = String(row.user_id);
    if (!userId) continue;

    const eventKey = row.event_id
      ? `e:${row.event_id}`
      : `d:${ymd}:a:${row.artist_id ?? row.events?.artist_id ?? ''}:v:${row.venue_id ?? row.events?.venue_id ?? ''}`;
    const attendanceKey = `${userId}|${eventKey}`;
    if (seenAttendance.has(attendanceKey)) continue;
    seenAttendance.add(attendanceKey);
    contributingUsers.add(userId);

    const artistId = String(row.artist_id ?? row.events?.artist_id ?? '').trim();
    const artistName = normalizeLabel(String(row.artists?.name ?? ''));
    if (artistId && artistName) {
      const bucket = artists.get(artistId) ?? {
        id: artistId,
        label: artistName,
        imageUrl: row.artists?.image_url ? String(row.artists.image_url) : undefined,
        users: new Set<string>(),
      };
      // One user credit per artist even if multiple eligible events.
      bucket.users.add(userId);
      if (!bucket.imageUrl && row.artists?.image_url) bucket.imageUrl = String(row.artists.image_url);
      artists.set(artistId, bucket);
    }

    const venueId = String(row.venue_id ?? row.events?.venue_id ?? '').trim();
    const venueName = normalizeLabel(String(row.venues?.name ?? ''));
    if (venueId && venueName) {
      const bucket = venues.get(venueId) ?? {
        id: venueId,
        label: venueName,
        users: new Set<string>(),
      };
      bucket.users.add(userId);
      venues.set(venueId, bucket);
    }

    const genreSet = new Set<string>();
    for (const raw of [
      ...(Array.isArray(row.genre_tags) ? row.genre_tags : []),
      ...(Array.isArray(row.events?.genres) ? row.events.genres : []),
      ...(Array.isArray(row.artists?.genres) ? row.artists.genres : []),
    ]) {
      const key = normalizeGenre(String(raw ?? ''));
      if (key) genreSet.add(key);
    }
    for (const key of genreSet) {
      const label = normalizeLabel(key.replace(/\b\w/g, (c) => c.toUpperCase()));
      const bucket = genres.get(key) ?? { id: key, label, users: new Set<string>() };
      bucket.users.add(userId);
      genres.set(key, bucket);
    }

    const monthIndex = Number(ymd.slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      const month = MONTHS[monthIndex];
      const set = months.get(month) ?? new Set<string>();
      set.add(`${userId}|${ymd}`); // dedupe attendance days for peak month
      months.set(month, set);
    }
  }

  const community: Community = { artists: [], genres: [] };
  if (contributingUsers.size < MIN_CONTRIBUTING_USERS_OVERALL) {
    return {
      community,
      cutoffAt: cutoffUtc.toISOString(),
      contributingUsers: contributingUsers.size,
    };
  }

  community.artists = rankItems(artists);
  community.genres = rankItems(genres);
  const venueList = rankItems(venues);
  if (venueList.length) community.venues = venueList;

  // Peak month: unique winner only; omit on ties.
  let peakMonth: string | undefined;
  let peakScore = -1;
  let tied = false;
  for (const [month, set] of months) {
    if (set.size < MIN_CONTRIBUTING_USERS_PER_ITEM) continue;
    if (set.size > peakScore) {
      peakScore = set.size;
      peakMonth = month;
      tied = false;
    } else if (set.size === peakScore) {
      tied = true;
    }
  }
  if (peakMonth && !tied) community.peakMonth = peakMonth;

  return {
    community: sanitizeCommunityForClient(community),
    cutoffAt: cutoffUtc.toISOString(),
    contributingUsers: contributingUsers.size,
  };
}

