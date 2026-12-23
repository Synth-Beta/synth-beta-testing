import { supabase } from '@/integrations/supabase/client';
import { normalizeCityName } from '@/utils/cityNormalization';
import type { JamBaseEvent } from '@/types/eventTypes';
import { cacheService, CacheTTL } from './cacheService';
import { logger } from '@/utils/logger';
import { filterContentForMinors } from '@/utils/contentFilter';
import { resolveStoredImageUrl } from '@/utils/eventImageFallbacks';
import { isEventUpcomingForFeed } from '@/utils/localYmd';
import { FEED_HORIZON_DAYS } from '@synth/shared';

function feedRpcShouldFallback(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: string; message?: string };
  return (
    e.code === '42883' ||
    e.code === 'PGRST116' ||
    e.code === 'PGRST204' ||
    e.code === '57014' ||
    e.code === 'PGRST002' ||
    /get_or_refresh_feed_v5_cached|statement timeout|canceling statement|schema cache/i.test(
      String(e.message || '')
    )
  );
}

function eventHasDisplayImage(event: PersonalizedEvent): boolean {
  if (resolveStoredImageUrl(event.event_media_url)) return true;
  if (resolveStoredImageUrl(event.poster_image_url)) return true;
  const imgs = event.images;
  if (Array.isArray(imgs)) {
    return imgs.some(
      (img) =>
        img &&
        typeof img === 'object' &&
        typeof (img as { url?: string }).url === 'string' &&
        resolveStoredImageUrl((img as { url: string }).url)
    );
  }
  return false;
}

/**
 * Row returned by the Supabase personalized feed RPC.
 * Keep this in sync with the Supabase function definition.
 */
type PersonalizedFeedRow = {
  event_id: string;
  title: string | null;
  artist_name: string | null;
  artist_id?: string | null;
  artist_uuid?: string | null;
  venue_name: string | null;
  venue_id?: string | null;
  venue_uuid?: string | null;
  venue_city: string | null;
  venue_state?: string | null;
  venue_address?: string | null;
  venue_zip?: string | null;
  event_date: string;
  doors_time?: string | null;
  description?: string | null;
  genres: string[] | null;
  latitude: number | string | null;
  longitude: number | string | null;
  ticket_urls: string[] | null;
  ticket_available?: boolean | null;
  price_range: string | null;
  ticket_price_min?: number | string | null;
  ticket_price_max?: number | string | null;
  relevance_score: number | null;
  friend_interest_count: number | null;
  total_interest_count: number | null;
  is_promoted: boolean | null;
  promotion_tier: string | null;
  distance_miles: number | string | null;
  poster_image_url: string | null;
  images?: any | null; // JSONB array of images from Ticketmaster/events
  event_media_url?: string | null; // Direct media URL from event_media_url field
  created_at?: string | null;
  updated_at?: string | null;
};

export interface PersonalizedEvent extends JamBaseEvent {
  relevance_score?: number;
  /** New show from an artist the user follows / bucket-listed, pinned by the RPC. */
  just_announced?: boolean;
  user_is_interested?: boolean;
  interested_count?: number;
  friends_interested_count?: number;
  distance_miles?: number | null;
  poster_image_url?: string | null;
  event_media_url?: string | null;
  recommendation_reason?: string;  // 'just_released', 'because_you_follow_artist', 'because_you_follow_venue', 'because_you_love_genre'
  recommendation_context?: string; // Additional context (artist name, genre name, etc.)
}

export interface UserMusicProfile {
  user_id: string;
  top_genres: Array<{ genre: string; score: number; count: number }>;
  top_artists: Array<{ artist: string; score: number; count: number }>;
  total_artist_interactions: number;
  total_song_interactions: number;
  total_genre_interactions: number;
  artists_followed: number;
  events_interested: number;
  reviews_written: number;
  has_streaming_data: boolean;
}

export interface PersonalizedFeedFilters {
  genres?: string[];
  selectedCities?: string[];
  dateRange?: { from?: Date; to?: Date };
  daysOfWeek?: number[];
  filterByFollowing?: 'all' | 'following';
  radiusMiles?: number;
  city?: string;
  /** V4-style: include past events (default false) */
  includePast?: boolean;
  /** V4-style: max days ahead for event date (default 90) */
  maxDaysAhead?: number;
  /** V4-style: state/region filter (e.g. venue_state) */
  state?: string;
  /** Direct lat/lng for geo filtering (faster than city string matching) */
  latitude?: number;
  longitude?: number;
}

// V3 Feed Types
export type FeedItemType = 'event' | 'review' | 'friend_suggestion' | 'group_chat';

export interface FeedItem {
  id: string;
  type: FeedItemType;
  score: number;
  payload: Record<string, any>;
  context: {
    because?: string[];
    author?: string;
    event?: string;
    [key: string]: any;
  };
  created_at: string;
}

export interface UnifiedFeedResponse {
  items: FeedItem[];
  has_more: boolean;
}

// V5 Feed: sectioned events (following, recommending, trending)
export type FeedV5Section = 'following' | 'recommending' | 'trending';

export interface FeedV5Row {
  section: FeedV5Section;
  id: string;
  score: number;
  payload: Record<string, any>;
  context: {
    cluster_path_slug?: string | null;
    total_interest_count?: number;
    user_is_interested?: boolean;
    [key: string]: any;
  };
}

export interface FeedV5SectionResult {
  events: PersonalizedEvent[];
  hasMore: boolean;
}

export interface FeedV5Result {
  following: FeedV5SectionResult;
  recommending: FeedV5SectionResult;
  trending: FeedV5SectionResult;
}

const DEFAULT_RADIUS_MILES = 50;
const EARLIEST_DATE = new Date(0).toISOString();

type NormalizedFilters = {
  genres?: string[];
  cleanedCities?: string[];
  originalCities: string[];
  city: string | null;
  cityCoordinates?: { lat: number; lng: number } | null; // City center coordinates for radius filtering
  radiusMiles: number;
  dateStartIso?: string;
  dateEndIso?: string;
  dateStart?: Date;
  dateEnd?: Date;
  daysOfWeek?: number[];
  followingOnly: boolean;
  /** V4-style: include past events */
  includePast: boolean;
  /** V4-style: max days ahead (default 90) */
  maxDaysAhead: number;
  /** V4-style: state filter */
  state: string | null;
  debugSummary: {
    city: string | null;
    lat?: number;
    lng?: number;
    radius: number;
    genres: number;
    citiesSelected: number;
    daysOfWeek: number;
    followingOnly: boolean;
  };
};

/**
 * Personalization Engine V5: unified randomized events feed.
 * Calls get_personalized_feed_v5 RPC which returns all events in one randomized list.
 */
