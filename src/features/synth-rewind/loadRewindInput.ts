import { fetchPassportUnlockProgress, searchArtistsFuzzy, type SynthSupabaseClient } from '@synth/shared';
import { SNAPSHOT_CUTOFF_YMD, YEAR } from './rewindData';
import type { Input, Named, Show } from './engine/rewind.ts';

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};

const ymd = (value: string | null | undefined) => String(value ?? '').slice(0, 10);

/**
 * Maps authenticated user rows → Rewind Input (SPEC: distinct attended events,
 * exclude drafts/cancelled/RSVP-only, freeze at campaign cutoff).
 */
export async function loadRewindInput(
  client: SynthSupabaseClient,
  userId: string,
  cutoff = SNAPSHOT_CUTOFF_YMD,
): Promise<Input> {
  const [
    userRes,
    reviewsRes,
    passport,
    followsRes,
    bucketRes,
    streamingRes,
    friendsRes,
  ] = await Promise.all([
    client
      .from('users')
      .select('name, username, location_city, location_state, latitude, longitude')
      .eq('user_id', userId)
      .maybeSingle(),
    // Per-user fetch is small; date eligibility is applied in memory on events.event_date.
    client
      .from('reviews')
      .select(
        'id, event_id, artist_id, venue_id, Event_date, rating, review_text, photos, videos, genre_tags, attendees, was_there, is_draft, setlist, artists(id, name, image_url, genres), venues(id, name, image_url, city, state, country, latitude, longitude), events(id, event_date, event_status, genres, venue_city, venue_state, latitude, longitude, tour_name, title)',
      )
      .eq('user_id', userId)
      .eq('is_draft', false)
      .order('Event_date', { ascending: true }),
    fetchPassportUnlockProgress(client, userId),
    client.from('artist_follows').select('artist_id, artists(id, name, image_url)').eq('user_id', userId).limit(40),
    client.from('bucket_list').select('entity_id, entity_name, metadata').eq('user_id', userId).order('rank_order', { ascending: true }).limit(20),
    client.from('user_streaming_stats').select('top_artists, profile_data').eq('user_id', userId).maybeSingle(),
    client
      .from('user_relationships')
      .select('id, created_at, updated_at, status')
      .or(`user_id.eq.${userId},related_user_id.eq.${userId}`)
      .eq('relationship_type', 'friend')
      .eq('status', 'accepted')
      .gte('created_at', `${YEAR}-01-01`)
      .lte('created_at', `${cutoff}T23:59:59.999Z`),
  ]);

  if (reviewsRes.error) throw reviewsRes.error;

  const user = userRes.data as {
    name?: string | null;
    username?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  const homeLat = Number(user?.latitude);
  const homeLng = Number(user?.longitude);
  const hasHome = Number.isFinite(homeLat) && Number.isFinite(homeLng);

  const isEligibleAttendance = (row: any) => {
    if (row?.was_there === true) return true;
    const text = String(row?.review_text ?? '').trim();
    if (text && text !== 'ATTENDANCE_ONLY') return true;
    if (typeof row?.rating === 'number' && row.rating > 0) return true;
    return false;
  };

  const byEvent = new Map<string, Show>();
  for (const row of (reviewsRes.data ?? []) as any[]) {
    if (/cancel/i.test(String(row.events?.event_status ?? ''))) continue;
    if (!isEligibleAttendance(row)) continue;
    // Prefer the event's actual date (when the concert occurred), not post/created time.
    const date = ymd(row.events?.event_date ?? row.Event_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(`${YEAR}-`) || date > cutoff) continue;
    // Exclude future concerts relative to "today" as well as the campaign cutoff.
    const todayYmd = new Date().toISOString().slice(0, 10);
    if (date > todayYmd) continue;

    const eventId = String(row.event_id ?? row.events?.id ?? row.id);
    const existing = byEvent.get(eventId);

    const artistName = String(row.artists?.name ?? '').trim();
    const artistId = String(row.artist_id ?? row.artists?.id ?? '').trim();
    const artists: Named[] =
      artistId && artistName
        ? [{ id: artistId, name: artistName, image: row.artists?.image_url ? String(row.artists.image_url) : undefined }]
        : existing?.artists ?? [];

    const venueName = String(row.venues?.name ?? '').trim();
    const venueId = String(row.venue_id ?? row.venues?.id ?? '').trim();
    const venue: Named | undefined =
      venueId && venueName
        ? { id: venueId, name: venueName, image: row.venues?.image_url ? String(row.venues.image_url) : undefined }
        : existing?.venue;

    const city = String(row.venues?.city ?? row.events?.venue_city ?? '').trim() || undefined;
    const region = String(row.venues?.state ?? row.events?.venue_state ?? '').trim() || undefined;
    const country = String(row.venues?.country ?? '').trim() || undefined;

    const genres = [
      ...(Array.isArray(row.genre_tags) ? row.genre_tags : []),
      ...(Array.isArray(row.events?.genres) ? row.events.genres : []),
      ...(Array.isArray(row.artists?.genres) ? row.artists.genres : []),
    ]
      .map((g) => String(g).trim())
      .filter(Boolean);

    const photos = Array.isArray(row.photos) ? row.photos.map(String).filter(Boolean) : [];
    const videos = Array.isArray(row.videos) ? row.videos.map(String).filter(Boolean) : [];
    const mediaCount = photos.length + videos.length;
    const tagged = Array.isArray(row.attendees) ? row.attendees.filter(Boolean).length : 0;
    const rating = typeof row.rating === 'number' && row.rating >= 1 && row.rating <= 5 ? row.rating : undefined;
    const rawReview = String(row.review_text ?? '').trim();
    const review = rawReview && rawReview !== 'ATTENDANCE_ONLY' ? rawReview : undefined;
    const festival = /festival/i.test(String(row.events?.tour_name ?? row.events?.title ?? ''))
      || genres.some((g) => /festival/i.test(g));

    let distanceKm: number | undefined;
    const vLat = Number(row.venues?.latitude ?? row.events?.latitude);
    const vLng = Number(row.venues?.longitude ?? row.events?.longitude);
    if (hasHome && Number.isFinite(vLat) && Number.isFinite(vLng)) {
      distanceKm = haversineKm(homeLat, homeLng, vLat, vLng);
    }

    const show: Show = {
      id: eventId,
      date,
      artists: artists.length ? artists : existing?.artists ?? [],
      venue: venue ?? existing?.venue,
      city: city ?? existing?.city,
      region: region ?? existing?.region,
      country: country ?? existing?.country,
      genres: [...new Set([...(existing?.genres ?? []), ...genres])],
      rating: rating ?? existing?.rating,
      review: review ?? existing?.review,
      photo: photos[0] ?? existing?.photo,
      festival: festival || existing?.festival,
      distanceKm: distanceKm ?? existing?.distanceKm,
      tagged: Math.max(tagged, existing?.tagged ?? 0),
      hasSetlist: Boolean(row.setlist) || existing?.hasSetlist,
      mediaCount: Math.max(mediaCount, existing?.mediaCount ?? 0),
    };

    // Prefer richer review when merging duplicates for the same event.
    if (existing) {
      if ((review?.length ?? 0) > (existing.review?.length ?? 0)) show.review = review;
      if ((rating ?? 0) > (existing.rating ?? 0)) show.rating = rating;
      if (!existing.photo && photos[0]) show.photo = photos[0];
      if (artists.length && !existing.artists.length) show.artists = artists;
    }
    byEvent.set(eventId, show);
  }

  const followedArtists: Named[] = ((followsRes.data ?? []) as any[])
    .map((row) => {
      const id = String(row.artist_id ?? row.artists?.id ?? '');
      const name = String(row.artists?.name ?? '').trim();
      if (!id || !name) return null;
      return { id, name, image: row.artists?.image_url ? String(row.artists.image_url) : undefined } as Named;
    })
    .filter(Boolean) as Named[];

  const bucketList: Named[] = ((bucketRes.data ?? []) as any[])
    .map((row) => {
      const id = String(row.entity_id ?? row.metadata?.artist_id ?? row.entity_name ?? '');
      const name = String(row.entity_name ?? row.metadata?.name ?? '').trim();
      if (!id || !name) return null;
      return { id, name, image: row.metadata?.image_url ? String(row.metadata.image_url) : undefined } as Named;
    })
    .filter(Boolean) as Named[];

  const stamps: Named[] = [...passport.cities, ...passport.venues, ...passport.artists]
    .filter((e) => ymd(e.unlocked_at) >= `${YEAR}-01-01` && ymd(e.unlocked_at) <= cutoff)
    .slice(0, 12)
    .map((e) => ({ id: e.id, name: e.entity_name }));

  const topStreaming: Named[] = [];
  const stream = streamingRes.data as { top_artists?: any[]; profile_data?: any } | null;
  const rawArtists = Array.isArray(stream?.top_artists)
    ? stream!.top_artists
    : Array.isArray(stream?.profile_data?.top_artists)
      ? stream!.profile_data.top_artists
      : [];
  for (const item of rawArtists.slice(0, 8)) {
    const name = String(item?.name ?? item?.artist_name ?? '').trim();
    const id = String(item?.id ?? item?.spotify_id ?? name).trim();
    if (name) topStreaming.push({ id, name, image: item?.image_url ? String(item.image_url) : undefined });
  }

  return {
    userId,
    name: user?.name?.trim() || user?.username?.trim() || undefined,
    year: YEAR,
    cutoff,
    shows: [...byEvent.values()],
    friendsMade: Array.isArray(friendsRes.data) ? friendsRes.data.length : 0,
    stamps: stamps.length ? stamps : undefined,
    bucketList: bucketList.length ? bucketList : undefined,
    followedArtists: followedArtists.length ? followedArtists : undefined,
    topStreamingArtists: topStreaming.length ? topStreaming : undefined,
    // Do not mirror bucketList into savedArtists (avoids duplicate wishlist/saved slides).
  };
}

export async function searchNamedArtists(
  client: SynthSupabaseClient,
  query: string,
  signal: AbortSignal,
): Promise<Named[]> {
  if (signal.aborted || query.trim().length < 2) return [];
  const rows = await searchArtistsFuzzy(client, query.trim(), 8);
  if (signal.aborted) return [];
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    image: row.image_url ? String(row.image_url) : undefined,
  }));
}
