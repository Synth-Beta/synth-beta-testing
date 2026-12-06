import type { SynthSupabaseClient } from '@synth/shared';
import { SNAPSHOT_CUTOFF_YMD, YEAR, type Personal, type RankedItem } from './rewindData';

type ReviewRow = {
  event_id: string | null;
  artist_id: string | null;
  venue_id: string | null;
  Event_date: string | null;
  artists?: { name?: string | null; image_url?: string | null } | null;
  venues?: { name?: string | null } | null;
  events?: { event_status?: string | null; event_date?: string | null } | null;
};

const cutoffYmd = SNAPSHOT_CUTOFF_YMD;

/**
 * Authenticated user's own 2026 attendance for personal slides.
 * Omits zeros / empty lists so buildSlides can drop unsupported slides.
 */
export async function loadPersonalRewind(
  client: SynthSupabaseClient,
  userId: string,
): Promise<Personal | undefined> {
  const { data, error } = await client
    .from('reviews')
    .select('event_id, artist_id, venue_id, Event_date, artists(name, image_url), venues(name), events(event_status, event_date)')
    .eq('user_id', userId)
    .eq('is_draft', false)
    .gte('Event_date', `${YEAR}-01-01`)
    .lte('Event_date', cutoffYmd)
    .order('Event_date', { ascending: false });

  if (error) throw error;

  const seen = new Set<string>();
  const artistCounts = new Map<string, { item: RankedItem; count: number }>();
  const venueCounts = new Map<string, { item: RankedItem; count: number }>();
  let shows = 0;

  for (const row of (data ?? []) as ReviewRow[]) {
    if (/cancel/i.test(String(row.events?.event_status ?? ''))) continue;
    const ymd = String(row.Event_date ?? row.events?.event_date ?? '').slice(0, 10);
    if (ymd < `${YEAR}-01-01` || ymd > cutoffYmd) continue;
    const key = row.event_id
      ? `e:${row.event_id}`
      : `d:${ymd}:a:${row.artist_id ?? ''}:v:${row.venue_id ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    shows += 1;

    const artistId = String(row.artist_id ?? '').trim();
    const artistName = String(row.artists?.name ?? '').trim();
    if (artistId && artistName) {
      const prev = artistCounts.get(artistId);
      artistCounts.set(artistId, {
        count: (prev?.count ?? 0) + 1,
        item: {
          id: artistId,
          label: artistName,
          imageUrl: row.artists?.image_url ? String(row.artists.image_url) : undefined,
        },
      });
    }

    const venueId = String(row.venue_id ?? '').trim();
    const venueName = String(row.venues?.name ?? '').trim();
    if (venueId && venueName) {
      const prev = venueCounts.get(venueId);
      venueCounts.set(venueId, {
        count: (prev?.count ?? 0) + 1,
        item: { id: venueId, label: venueName },
      });
    }
  }

  if (!Number.isSafeInteger(shows) || shows <= 0) return undefined;

  const rank = (map: Map<string, { item: RankedItem; count: number }>) =>
    [...map.values()]
      .sort((a, b) => b.count - a.count || a.item.label.localeCompare(b.item.label))
      .slice(0, 5)
      .map((entry) => entry.item);

  const personal: Personal = { shows, artists: rank(artistCounts) };
  const venues = rank(venueCounts);
  if (venues.length) personal.venues = venues;
  return personal;
}