export class PersonalizationEngineV5 {
  /**
   * Fetch unified randomized feed - all events in one shuffled list.
   */
  static async getUnifiedFeed(
    userId: string,
    limit: number = 20,
    offset: number = 0,
    filters?: PersonalizedFeedFilters
  ): Promise<{ events: (PersonalizedEvent & { event_type?: string })[]; hasMore: boolean }> {
    const normalizedFilters = await PersonalizedFeedService['normalizeFilters'](filters);
    const hasCoordinates = normalizedFilters.cityCoordinates?.lat != null && normalizedFilters.cityCoordinates?.lng != null;
    
    const rpcPayload = {
      p_user_id: userId,
      p_section: null, // null = unified feed
      p_limit: limit,
      p_offset: offset,
      p_city_lat: normalizedFilters.cityCoordinates?.lat ?? null,
      p_city_lng: normalizedFilters.cityCoordinates?.lng ?? null,
      p_radius_miles: normalizedFilters.radiusMiles ?? DEFAULT_RADIUS_MILES,
      p_include_past: normalizedFilters.includePast,
      p_city_filter: hasCoordinates ? null : (normalizedFilters.city ?? null),
      p_state_filter: hasCoordinates ? null : (normalizedFilters.state ?? null),
      p_max_days_ahead: normalizedFilters.maxDaysAhead,
    };
    
    logger.debug('🔍 [FeedV5] getUnifiedFeed RPC payload:', rpcPayload);
    
    try {
      let data: any;
      let error: any;

      // Try the server-side cached wrapper first (10-min cache per user/location in DB).
      // If it doesn't exist (e.g. not yet deployed), fall back to the direct function.
      // No location = nationwide feed (~6s). The wrapper adds a cache write on top and always
      // hit the 8s statement timeout there, so those users waited 8s for nothing before the
      // direct call. Skip the wrapper when there is no location to key a useful cache on.
      const hasLocation = hasCoordinates || !!normalizedFilters.city || !!normalizedFilters.state;
      const cached = hasLocation
        ? await supabase.rpc('get_or_refresh_feed_v5_cached', rpcPayload)
        : { data: null, error: { code: '42883', message: 'skipped: no location' } };
      const cacheWrapperMissing =
        cached.error &&
        ((cached.error as any).code === '42883' ||   // function does not exist
          (cached.error as any).code === 'PGRST116' || // wrong signature
          (cached.error as any).code === 'PGRST204' || // not in schema cache
          /could not find the function/i.test(String((cached.error as any).message || '')));
      if (cacheWrapperMissing) {
        const direct = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
        data = direct.data;
        error = direct.error;
      } else {
        data = cached.data;
        error = cached.error;
      }

      if (error) {
        const isTimeout =
          (error as { code?: string })?.code === '57014' ||
          /statement timeout|canceling statement/i.test(String((error as { message?: string })?.message || ''));
        if (isTimeout) {
          logger.warn('⚠️ Feed RPC timed out, retrying once…', error);
          const retry = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        const isTimeout =
          (error as { code?: string })?.code === '57014' ||
          /statement timeout|canceling statement/i.test(String((error as { message?: string })?.message || ''));
        if (isTimeout) {
          logger.warn('⚠️ Feed RPC timed out after retry:', error);
        } else {
          logger.error('❌ get_personalized_feed_v5 error:', error);
        }
        // Throw instead of returning an empty result: a real backend failure must
        // surface as an error, not as "0 events found". Swallowing it here made
        // react-query treat an RPC 500 as a successful empty fetch, overwriting
        // any previously-loaded feed with nothing and showing users a dead-end
        // "no events" message instead of retrying. Let react-query's built-in
        // retry/backoff and cached-data-on-error behavior handle this instead.
        throw error;
      }
      
      let rows = (data ?? []) as FeedV5Row[];
      logger.debug('🔍 [FeedV5] Raw RPC response:', rows.length, 'events');

      // Fallback: when we have coordinates but get 0 events, retry without geo filter.
      // Events may lack lat/lng in DB; without filter we get nationwide results.
      if (rows.length === 0 && hasCoordinates) {
        console.warn('⚠️ [FeedV5] 0 events with coordinates, retrying without location filter');
        const fallbackPayload = { ...rpcPayload, p_city_lat: null, p_city_lng: null };
        let fallbackData: any;
        let fallbackError: any;
        {
          const fallbackResult = await supabase.rpc('get_personalized_feed_v5', fallbackPayload);
          fallbackData = fallbackResult.data;
          fallbackError = fallbackResult.error;
        }
        const fallbackCount = Array.isArray(fallbackData) ? fallbackData.length : 0;
        if (fallbackError) {
          console.warn('⚠️ [FeedV5] Fallback RPC error:', fallbackError);
        } else if (fallbackCount > 0) {
          rows = fallbackData as FeedV5Row[];
          console.warn('✅ [FeedV5] Fallback (no location) returned', rows.length, 'events');
        } else {
          console.warn('⚠️ [FeedV5] Fallback also returned 0 events (DB may have no upcoming events)');
        }
      }
      
      // Map rows to events, preserving event_type from context
      let events = rows.map((row) => {
        const event = PersonalizationEngineV5.rowToEvent(row);
        return {
          ...event,
          event_type: row.context?.event_type ?? row.section ?? 'trending',
          just_announced: row.context?.just_announced === true,
        };
      });

      events = await PersonalizationEngineV5.enrichEventsWithArtistImages(events);
      events = await PersonalizationEngineV5.enrichEventsWithVenueLocations(events);

      if (!normalizedFilters.includePast) {
        events = events.filter((event) => isEventUpcomingForFeed(event.event_date));
      }

      return {
        events,
        hasMore: rows.length >= limit,
      };
    } catch (err) {
      logger.error('❌ get_personalized_feed_v5 exception:', err);
      // Rethrow (see the error branch above for why this must not resolve to
      // an empty feed) so the caller/react-query sees a real failure.
      throw err;
    }
  }

  /**
   * Fetch one section of the v5 feed (following | recommending | trending).
   * @deprecated Use getUnifiedFeed instead for the unified randomized feed.
   */
  static async getSection(
    userId: string,
    section: FeedV5Section,
    limit: number = 20,
    offset: number = 0,
    filters?: PersonalizedFeedFilters
  ): Promise<FeedV5SectionResult> {
    const normalizedFilters = await PersonalizedFeedService['normalizeFilters'](filters);
    const rpcPayload = {
      p_user_id: userId,
      p_section: section,
      p_limit: limit,
      p_offset: offset,
      p_city_lat: normalizedFilters.cityCoordinates?.lat ?? null,
      p_city_lng: normalizedFilters.cityCoordinates?.lng ?? null,
      p_radius_miles: normalizedFilters.radiusMiles ?? DEFAULT_RADIUS_MILES,
      p_include_past: normalizedFilters.includePast,
      p_city_filter: normalizedFilters.city ?? null,
      p_state_filter: normalizedFilters.state ?? null,
      p_max_days_ahead: normalizedFilters.maxDaysAhead,
    };
    try {
      const { data, error } = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
      if (error) {
        const isTimeout = error?.code === '57014' || /statement timeout|canceling statement/i.test(String(error?.message || ''));
        if (isTimeout) {
          logger.warn('⚠️ Feed RPC timed out:', { section, error });
        } else {
          logger.error('❌ get_personalized_feed_v5 error:', { section, error });
        }
        return { events: [], hasMore: false };
      }
      const rows = (data ?? []) as FeedV5Row[];
      const events = rows.map((row) => PersonalizationEngineV5.rowToEvent(row));
      const filtered = PersonalizedFeedService['applyClientSideFilters'](
        events.map((e) => PersonalizationEngineV5.eventToFeedRow(e)),
        normalizedFilters,
        normalizedFilters.includePast
      );
      const finalEvents = filtered.map((row) => PersonalizedFeedService['mapRowToEvent'](row));
      return {
        events: finalEvents,
        hasMore: rows.length >= limit,
      };
    } catch (err) {
      logger.error('❌ get_personalized_feed_v5 exception:', { section, err });
      return { events: [], hasMore: false };
    }
  }

  /**
   * Fetch all three sections in one call (p_section NULL). Returns events grouped by section.
   */
  static async getAllSections(
    userId: string,
    limitPerSection: number = 20,
    filters?: PersonalizedFeedFilters
  ): Promise<FeedV5Result> {
    const normalizedFilters = await PersonalizedFeedService['normalizeFilters'](filters);
    // When we have lat/lng, skip city/state string filters (lat/lng is faster and more accurate)
    const hasCoordinates = normalizedFilters.cityCoordinates?.lat != null && normalizedFilters.cityCoordinates?.lng != null;
    const rpcPayload = {
      p_user_id: userId,
      p_section: null,
      p_limit: limitPerSection,
      p_offset: 0,
      p_city_lat: normalizedFilters.cityCoordinates?.lat ?? null,
      p_city_lng: normalizedFilters.cityCoordinates?.lng ?? null,
      p_radius_miles: normalizedFilters.radiusMiles ?? DEFAULT_RADIUS_MILES,
      p_include_past: normalizedFilters.includePast,
      // Skip city/state filters when using lat/lng (faster)
      p_city_filter: hasCoordinates ? null : (normalizedFilters.city ?? null),
      p_state_filter: hasCoordinates ? null : (normalizedFilters.state ?? null),
      p_max_days_ahead: normalizedFilters.maxDaysAhead,
    };
    logger.debug('🔍 [FeedV5] getAllSections RPC payload:', rpcPayload);
    try {
      const { data, error } = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
      if (error) {
        const isTimeout = error?.code === '57014' || /statement timeout|canceling statement/i.test(String(error?.message || ''));
        if (isTimeout) {
          logger.warn('⚠️ Feed RPC timed out:', error);
        } else {
          logger.error('❌ get_personalized_feed_v5 error:', error);
        }
        return {
          following: { events: [], hasMore: false },
          recommending: { events: [], hasMore: false },
          trending: { events: [], hasMore: false },
        };
      }
      const rows = (data ?? []) as FeedV5Row[];
      logger.debug('🔍 [FeedV5] Raw RPC response: total rows =', rows.length);
      
      // Count rows by section
      const sectionCounts: Record<string, number> = {};
      for (const row of rows) {
        sectionCounts[row.section] = (sectionCounts[row.section] || 0) + 1;
      }
      logger.debug('🔍 [FeedV5] Rows by section from RPC:', sectionCounts);
      
      const bySection: Record<FeedV5Section, PersonalizedEvent[]> = {
        following: [],
        recommending: [],
        trending: [],
      };
      for (const row of rows) {
        const section = row.section as FeedV5Section;
        if (section in bySection) {
          bySection[section].push(PersonalizationEngineV5.rowToEvent(row));
        }
      }
      logger.debug('🔍 [FeedV5] After grouping - following:', bySection.following.length, 'recommending:', bySection.recommending.length, 'trending:', bySection.trending.length);
      
      const followingFiltered = PersonalizedFeedService['applyClientSideFilters'](
        bySection.following.map((e) => PersonalizationEngineV5.eventToFeedRow(e)),
        normalizedFilters,
        normalizedFilters.includePast
      );
      const recommendingFiltered = PersonalizedFeedService['applyClientSideFilters'](
        bySection.recommending.map((e) => PersonalizationEngineV5.eventToFeedRow(e)),
        normalizedFilters,
        normalizedFilters.includePast
      );
      const trendingFiltered = PersonalizedFeedService['applyClientSideFilters'](
        bySection.trending.map((e) => PersonalizationEngineV5.eventToFeedRow(e)),
        normalizedFilters,
        normalizedFilters.includePast
      );
      logger.debug('🔍 [FeedV5] After client-side filtering - following:', followingFiltered.length, 'recommending:', recommendingFiltered.length, 'trending:', trendingFiltered.length);
      
      return {
        following: {
          events: followingFiltered.map((row) => PersonalizedFeedService['mapRowToEvent'](row)),
          hasMore: bySection.following.length >= limitPerSection,
        },
        recommending: {
          events: recommendingFiltered.map((row) => PersonalizedFeedService['mapRowToEvent'](row)),
          hasMore: bySection.recommending.length >= limitPerSection,
        },
        trending: {
          events: trendingFiltered.map((row) => PersonalizedFeedService['mapRowToEvent'](row)),
          hasMore: bySection.trending.length >= limitPerSection,
        },
      };
    } catch (err) {
      logger.error('❌ get_personalized_feed_v5 exception:', err);
      return {
        following: { events: [], hasMore: false },
        recommending: { events: [], hasMore: false },
        trending: { events: [], hasMore: false },
      };
    }
  }

  private static async enrichEventsWithArtistImages<T extends PersonalizedEvent>(
    events: T[]
  ): Promise<T[]> {
    const needsImage = events.filter((e) => e.artist_id && !eventHasDisplayImage(e));
    if (needsImage.length === 0) return events;

    const artistIds = [...new Set(needsImage.map((e) => e.artist_id).filter(Boolean))] as string[];
    const { data: artists, error: artistsError } = await supabase
      .from('artists')
      .select('id, image_url')
      .in('id', artistIds);
    if (artistsError) console.warn('[personalizedFeedService] artists query failed', artistsError);

    const imageByArtist = new Map(
      (artists || [])
        .map((a) => {
          const url = resolveStoredImageUrl(a.image_url);
          return url ? ([a.id, url] as const) : null;
        })
        .filter((entry): entry is readonly [string, string] => entry !== null)
    );

    return events.map((event) => {
      if (!event.artist_id || eventHasDisplayImage(event)) return event;
      const artistImage = imageByArtist.get(event.artist_id);
      if (!artistImage) return event;
      return { ...event, event_media_url: artistImage };
    });
  }

  /** Fill city/state from the venues table when the feed payload left them blank. */
  private static async enrichEventsWithVenueLocations<T extends PersonalizedEvent>(
    events: T[]
  ): Promise<T[]> {
    const missing = events.filter(
      (e) => e.venue_id && !String(e.venue_city || '').trim()
    );
    if (missing.length === 0) return events;

    const venueIds = [...new Set(missing.map((e) => e.venue_id).filter(Boolean))] as string[];
    const { data: venues, error: venuesError } = await supabase
      .from('venues')
      .select('id, city, state')
      .in('id', venueIds);
    if (venuesError) console.warn('[personalizedFeedService] venues query failed', venuesError);

    const byId = new Map((venues || []).map((v: { id: string; city?: string | null; state?: string | null }) => [v.id, v]));
    return events.map((event) => {
      if (String(event.venue_city || '').trim()) return event;
      const venue = event.venue_id ? byId.get(event.venue_id) : undefined;
      if (!venue) return event;
      return {
        ...event,
        venue_city: venue.city || event.venue_city,
        venue_state: event.venue_state || venue.state || null,
      };
    });
  }

  private static rowToEvent(row: FeedV5Row): PersonalizedEvent {
    const p = row.payload || {};
    const ctx = row.context || {};
    const eventId = p.id ?? row.id;
    return {
      id: eventId,
      jambase_event_id: eventId,
      title: p.title ?? 'Untitled Event',
      artist_name: p.artist_name ?? null,
      artist_id: p.artist_id ?? null,
      venue_name: p.venue_name ?? null,
      venue_id: p.venue_id ?? null,
      venue_city: p.venue_city ?? null,
      venue_state: p.venue_state ?? null,
      venue_address: p.venue_address ?? null,
      venue_zip: p.venue_zip ?? null,
      event_date: p.event_date,
      doors_time: p.doors_time ?? null,
      description: p.description ?? null,
      genres: Array.isArray(p.genres) ? p.genres : [],
      latitude: p.latitude ?? null,
      longitude: p.longitude ?? null,
      ticket_urls: Array.isArray(p.ticket_urls) ? p.ticket_urls : [],
      ticket_available: p.ticket_available ?? false,
      price_range: p.price_range ?? null,
      ticket_price_min: p.price_min ?? p.ticket_price_min ?? null,
      ticket_price_max: p.price_max ?? p.ticket_price_max ?? null,
      ticket_url: (Array.isArray(p.ticket_urls) && p.ticket_urls.length > 0) ? p.ticket_urls[0] : null,
      setlist: null,
      setlist_enriched: false,
      setlist_song_count: null,
      setlist_fm_id: null,
      setlist_fm_url: null,
      setlist_source: null,
      setlist_last_updated: null,
      tour_name: null,
      created_at: p.created_at ?? new Date().toISOString(),
      updated_at: p.updated_at ?? new Date().toISOString(),
      relevance_score: typeof row.score === 'number' ? row.score : 0,
      user_is_interested: ctx.user_is_interested ?? false,
      interested_count: ctx.total_interest_count ?? 0,
      friends_interested_count: ctx.friend_interest_count ?? p.friend_interest_count ?? null,
      poster_image_url: p.poster_image_url ?? null,
      event_media_url: p.event_media_url ?? (p.media_urls?.[0]) ?? null,
      images: p.images ?? null,
    } as PersonalizedEvent;
  }

  private static eventToFeedRow(event: PersonalizedEvent): PersonalizedFeedRow {
    return {
      event_id: event.id,
      title: event.title ?? null,
      artist_name: event.artist_name ?? null,
      artist_id: event.artist_id ?? null,
      artist_uuid: (event as any).artist_uuid ?? null,
      venue_name: event.venue_name ?? null,
      venue_id: event.venue_id ?? null,
      venue_uuid: (event as any).venue_uuid ?? null,
      venue_city: event.venue_city ?? null,
      venue_state: event.venue_state ?? null,
      venue_address: event.venue_address ?? null,
      venue_zip: event.venue_zip ?? null,
      event_date: event.event_date,
      doors_time: event.doors_time ?? null,
      description: event.description ?? null,
      genres: event.genres ?? [],
      latitude: event.latitude ?? null,
      longitude: event.longitude ?? null,
      ticket_urls: event.ticket_urls ?? [],
      ticket_available: event.ticket_available ?? null,
      price_range: event.price_range ?? null,
      ticket_price_min: event.price_min ?? (event as any).ticket_price_min ?? null,
      ticket_price_max: event.price_max ?? (event as any).ticket_price_max ?? null,
      relevance_score: event.relevance_score ?? null,
      friend_interest_count: event.friends_interested_count ?? null,
      total_interest_count: event.interested_count ?? null,
      is_promoted: (event as any).is_promoted ?? null,
      promotion_tier: (event as any).promotion_tier ?? null,
      distance_miles: event.distance_miles ?? null,
      poster_image_url: event.poster_image_url ?? null,
      images: event.images ?? null,
      event_media_url: event.event_media_url ?? null,
      created_at: event.created_at ?? null,
      updated_at: event.updated_at ?? null,
    };
  }
}

export class PersonalizedFeedService {
  // When the user_preferences table or its music_preference_signals column
  // is missing in a given Supabase project, we treat music data as
  // unavailable and short‑circuit future checks to avoid repeated 400s.
  private static userPreferencesAvailable = true;
  /**
   * Fetch unified personalized feed v3 (events, reviews, friend suggestions, group chats)
   * Uses the new unified feed structure with multiple content types
   */
  static async getPersonalizedFeedV3(
    userId: string,
    limit: number = 50,
    offset: number = 0,
    filters?: PersonalizedFeedFilters
  ): Promise<UnifiedFeedResponse> {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const normalizedFilters = await this.normalizeFilters(filters);

    const rpcPayload = {
      p_user_id: userId,
      p_limit: limit,
      p_offset: offset,
      p_city_lat: normalizedFilters.cityCoordinates?.lat ?? null,
      p_city_lng: normalizedFilters.cityCoordinates?.lng ?? null,
      p_radius_miles: normalizedFilters.radiusMiles,
    };

    try {
      logger.debug('📡 Calling get_personalized_feed_v3 with payload:', rpcPayload);
      const { data, error } = await supabase.rpc('get_personalized_feed_v3', rpcPayload);
      
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST204' || error.code === 'PGRST116' || error.message?.includes('does not exist')) {
          logger.warn('⚠️ get_personalized_feed_v3 RPC function not found');
          throw error;
        }
        logger.error('❌ get_personalized_feed_v3 error:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          error,
        });
        throw error;
      }

      const items: FeedItem[] = (data ?? []).map((row: any) => ({
        id: String(row.id),
        type: row.type as FeedItemType,
        score: Number(row.score) || 0,
        payload: row.payload || {},
        context: row.context || {},
        created_at: row.created_at || new Date().toISOString(),
      }));

      const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const duration = finishedAt - startedAt;

      logger.debug('✅ Unified feed v3 (RPC):', {
        userId,
        itemCount: items.length,
        types: items.reduce((acc, item) => {
          acc[item.type] = (acc[item.type] || 0) + 1;
          return acc;
        }, {} as Record<string, number>),
        loadTimeMs: Math.round(duration),
      });

      return {
        items,
        has_more: items.length === limit, // Simple heuristic - could be improved
      };
    } catch (rpcException) {
      logger.error('❌ get_personalized_feed_v3 exception:', rpcException);
      throw rpcException;
    }
  }

  /**
   * Fetch personalized events using the new Supabase RPC.
   * Falls back to a basic query if the RPC fails.
   * This is the v2 method - kept for backwards compatibility.
   */
  static async getPersonalizedFeed(
    userId: string,
    limit: number = 50,
    offset: number = 0,
    includePast: boolean = false,
    filters?: PersonalizedFeedFilters
  ): Promise<PersonalizedEvent[]> {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const normalizedFilters = await this.normalizeFilters(filters);

    // Create cache key based on all parameters (only cache first page)
    const shouldCache = offset === 0 && !includePast;
    const cacheKey = shouldCache 
      ? `personalized_feed_${userId}_${limit}_${normalizedFilters.cityCoordinates?.lat}_${normalizedFilters.cityCoordinates?.lng}_${normalizedFilters.genres?.join(',')}_${normalizedFilters.followingOnly}`
      : null;

      // Check cache first (only for first page)
      if (shouldCache && cacheKey) {
        const cached = cacheService.get<PersonalizedEvent[]>(cacheKey);
        if (cached) {
          logger.log('✅ Personalized feed (cached):', { count: cached.length, userId });
          return cached;
        }
      }

    // get_personalized_feed_v3 signature: (p_user_id UUID, p_limit INT, p_offset INT, p_city_lat NUMERIC, p_city_lng NUMERIC, p_radius_miles NUMERIC)
    // Note: v3 doesn't support p_include_past, p_genres, or p_following_only - these are handled client-side if needed
    // Convert numbers to strings for NUMERIC types to avoid type mismatches
    const rpcPayload: {
      p_user_id: string;
      p_limit: number;
      p_offset: number;
      p_city_lat: number | null;
      p_city_lng: number | null;
      p_radius_miles: number;
    } = {
      p_user_id: userId,
      p_limit: limit,
      p_offset: offset,
      p_city_lat: normalizedFilters.cityCoordinates?.lat ?? null,
      p_city_lng: normalizedFilters.cityCoordinates?.lng ?? null,
      p_radius_miles: normalizedFilters.radiusMiles ?? 50,
    };

    try {
      // Use feed v3 (3NF compliant) - remove review logic as requested
      logger.debug('📡 Calling get_personalized_feed_v3 with payload:', rpcPayload);
      const { data, error } = await supabase.rpc('get_personalized_feed_v3', rpcPayload);
      
      if (error) {
        // Handle different error types
        if (error.code === '42P01' || error.code === 'PGRST204' || error.code === 'PGRST116' || error.message?.includes('does not exist') || error.message?.includes('Could not find the function')) {
          logger.warn('⚠️ get_personalized_feed_v3 RPC function not found, using fallback feed');
          return this.getFallbackFeed(userId, limit, offset, includePast, normalizedFilters);
        }
        // 400 Bad Request usually means parameter mismatch or function signature issue
        if (error.code === '400' || error.code === 'PGRST202') {
          logger.error('❌ get_personalized_feed_v3 parameter/signature mismatch:', {
            code: error.code,
            message: error.message,
            hint: error.hint,
            payload: rpcPayload,
          });
          logger.warn('⚠️ Falling back to basic feed due to function signature mismatch');
          return this.getFallbackFeed(userId, limit, offset, includePast, normalizedFilters);
        }
        logger.error('❌ get_personalized_feed_v3 error:', error);
        return this.getFallbackFeed(userId, limit, offset, includePast, normalizedFilters);
      }

      // v3 returns FeedItem format: { id, type, score, payload (JSONB), context (JSONB), created_at }
      // Extract event data from payload when type is 'event', filter out reviews as requested
      const eventItems = (data ?? [])
        .filter((row: any) => row.type === 'event') // Remove review logic - only events
        .map((row: any) => {
          // Extract event data from payload JSONB
          const payload = row.payload || {};
          return {
            event_id: payload.event_id || row.id || '',
            title: payload.title ?? null,
            artist_name: payload.artist_name ?? null,
            artist_id: payload.artist_id ?? null,
            artist_uuid: payload.artist_uuid ?? null,
            venue_name: payload.venue_name ?? null,
            venue_id: payload.venue_id ?? null,
            venue_uuid: payload.venue_uuid ?? null,
            venue_city: payload.venue_city ?? null,
            venue_state: payload.venue_state ?? null,
            venue_address: payload.venue_address ?? null,
            venue_zip: payload.venue_zip ?? null,
            event_date: payload.event_date,
            doors_time: payload.doors_time ?? null,
            description: payload.description ?? null,
            genres: Array.isArray(payload.genres) ? payload.genres : [],
            latitude: payload.latitude ?? null,
            longitude: payload.longitude ?? null,
            ticket_urls: Array.isArray(payload.ticket_urls) ? payload.ticket_urls : [],
            ticket_available: payload.ticket_available ?? null,
            price_range: payload.price_range ?? null,
            ticket_price_min: payload.ticket_price_min ?? null,
            ticket_price_max: payload.ticket_price_max ?? null,
            relevance_score: row.score ?? null,
            friend_interest_count: payload.friend_interest_count ?? null,
            total_interest_count: payload.interested_count ?? null,
            is_promoted: payload.is_promoted ?? null,
            promotion_tier: payload.promotion_tier ?? null,
            distance_miles: payload.distance_miles ?? null,
            poster_image_url: payload.poster_image_url ?? null,
            event_media_url: payload.event_media_url ?? null,
            images: payload.images ?? null,
            created_at: row.created_at ?? null,
            updated_at: payload.updated_at ?? null,
          } as PersonalizedFeedRow;
        });
      
      logger.debug('📊 RPC v3 response (events only):', {
        rawDataCount: data?.length ?? 0,
        eventCount: eventItems.length,
        sampleEvent: eventItems[0] ? {
          title: eventItems[0].title,
          venue_city: eventItems[0].venue_city,
          event_date: eventItems[0].event_date,
          genres: eventItems[0].genres,
          event_date_parsed: eventItems[0].event_date ? new Date(eventItems[0].event_date).toISOString() : null,
          isPast: eventItems[0].event_date ? new Date(eventItems[0].event_date).getTime() < Date.now() : null,
        } : null,
        filters: normalizedFilters.debugSummary,
        allEventTypes: data?.map((r: any) => r.type) || [],
        cityCoordinates: normalizedFilters.cityCoordinates,
        cleanedCities: normalizedFilters.cleanedCities,
        originalCities: normalizedFilters.originalCities,
      });
      
      // Apply minimal client-side filtering since RPC already handles location and basic filtering
      // Only apply filters that RPC doesn't support (genres, date range, days of week)
      const filteredRows = this.applyClientSideFilters(eventItems, normalizedFilters, includePast);
      
      logger.debug('📊 After client-side filtering:', {
        filteredCount: filteredRows.length,
        removedCount: eventItems.length - filteredRows.length,
        sampleRemoved: eventItems.length > filteredRows.length && eventItems[0] ? {
          title: eventItems[0].title,
          event_date: eventItems[0].event_date,
          venue_city: eventItems[0].venue_city,
          genres: eventItems[0].genres,
        } : null,
      });
      
      const events = filteredRows.map((row) => this.mapRowToEvent(row));

      if (filteredRows.length === 0 && offset === 0) {
        // Log detailed information about why events were filtered
        const sampleEvents = eventItems.slice(0, 3).map(e => {
          const eventDate = e.event_date ? new Date(e.event_date) : null;
          const dateStart = normalizedFilters.dateStart;
          const dateEnd = normalizedFilters.dateEnd;
          
          // Calculate date range check using same logic as filter
          let dateRangeCheck: any = null;
          if (dateStart || dateEnd) {
            if (eventDate) {
              const eventYear = eventDate.getUTCFullYear();
              const eventMonth = eventDate.getUTCMonth();
              const eventDay = eventDate.getUTCDate();
              
              if (dateStart) {
                const startDate = new Date(dateStart);
                const startYear = startDate.getUTCFullYear();
                const startMonth = startDate.getUTCMonth();
                const startDay = startDate.getUTCDate();
                dateRangeCheck = {
                  ...dateRangeCheck,
                  beforeStart: eventYear < startYear || 
                    (eventYear === startYear && eventMonth < startMonth) ||
                    (eventYear === startYear && eventMonth === startMonth && eventDay < startDay),
                  startDate: `${startYear}-${String(startMonth + 1).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`,
                };
              }
              
              if (dateEnd) {
                const endDate = new Date(dateEnd);
                const endYear = endDate.getUTCFullYear();
                const endMonth = endDate.getUTCMonth();
                const endDay = endDate.getUTCDate();
                dateRangeCheck = {
                  ...dateRangeCheck,
                  afterEnd: eventYear > endYear || 
                    (eventYear === endYear && eventMonth > endMonth) ||
                    (eventYear === endYear && eventMonth === endMonth && eventDay > endDay),
                  endDate: `${endYear}-${String(endMonth + 1).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`,
                  eventDate: `${eventYear}-${String(eventMonth + 1).padStart(2, '0')}-${String(eventDay).padStart(2, '0')}`,
                };
              }
            }
          }
          
          return {
            title: e.title,
            event_date: e.event_date,
            event_date_parsed: eventDate?.toISOString(),
            venue_city: e.venue_city,
            genres: e.genres,
            isPast: eventDate ? eventDate.getTime() < Date.now() : null,
            dateRangeCheck,
          };
        });
        
        logger.warn('⚠️ RPC returned no events at offset 0 – falling back to basic feed.', {
          rawDataCount: data?.length ?? 0,
          mappedRowsCount: eventItems.length,
          filteredCount: filteredRows.length,
          sampleEvents,
          activeFilters: {
            includePast,
            hasCityFilter: !normalizedFilters.cityCoordinates && !!(normalizedFilters.cleanedCities?.length || normalizedFilters.originalCities?.length),
            hasCityCoordinates: !!normalizedFilters.cityCoordinates,
            hasGenreFilter: !!(normalizedFilters.genres?.length),
            hasDateRange: !!(normalizedFilters.dateStart || normalizedFilters.dateEnd),
            dateRange: normalizedFilters.dateStart || normalizedFilters.dateEnd ? {
              start: normalizedFilters.dateStart?.toISOString(),
              end: normalizedFilters.dateEnd?.toISOString(),
            } : null,
            hasDaysOfWeek: !!(normalizedFilters.daysOfWeek?.length),
          },
        });
        
        return this.getFallbackFeed(userId, limit, offset, includePast, normalizedFilters);
      }

      const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const duration = finishedAt - startedAt;

      // Apply content filtering for minors
      const userAge = await this.getUserAge(userId);
      const filteredEvents = filterContentForMinors(events, userAge);

      // Cache the result (only for first page)
      if (shouldCache && cacheKey) {
        cacheService.set(cacheKey, filteredEvents, CacheTTL.REVIEWS); // Use 3 min TTL (same as reviews)
      }

      logger.log('✅ Personalized feed (RPC):', {
        userId,
        count: filteredEvents.length,
        originalCount: events.length,
        limit,
        offset,
        loadTimeMs: Math.round(duration),
        cached: shouldCache && !!cacheKey,
      });

      return filteredEvents;
    } catch (rpcException) {
      logger.error('❌ get_personalized_feed_v2 exception:', rpcException);
      return this.getFallbackFeed(userId, limit, offset, includePast, normalizedFilters);
    }
  }
  
  /**
   * Fallback: minimal non-personalized feed if the RPC fails.
   */
  private static async getFallbackFeed(
    userId: string,
    limit: number,
    offset: number,
    includePast: boolean,
    filters: NormalizedFilters
  ): Promise<PersonalizedEvent[]> {
    logger.warn('⚠️ Falling back to basic feed query (RPC unavailable).');
      
    try {
      let query = supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: true })
        .range(offset, offset + limit - 1);
      
      if (!includePast) {
        query = query.gte('event_date', new Date().toISOString());
      }
      
      if (filters.genres?.length) {
          query = query.overlaps('genres', filters.genres);
        }
      
      // Add city filtering to fallback feed
      if (filters.cleanedCities && filters.cleanedCities.length > 0) {
        // Filter by city names - try multiple variations for Washington DC, etc.
        const cityFilters: string[] = [];
        filters.cleanedCities.forEach((city) => {
          cityFilters.push(`venue_city.ilike.%${city}%`);
          // Handle Washington DC variations
          if (city.includes('washington') || city.includes('district')) {
            cityFilters.push(`venue_city.ilike.%Washington%`);
            cityFilters.push(`venue_city.ilike.%DC%`);
            cityFilters.push(`venue_city.ilike.%D.C%`);
          }
        });
        if (cityFilters.length > 0) {
          query = query.or(cityFilters.join(','));
        }
      } else if (filters.originalCities && filters.originalCities.length > 0) {
        // Fallback to original city names if cleaned cities aren't available
        const cityFilters: string[] = [];
        filters.originalCities.forEach((city) => {
          const cleanCity = city.split(',')[0]?.trim();
          if (cleanCity) {
            cityFilters.push(`venue_city.ilike.%${cleanCity}%`);
          }
        });
        if (cityFilters.length > 0) {
          query = query.or(cityFilters.join(','));
        }
      }
        
      if (filters.dateStartIso) {
        query = query.gte('event_date', filters.dateStartIso);
      }

      if (filters.dateEndIso) {
        query = query.lte('event_date', filters.dateEndIso);
      }

      const { data, error } = await query;
      
      if (error) {
        logger.error('❌ Fallback feed query error:', error);
        return [];
      }
      
      let rows = (data ?? []).map<PersonalizedFeedRow>((event: any) => ({
        event_id: event.id,
        title: event.title,
        artist_name: event.artist_name,
        artist_id: event.artist_id,
        artist_uuid: event.artist_uuid ?? null,
        venue_name: event.venue_name,
        venue_id: event.venue_id,
        venue_city: event.venue_city,
        venue_state: event.venue_state,
        venue_address: event.venue_address,
        venue_zip: event.venue_zip,
        event_date: event.event_date,
        doors_time: event.doors_time,
        description: event.description,
        genres: event.genres,
        latitude: event.latitude,
        longitude: event.longitude,
        ticket_urls: event.ticket_urls,
        ticket_available: event.ticket_available,
        price_range: event.price_range,
        ticket_price_min: event.ticket_price_min ?? event.price_min,
        ticket_price_max: event.ticket_price_max ?? event.price_max,
              relevance_score: 0,
        friend_interest_count: 0,
        total_interest_count: 0,
        is_promoted: event.is_promoted ?? false,
        promotion_tier: event.promotion_tier ?? null,
        distance_miles: null,
        poster_image_url: event.poster_image_url ?? null,
        images: event.images ?? null,
        created_at: event.created_at,
        updated_at: event.updated_at,
      }));

      if (filters.cityCoordinates?.lat !== undefined && filters.cityCoordinates?.lng !== undefined) {
        const { lat, lng } = filters.cityCoordinates;
        const radiusMiles = filters.radiusMiles ?? DEFAULT_RADIUS_MILES;

        rows = rows
          .map((row) => {
            if (row.latitude == null || row.longitude == null) {
              return row;
            }

            const distance = this.calculateDistanceMiles(
              typeof row.latitude === 'string' ? Number(row.latitude) : row.latitude,
              typeof row.longitude === 'string' ? Number(row.longitude) : row.longitude,
              lat,
              lng
            );

            return {
              ...row,
              distance_miles: Number.isFinite(distance) ? distance : row.distance_miles ?? null,
            };
          })
          .filter((row) => {
            if (row.distance_miles == null) return true;
            const distanceValue =
              typeof row.distance_miles === 'string' ? Number(row.distance_miles) : row.distance_miles;
            return Number.isFinite(distanceValue) ? distanceValue <= radiusMiles : true;
          });
      }

      let filteredRows = this.applyClientSideFilters(rows, filters, includePast);

      if (filters.followingOnly) {
        const { followedUuidSet, followedJambaseSet, followedNameSet } = await this.getFollowedArtistIdentifiers(userId);

        if (followedUuidSet.size === 0 && followedJambaseSet.size === 0 && followedNameSet.size === 0) {
          return [];
      }
      
        filteredRows = filteredRows.filter((row) => {
          const eventArtistUuid = row.artist_uuid ? String(row.artist_uuid).toLowerCase() : null;
          const eventArtistId = row.artist_id ? String(row.artist_id).toLowerCase() : null;
          const eventArtistName = row.artist_name ? row.artist_name.toLowerCase().trim() : null;

          if (eventArtistUuid && followedUuidSet.has(eventArtistUuid)) return true;
          if (eventArtistId && followedJambaseSet.has(eventArtistId)) return true;
          if (eventArtistName && followedNameSet.has(eventArtistName)) return true;

          return false;
        });
      }

      return filteredRows.map((row) => this.mapRowToEvent(row));
    } catch (fallbackException) {
      logger.error('❌ Fallback feed exception:', fallbackException);
        return [];
      }
  }
  
  private static async getFollowedArtistIdentifiers(userId: string): Promise<{
    followedUuidSet: Set<string>;
    followedJambaseSet: Set<string>;
    followedNameSet: Set<string>;
  }> {
    const followedUuidSet = new Set<string>();
    const followedJambaseSet = new Set<string>();
    const followedNameSet = new Set<string>();

    try {
      const { data: followRows, error: followError } = await supabase
        .from('artist_follows')
        .select('artist_id')
        .eq('user_id', userId);

      if (followError) {
        logger.warn('⚠️ Unable to load artist_follows for fallback filter:', followError);
        return { followedUuidSet, followedJambaseSet, followedNameSet };
      }

      const artistIds = (followRows ?? [])
        .map((row: any) => (row.artist_id ? String(row.artist_id) : null))
        .filter((id): id is string => !!id);

      artistIds.forEach((id) => followedUuidSet.add(id.toLowerCase()));

      if (artistIds.length > 0) {
        const { data: artistRows, error: artistError } = await supabase
          .from('artists_with_external_ids')
          .select('id, jambase_artist_id, name')
          .in('id', artistIds);

        if (artistError) {
          logger.warn('⚠️ Unable to load artists for fallback filter:', artistError);
        } else {
          for (const artist of artistRows ?? []) {
            if (artist.jambase_artist_id) {
              followedJambaseSet.add(String(artist.jambase_artist_id).toLowerCase());
            }
            if (artist.name) {
              followedNameSet.add(String(artist.name).toLowerCase().trim());
            }
          }
        }
      }
    } catch (error) {
      logger.warn('⚠️ Unexpected error while loading followed artist identifiers:', error);
    }

    return { followedUuidSet, followedJambaseSet, followedNameSet };
  }

  /**
   * Additional services used elsewhere in the app.
   */
  static async getUserMusicProfile(userId: string): Promise<UserMusicProfile | null> {
    try {
      const { data, error } = await supabase.rpc('get_user_music_profile_summary', {
        p_user_id: userId,
      });
      
      if (error) throw error;
      if (!data || typeof data !== 'object') return null;
      
      return data as unknown as UserMusicProfile;
    } catch (error) {
      logger.error('❌ Error fetching music profile:', error);
      return null;
    }
  }
  
  static async getUserTopGenres(
    userId: string, 
    limit: number = 10
  ): Promise<Array<{ genre: string; score: number; interaction_count: number }>> {
    try {
      const { data, error } = await supabase.rpc('get_user_top_genres', {
        p_user_id: userId,
        p_limit: limit,
      });
      
      if (error) throw error;
      if (!Array.isArray(data)) return [];
      
      return data;
    } catch (error) {
      logger.error('❌ Error fetching top genres:', error);
      return [];
    }
  }
  
  static async getUserTopArtists(
    userId: string,
    limit: number = 20
  ): Promise<Array<{ artist_name: string; artist_id: string; score: number; interaction_count: number; genres: string[] }>> {
    try {
      const { data, error } = await supabase.rpc('get_user_top_artists', {
        p_user_id: userId,
        p_limit: limit,
      });
      
      if (error) throw error;
      if (!Array.isArray(data)) return [];
      
      return data;
    } catch (error) {
      logger.error('❌ Error fetching top artists:', error);
      return [];
    }
  }
  
  static async userHasMusicData(userId: string): Promise<boolean> {
    // If we already know user_preferences isn't available, skip querying.
    if (!this.userPreferencesAvailable) {
      return false;
    }

    try {
      const { data, error } = await supabase
        .from('user_preferences')
        .select('genre_preference_scores, artist_preference_scores, top_genres')
        .eq('user_id', userId)
        .maybeSingle();
      
      if (error) {
        const code = (error as any).code;
        const status = (error as any).status;
        if (
          status === 400 || // Bad request due to missing column/table
          code === 'PGRST205' || // table not in schema cache
          code === '42P01' || // relation does not exist
          code === 'PGRST204' // view or table not found
        ) {
          logger.warn(
            '⚠️ user_preferences table or preference score columns not available; disabling music‑based personalization.',
            { code, status, message: (error as any).message }
          );
          this.userPreferencesAvailable = false;
          return false;
        }

        throw error;
      }

      const genreScores = (data as any)?.genre_preference_scores || {};
      const artistScores = (data as any)?.artist_preference_scores || {};
      const topGenres = (data as any)?.top_genres || [];

      const hasGenreScores =
        genreScores && typeof genreScores === 'object' && Object.keys(genreScores).length > 0;
      const hasArtistScores =
        artistScores && typeof artistScores === 'object' && Object.keys(artistScores).length > 0;
      const hasTopGenres = Array.isArray(topGenres) && topGenres.length > 0;

      return hasGenreScores || hasArtistScores || hasTopGenres;
    } catch (error) {
      logger.error('❌ Error checking music data:', error);
      return false;
    }
  }
  
  static async getEventRelevanceScore(userId: string, eventId: string): Promise<number> {
    try {
      const { data, error } = await supabase.rpc('calculate_event_relevance_score', {
        p_user_id: userId,
        p_event_id: eventId,
      });
      
      if (error) throw error;
      return data || 0;
    } catch (error) {
      logger.error('❌ Error calculating relevance:', error);
      return 0;
    }
  }
  
  /**
   * Map the RPC row (or fallback row) to a PersonalizedEvent.
   */
  private static mapRowToEvent(row: PersonalizedFeedRow): PersonalizedEvent {
    const nowIso = new Date().toISOString();

    const latitude = row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null;
    const longitude = row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null;
    const distanceMiles =
      row.distance_miles !== null && row.distance_miles !== undefined ? Number(row.distance_miles) : null;

    const ticketUrls = Array.isArray(row.ticket_urls) ? row.ticket_urls : [];

    return {
      id: row.event_id,
      jambase_event_id: row.event_id,
      title: row.title ?? 'Untitled Event',
      artist_name: row.artist_name ?? 'Unknown Artist',
      artist_id: row.artist_id ?? null,
      venue_name: row.venue_name ?? 'Unknown Venue',
      venue_id: row.venue_id ?? null,
      venue_city: row.venue_city ?? null,
      venue_state: row.venue_state ?? null,
      venue_address: row.venue_address ?? null,
      venue_zip: row.venue_zip ?? null,
      event_date: row.event_date,
      doors_time: row.doors_time ?? null,
      description: row.description ?? null,
      genres: row.genres ?? [],
      latitude,
      longitude,
      ticket_urls: ticketUrls,
      ticket_available: row.ticket_available ?? ticketUrls.length > 0,
      price_range: row.price_range ?? null,
      ticket_price_min: row.ticket_price_min !== undefined && row.ticket_price_min !== null
        ? Number(row.ticket_price_min)
        : null,
      ticket_price_max: row.ticket_price_max !== undefined && row.ticket_price_max !== null
        ? Number(row.ticket_price_max)
        : null,
      ticket_url: ticketUrls.length > 0 ? ticketUrls[0] : null,
      setlist: null,
      setlist_enriched: false,
      setlist_song_count: null,
      setlist_fm_id: null,
      setlist_fm_url: null,
      setlist_source: null,
      setlist_last_updated: null,
      tour_name: null,
      created_at: row.created_at ?? nowIso,
      updated_at: row.updated_at ?? nowIso,
      relevance_score: row.relevance_score ?? 0,
      user_is_interested: undefined,
      interested_count: row.total_interest_count ?? 0,
      friends_interested_count: row.friend_interest_count ?? 0,
      artist_frequency_rank: undefined,
      diversity_penalty: undefined,
      is_promoted: row.is_promoted ?? false,
      promotion_tier:
        row.promotion_tier === 'basic' || row.promotion_tier === 'premium' || row.promotion_tier === 'featured'
          ? (row.promotion_tier as 'basic' | 'premium' | 'featured')
          : null,
      active_promotion_id: null,
      distance_miles: distanceMiles,
      poster_image_url: row.poster_image_url ?? null,
      event_media_url: row.event_media_url ?? (row as any).event_media_url ?? null,
      images: row.images ?? null,
    } as PersonalizedEvent;
  }

  /**
   * Normalize front-end filters to the parameters expected by the RPC.
   */
  private static async normalizeFilters(filters?: PersonalizedFeedFilters): Promise<NormalizedFilters> {
    const cleanedCities =
      filters?.selectedCities
        ?.map((city) => city.split(',')[0]?.trim())
        .filter(Boolean)
        .map((city) => normalizeCityName(city || '')) ?? undefined;

    // Use direct lat/lng if provided (fastest path - uses index directly)
    let cityCoordinates: { lat: number; lng: number } | null = null;
    if (filters?.latitude != null && filters?.longitude != null) {
      cityCoordinates = { lat: filters.latitude, lng: filters.longitude };
      logger.log(`📍 Using direct coordinates:`, cityCoordinates);
    }

    // Only look up city name if needed for string-based filtering
    let baseCity = filters?.city ?? cleanedCities?.[0] ?? null;
    const normalizedCity = baseCity ? normalizeCityName(baseCity) : null;
    const firstCityRaw = filters?.selectedCities?.[0] ?? filters?.city;
    const stateFromCity = typeof firstCityRaw === 'string' && firstCityRaw.includes(',') ? firstCityRaw.split(',')[1]?.trim() ?? null : null;

    // If we have city name but no coordinates, try to look them up (slower path)
    if (!cityCoordinates && baseCity) {
      try {
        const { RadiusSearchService } = await import('@/services/radiusSearchService');
        cityCoordinates = await RadiusSearchService.getCityCoordinates(baseCity);
        if (cityCoordinates) {
          logger.log(`📍 Looked up coordinates for "${baseCity}":`, cityCoordinates);
        }
      } catch (error) {
        logger.error('Error looking up city coordinates:', error);
      }
    }

    const genres = filters?.genres && filters.genres.length > 0 ? filters.genres : undefined;
    const daysOfWeek = filters?.daysOfWeek && filters.daysOfWeek.length > 0 ? filters.daysOfWeek : undefined;
    const followingOnly = filters?.filterByFollowing === 'following';
    const dateStartDate = filters?.dateRange?.from;
    const dateEndDate = filters?.dateRange?.to;
    const radiusMiles = filters?.radiusMiles ?? DEFAULT_RADIUS_MILES;
    const includePast = filters?.includePast ?? false;
    const maxDaysAhead = filters?.maxDaysAhead ?? (dateEndDate ? Math.ceil((dateEndDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : FEED_HORIZON_DAYS);
    const state = filters?.state ?? stateFromCity ?? null;

    return {
      genres,
      cleanedCities,
      originalCities: filters?.selectedCities ?? [],
      city: normalizedCity,
      cityCoordinates,
      radiusMiles,
      dateStartIso: dateStartDate ? dateStartDate.toISOString() : undefined,
      dateEndIso: dateEndDate ? dateEndDate.toISOString() : undefined,
      dateStart: dateStartDate,
      dateEnd: dateEndDate,
      daysOfWeek,
      followingOnly,
      includePast,
      maxDaysAhead,
      state,
      debugSummary: {
        city: normalizedCity,
        lat: cityCoordinates?.lat,
        lng: cityCoordinates?.lng,
        radius: radiusMiles,
        genres: genres?.length ?? 0,
        citiesSelected: cleanedCities?.length ?? 0,
        daysOfWeek: daysOfWeek?.length ?? 0,
        followingOnly,
      },
    };
  }

  /**
   * Apply any client-side filters that the RPC does not handle (e.g., multiple cities, days-of-week).
   */
  private static applyClientSideFilters(
    rows: PersonalizedFeedRow[],
    filters: NormalizedFilters,
    includePast: boolean
  ): PersonalizedFeedRow[] {
    let result = rows;
    const initialCount = rows.length;

  // Always drop past rows for upcoming feeds (RPC/cache/friend injections can still leak them).
    if (!includePast) {
      const beforeDateFilter = result.length;
      result = result.filter((row) => isEventUpcomingForFeed(row.event_date));
      if (result.length < beforeDateFilter) {
        logger.debug(`📅 Date filter removed ${beforeDateFilter - result.length} past events`);
      }
    }

    // Skip city name filtering if coordinates were used (RPC already filtered by location)
    // Only apply city name filter if no coordinates were provided
    if (!filters.cityCoordinates) {
      const citySource = (filters.cleanedCities && filters.cleanedCities.length > 0)
        ? filters.cleanedCities
        : (filters.originalCities && filters.originalCities.length > 0 ? filters.originalCities : undefined);

      if (citySource && citySource.length > 0) {
        const normalizeCity = (city: string) =>
          normalizeCityName(city || '').replace(/\s+/g, ' ').trim();
        const allowed = new Set(citySource.map(normalizeCity));
        const beforeCityFilter = result.length;
        result = result.filter((row) => {
          const city = row.venue_city ? normalizeCity(row.venue_city) : '';
          const isAllowed = allowed.has(city);
          if (!isAllowed && beforeCityFilter > 0) {
            logger.debug(`🏙️ City filter removing event: "${row.title}" (city: "${row.venue_city}" -> normalized: "${city}", allowed: ${Array.from(allowed).join(', ')})`);
          }
          return isAllowed;
        });
        if (result.length < beforeCityFilter) {
          logger.debug(`🏙️ City filter removed ${beforeCityFilter - result.length} events (allowed cities: ${Array.from(allowed).join(', ')})`);
        }
      }
    }

    // Genre filtering: Only apply if genres are explicitly specified
    if (filters.genres && filters.genres.length > 0) {
      const genreSet = new Set(filters.genres.map((genre) => genre.toLowerCase()));
      const beforeGenreFilter = result.length;
      result = result.filter((row) => {
        if (!row.genres || row.genres.length === 0) return false;
        return row.genres.some((genre) => genreSet.has(genre.toLowerCase()));
      });
      if (result.length < beforeGenreFilter) {
        logger.debug(`🎵 Genre filter removed ${beforeGenreFilter - result.length} events`);
      }
    }

    // Date range filtering: Only apply if explicit date range is provided
    // NOTE: If RPC was called with coordinates, it already filtered by date range
    // Only apply client-side date filtering if coordinates were NOT used
    if ((filters.dateStart || filters.dateEnd) && !filters.cityCoordinates) {
      const beforeDateRangeFilter = result.length;
      
      // Normalize filter dates to start/end of day in UTC (not local timezone)
      // This ensures events on the same calendar day are included regardless of time
      const startDate = filters.dateStart ? new Date(filters.dateStart) : null;
      if (startDate) {
        // Set to start of day in UTC (00:00:00 UTC)
        startDate.setUTCHours(0, 0, 0, 0);
      }
      
      const endDate = filters.dateEnd ? new Date(filters.dateEnd) : null;
      if (endDate) {
        // Set to end of day in UTC (23:59:59.999 UTC)
        endDate.setUTCHours(23, 59, 59, 999);
      }
      result = result.filter((row) => {
        if (!row.event_date) return true; // Keep events without dates
        
        // Parse event date (always a string per type definition)
        const eventTime = Date.parse(row.event_date);
        
        if (Number.isNaN(eventTime)) return true;
        
        const eventDate = new Date(eventTime);
        
        // Check start date - event must be on or after start date
        if (startDate && eventDate.getTime() < startDate.getTime()) {
          return false;
        }
        
        // Check end date - event must be on or before end date (inclusive)
        if (endDate && eventDate.getTime() > endDate.getTime()) {
          return false;
        }
        
        return true;
      });
      if (result.length < beforeDateRangeFilter) {
        logger.debug(`📆 Date range filter removed ${beforeDateRangeFilter - result.length} events`);
      }
    }

    // Days of week filtering
    if (filters.daysOfWeek?.length) {
      const days = new Set(filters.daysOfWeek);
      const beforeDaysFilter = result.length;
      result = result.filter((row) => {
        if (!row.event_date) return true; // Keep events without dates
        const date = new Date(row.event_date);
        return Number.isNaN(date.getTime()) ? true : days.has(date.getDay());
      });
      if (result.length < beforeDaysFilter) {
        logger.debug(`📅 Days of week filter removed ${beforeDaysFilter - result.length} events`);
      }
    }

    if (result.length < initialCount) {
      logger.debug(`🔍 Client-side filters: ${initialCount} → ${result.length} events (removed ${initialCount - result.length})`);
    }

    return result;
  }

  private static calculateDistanceMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 3959; // Earth's radius in miles
    const toRadians = (degrees: number) => degrees * (Math.PI / 180);
    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private static mapRpcRowToFeedRow(row: any): PersonalizedFeedRow {
    const ticketUrls = Array.isArray(row.ticket_urls)
      ? row.ticket_urls
      : row.ticket_url
      ? [row.ticket_url]
      : [];

    return {
      event_id: String(row.event_id ?? row.id ?? ''),
      title: row.title ?? null,
      artist_name: row.artist_name ?? null,
      artist_id: row.artist_id ?? null,
      artist_uuid: row.artist_uuid ?? null,
      venue_name: row.venue_name ?? null,
      venue_id: row.venue_id ?? null,
      venue_uuid: row.venue_uuid ?? null,
      venue_city: row.venue_city ?? null,
      venue_state: row.venue_state ?? null,
      venue_address: row.venue_address ?? null,
      venue_zip: row.venue_zip ?? null,
      event_date: row.event_date,
      doors_time: row.doors_time ?? null,
      description: row.description ?? null,
      genres: Array.isArray(row.genres) ? row.genres : [],
      latitude: row.latitude ?? null,
      longitude: row.longitude ?? null,
      ticket_urls: ticketUrls,
      ticket_available:
        row.ticket_available ??
        (ticketUrls.length > 0 ? true : row.ticket_available ?? null),
      price_range: row.price_range ?? null,
      ticket_price_min: row.ticket_price_min ?? null,
      ticket_price_max: row.ticket_price_max ?? null,
      relevance_score: row.relevance_score ?? null,
      friend_interest_count: row.friend_interest_count ?? row.friends_interested_count ?? null,
      total_interest_count: row.total_interest_count ?? row.interested_count ?? null,
      is_promoted: row.is_promoted ?? null,
      promotion_tier: row.promotion_tier ?? null,
      distance_miles: row.distance_miles ?? null,
      poster_image_url: row.poster_image_url ?? null,
      created_at: row.created_at ?? null,
      updated_at: row.updated_at ?? null,
    };
  }

  /**
   * Get user's age from their birthday
   * Returns null if birthday is not set or user is not found
   */
  private static async getUserAge(userId: string): Promise<number | null> {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('birthday')
        .eq('user_id', userId)
        .single();

      if (error || !data?.birthday) {
        return null;
      }

      const birthDate = new Date(data.birthday);
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const monthDiff = today.getMonth() - birthDate.getMonth();
      
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
        age--;
      }

      return age;
    } catch (error) {
      logger.error('Error getting user age:', error);
      return null;
    }
  }
}

