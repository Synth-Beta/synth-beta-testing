import { getSimilarUsersToFriend, rankFriendSuggestionsForRail, getEventsFromRankedArtists, JUST_ANNOUNCED_LABEL, FEED_HORIZON_DAYS } from '@synth/shared';
import { supabase } from '../integrations/supabase/client';
import { BucketListService } from './bucketListService';
import { ReviewEngagementService } from './reviewEngagementService';
import { isEventUpcomingForFeed, todayLocalYmd } from '../utils/localYmd';
import { pickFeedImageUrlFromPayload, resolveFeedImageUri, hasUsableFeedImageUrl } from '../utils/eventImages';
import { getCompliantEventLinkFromPayload } from '../utils/eventTicketUrl';

/** Single event row from personalized feed RPC (unified recommended / social / trending ordering). */
export interface UnifiedPersonalizedEvent {
    id: string;
    title: string;
    artist_name: string;
    venue_name: string;
    venue_city?: string;
    venue_state?: string;
    event_date: string;
    image_url?: string;
    /** Short label for corner badge (e.g. RECOMMENDED) derived from RPC context */
    feedLabel?: string;
    artist_id?: string;
    venue_id?: string;
    interested_count?: number;
    user_is_interested?: boolean;
    ticket_url?: string;
    /** Friends interested in this event (populated for FRIENDS-labeled events) */
    friends_interested?: Array<{ id: string; name: string; avatar_url?: string | null }>;
    /** Just-announced show by an artist the viewer follows / has bucket-listed. */
    is_fan?: boolean;
    /** Pinned by get_personalized_feed_v5: new show from an artist the user follows / bucket-listed. */
    just_announced?: boolean;
}

export type ReviewThumbnailCrop = {
    xPct: number;
    yPct: number;
    zoom: number;
};

export interface NetworkReview {
    id: string;
    friends_only?: boolean;
    event_id?: string;
    artist_id?: string;
    venue_id?: string;
    author: {
        id: string;
        name: string;
        avatar_url?: string;
    };
    created_at: string;
    rating?: number;
    content?: string;
    artist_performance_feedback?: string;
    venue_feedback?: string;
    photos?: string[];
    /** Cover photo index when `photos` has multiple entries */
    thumbnail_index?: number;
    thumbnail_crop?: ReviewThumbnailCrop | null;
    artist_image_url?: string;
    event_info?: {
        artist_name?: string;
        venue_name?: string;
        event_date?: string;
    };
    // Category ratings (0.5–5.0 each)
    artist_performance_rating?: number;
    production_rating?: number;
    venue_rating?: number;
    location_rating?: number;
    value_rating?: number;
    likes_count?: number;
    comments_count?: number;
    shares_count?: number;
    is_liked_by_user?: boolean;
    connection_degree: 1 | 2;
}

export interface NetworkEvent {
    id: string;
    title: string;
    artist_name: string;
    artist_id?: string;
    venue_name: string;
    venue_city?: string;
    venue_state?: string;
    event_date: string;
    image_url?: string;
    friend_id: string;
    friend_name: string;
    friend_avatar?: string;
    action_type: 'going' | 'interested' | 'reviewed';
    interested_count?: number;
    /** All friends interested/going — for the friends feed avatar row */
    friends_all?: { id: string; name: string; avatar_url?: string | null }[];
}

export interface TrendingEvent {
    id: string;
    title: string;
    artist_name: string;
    venue_name: string;
    event_date: string;
    image_url?: string;
    trending_score: number;
    interest_count: number;
}

/** One event surfaced because it matches a ranked bucket-list artist. */

/** Same shape as web + {@link @synth/shared#SharedFriendSuggestion}. */
export interface FriendSuggestion {
    user_id: string;
    name: string;
    avatar_url: string | null;
    verified?: boolean;
    connection_depth: number;
    mutual_friends_count: number;
    shared_genres_count?: number;
}

export class HomeFeedService {
    private static getFeedLabelFromContext(context: any): UnifiedPersonalizedEvent['feedLabel'] {
        const labelFrom = (v: unknown): string | undefined =>
            typeof v === 'string' && v.trim().length ? v.trim().toLowerCase() : undefined;

        const source = labelFrom(context?.source) || labelFrom(context?.category) || labelFrom(context?.kind);
        const because = labelFrom(context?.because);
        const combined = [source, because].filter(Boolean).join(' ');

        if (combined.includes('trend')) return 'TRENDING';
        if (combined.includes('follow')) return 'FOLLOWING';
        if (combined.includes('friend') || combined.includes('network')) return 'FRIENDS';
        if (combined.includes('recommend') || combined.includes('suggest') || combined.includes('for you'))
            return 'RECOMMENDED';

        return undefined;
    }

    /** Map one v5 RPC row like web `PersonalizationEngineV5.rowToEvent` + feed image picker. */
    private static mapFeedV5RowToUnifiedEvent(row: any): UnifiedPersonalizedEvent {
        const p = row.payload || {};
        const ctx = row.context || {};
        const eventId = p.id ?? p.event_id ?? p.event_uuid ?? row.id;

        const rawImage = pickFeedImageUrlFromPayload(p);
        const image_url = resolveFeedImageUri(rawImage) ?? undefined;

        const titleRaw = p.title != null ? String(p.title).trim() : '';
        const artist_name = p.artist_name != null ? String(p.artist_name).trim() : '';
        const venueNameRaw = p.venue_name != null ? String(p.venue_name).trim() : '';
        const venueAddrRaw = p.venue_address != null ? String(p.venue_address).trim() : '';
        const venue_name = venueNameRaw || venueAddrRaw || '';

        const ticketUrl = getCompliantEventLinkFromPayload(p);

        const interestedRaw = ctx.total_interest_count;
        const interested_count =
            typeof interestedRaw === 'number' && Number.isFinite(interestedRaw) ? interestedRaw : 0;

        return {
            id: String(eventId ?? ''),
            title: titleRaw || 'Untitled Event',
            artist_name,
            venue_name,
            venue_city: p.venue_city != null && String(p.venue_city).trim() ? String(p.venue_city).trim() : undefined,
            venue_state: p.venue_state != null && String(p.venue_state).trim() ? String(p.venue_state).trim() : undefined,
            event_date: p.event_date != null ? String(p.event_date) : '',
            image_url,
            feedLabel: ctx.just_announced === true
                ? JUST_ANNOUNCED_LABEL
                : this.getFeedLabelFromContext({
                      source: row.section,
                      because: p?.context?.because ?? ctx?.because,
                      category: p?.context?.category ?? ctx?.category,
                      kind: p?.context?.kind ?? ctx?.kind,
                  }),
            ...(ctx.just_announced === true ? { just_announced: true, is_fan: true } : {}),
            artist_id: p.artist_id != null && String(p.artist_id) ? String(p.artist_id) : undefined,
            venue_id: p.venue_id != null && String(p.venue_id) ? String(p.venue_id) : undefined,
            interested_count,
            user_is_interested: Boolean(ctx.user_is_interested),
            ticket_url: ticketUrl ?? undefined,
        };
    }

    private static feedRpcShouldFallback(error: any): boolean {
        return (
            error &&
            (error.code === '42883' ||
                error.code === 'PGRST116' ||
                error.code === 'PGRST204' ||
                error.code === '57014' ||
                error.code === 'PGRST002' ||
                /get_or_refresh_feed_v5_cached|statement timeout|canceling statement|schema cache/i.test(
                    String(error.message || '')
                ))
        );
    }

    static async enrichUnifiedEventsWithArtistImages(
        events: UnifiedPersonalizedEvent[]
    ): Promise<UnifiedPersonalizedEvent[]> {
        const withoutUsable = events.filter((e) => !hasUsableFeedImageUrl(e.image_url));
        if (withoutUsable.length === 0) return events;

        const artistIds = [...new Set(withoutUsable.map((e) => e.artist_id).filter(Boolean))] as string[];
        const imageByArtist = new Map<string, string>();
        if (artistIds.length > 0) {
            const { data: artists, error: artistsError } = await supabase
                .from('artists')
                .select('id, image_url')
                .in('id', artistIds);
            if (artistsError) console.warn('[homeFeedService] artists query failed', artistsError);

            for (const a of artists || []) {
                const uri = resolveFeedImageUri(a.image_url);
                if (uri) imageByArtist.set(a.id, uri);
            }
        }

        return events.map((event) => {
            if (hasUsableFeedImageUrl(event.image_url)) return event;
            const artistImage = event.artist_id ? imageByArtist.get(event.artist_id) : undefined;
            return { ...event, image_url: artistImage };
        });
    }

    private static async enrichUnifiedEventsWithVenueLocations(
        events: UnifiedPersonalizedEvent[]
    ): Promise<UnifiedPersonalizedEvent[]> {
        const missing = events.filter((e) => e.venue_id && !String(e.venue_city || '').trim());
        if (missing.length === 0) return events;

        const venueIds = [...new Set(missing.map((e) => e.venue_id).filter(Boolean))] as string[];
        const { data: venues, error: venuesError } = await supabase
            .from('venues')
            .select('id, city, state')
            .in('id', venueIds);
        if (venuesError) console.warn('[homeFeedService] venues query failed', venuesError);

        const byId = new Map(
            (venues || []).map((v: { id: string; city?: string | null; state?: string | null }) => [v.id, v])
        );
        return events.map((event) => {
            if (String(event.venue_city || '').trim()) return event;
            const venue = event.venue_id ? byId.get(event.venue_id) : undefined;
            if (!venue) return event;
            return {
                ...event,
                venue_city: venue.city || event.venue_city,
                venue_state: event.venue_state || venue.state || undefined,
            };
        });
    }

    private static async fetchPersonalizedFeedV5Rows(rpcPayload: {
        p_user_id: string;
        p_section: null;
        p_limit: number;
        p_offset: number;
        p_city_lat: number | null;
        p_city_lng: number | null;
        p_radius_miles: number;
        p_include_past: boolean;
        p_city_filter: null;
        p_state_filter: null;
        p_max_days_ahead: number;
    }): Promise<{ rows: any[]; error: any }> {
        let data: any;
        let error: any;

        try {
            const cachedResult = await supabase.rpc('get_or_refresh_feed_v5_cached', {
                ...rpcPayload,
                p_ttl_seconds: 600,
            });
            data = cachedResult.data;
            error = cachedResult.error;
        } catch (rpcErr: any) {
            error = rpcErr;
        }

        if (this.feedRpcShouldFallback(error)) {
            const direct = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
            data = direct.data;
            error = direct.error;
        }

        if (error) {
            const isTimeout =
                error.code === '57014' ||
                /statement timeout|canceling statement/i.test(String(error.message || ''));
            if (isTimeout) {
                await new Promise((r) => setTimeout(r, 2000));
                const retry = await supabase.rpc('get_personalized_feed_v5', rpcPayload);
                data = retry.data;
                error = retry.error;
            }
        }

        if (error) {
            return { rows: [], error };
        }
        return { rows: (data ?? []) as any[], error: null };
    }

    /**
     * Unified home events feed (matches web: cached v5 when available, same row mapping as web).
     */
    static async getUnifiedPersonalizedEvents(
        userId: string,
        limit = 50,
        cityLat: number | null = null,
        cityLng: number | null = null,
        radiusMiles = 50
    ): Promise<UnifiedPersonalizedEvent[]> {
        const debug = {
            userId,
            limit,
            cityLat,
            cityLng,
            radiusMiles,
        };
        const near = cityLat != null && cityLng != null && Number.isFinite(cityLat) && Number.isFinite(cityLng)
            ? { lat: cityLat, lng: cityLng, radiusMiles }
            : null;
        try {
            const rpcPayload = {
                p_user_id: userId,
                p_section: null as null,
                p_limit: limit,
                p_offset: 0,
                p_city_lat: cityLat,
                p_city_lng: cityLng,
                p_radius_miles: radiusMiles,
                p_include_past: false,
                p_city_filter: null as null,
                p_state_filter: null as null,
                p_max_days_ahead: FEED_HORIZON_DAYS,
            };

            let { rows, error } = await this.fetchPersonalizedFeedV5Rows(rpcPayload);

            if (error) {
                console.warn('[homeFeed] personalized feed v5:', error.message ?? error);
                return await this.getFallbackUpcomingEvents(limit, near);
            }

            if (rows.length === 0 && near) {
                const retry = await this.fetchPersonalizedFeedV5Rows({
                    ...rpcPayload,
                    p_city_lat: null,
                    p_city_lng: null,
                });
                if (!retry.error && retry.rows.length > 0) {
                    rows = retry.rows;
                }
            }

            const mapped = await this.feedRowsToEvents(rows);

            if (mapped.length === 0) {
                const fallback = await this.getFallbackUpcomingEvents(limit, near);
                if (fallback.length === 0) {
                    console.warn('[homeFeed] v5 returned 0 rows and fallback also returned 0', debug);
                }
                return fallback;
            }

            return mapped;
        } catch (e) {
            console.error('[homeFeed] getUnifiedPersonalizedEvents', e);
            const fallback = await this.getFallbackUpcomingEvents(limit, near);
            if (fallback.length === 0) {
                console.warn('[homeFeed] exception and fallback returned 0', debug);
            }
            return fallback;
        }
    }

    /**
     * The next shows after the first `offset`. `done` means the ranked feed has no more.
     * Throws when loading fails, so the caller can offer another try.
     */
    static async getMorePersonalizedEvents(
        userId: string,
        offset: number,
        limit: number,
        cityLat: number | null,
        cityLng: number | null,
        radiusMiles: number
    ): Promise<{ events: UnifiedPersonalizedEvent[]; done: boolean }> {
        const { rows, error } = await this.fetchPersonalizedFeedV5Rows({
            p_user_id: userId,
            p_section: null,
            p_limit: limit,
            p_offset: offset,
            p_city_lat: cityLat,
            p_city_lng: cityLng,
            p_radius_miles: radiusMiles,
            p_include_past: false,
            p_city_filter: null,
            p_state_filter: null,
            p_max_days_ahead: FEED_HORIZON_DAYS,
        });
        if (error) throw error;
        return { events: await this.feedRowsToEvents(rows), done: rows.length < limit };
    }

    private static async feedRowsToEvents(rows: any[]): Promise<UnifiedPersonalizedEvent[]> {
        const mapped: UnifiedPersonalizedEvent[] = rows
            .map((row: any) => this.mapFeedV5RowToUnifiedEvent(row))
            .filter(e => e.id.length > 0 && isEventUpcomingForFeed(e.event_date));

        // Independent lookups (artists vs venues): run together, then merge by index
        // (both helpers return a same-order, same-length copy).
        const [withImages, withVenues] = await Promise.all([
            this.enrichUnifiedEventsWithArtistImages(mapped),
            this.enrichUnifiedEventsWithVenueLocations(mapped),
        ]);
        return withImages.map((e, i) => ({
            ...e,
            venue_city: withVenues[i].venue_city,
            venue_state: withVenues[i].venue_state,
        }));
    }

    private static async getFallbackUpcomingEvents(
        limit: number,
        near: { lat: number; lng: number; radiusMiles: number } | null
    ): Promise<UnifiedPersonalizedEvent[]> {
        // Match other mobile filters: local calendar day, not UTC from toISOString().
        const today = todayLocalYmd();
        // events table is normalized — no artist_name/venue_name columns
        let query = supabase
            .from('events')
            .select('id, title, artist_id, venue_id, venue_city, venue_state, event_date, images, ticket_urls')
            .gte('event_date', today);
        if (near) {
            const dLat = near.radiusMiles / 69;
            const dLng = dLat / Math.max(0.1, Math.cos((near.lat * Math.PI) / 180));
            query = query
                .gte('latitude', near.lat - dLat)
                .lte('latitude', near.lat + dLat)
                .gte('longitude', near.lng - dLng)
                .lte('longitude', near.lng + dLng);
        }
        const { data, error } = await query.order('event_date', { ascending: true }).limit(limit);

        // Nothing nearby (or that search failed): show shows anywhere rather than an empty feed.
        if (near && (error || !data?.length)) return await this.getFallbackUpcomingEvents(limit, null);

        if (error) {
            console.error('[homeFeed] fallback events', error);
            return await this.getFallbackFromEventsView(limit);
        }

        const rows = data || [];
        if (rows.length === 0) {
            return await this.getFallbackFromEventsView(limit);
        }

        // Batch-resolve artist and venue names
        const artistIds = [...new Set(rows.map((e: any) => e.artist_id).filter(Boolean))] as string[];
        const venueIds = [...new Set(rows.map((e: any) => e.venue_id).filter(Boolean))] as string[];

        const artistMap = new Map<string, string>();
        const venueMap = new Map<string, string>();

        if (artistIds.length > 0) {
            const { data: artists, error: artistsError2 } = await supabase.from('artists').select('id, name').in('id', artistIds);
            if (artistsError2) console.warn('[homeFeedService] artists query failed', artistsError2);
            (artists || []).forEach((a: any) => artistMap.set(a.id, a.name));
        }
        if (venueIds.length > 0) {
            const { data: venues, error: venuesError2 } = await supabase.from('venues').select('id, name').in('id', venueIds);
            if (venuesError2) console.warn('[homeFeedService] venues query failed', venuesError2);
            (venues || []).forEach((v: any) => venueMap.set(v.id, v.name));
        }

        return rows
            .filter((event: any) => isEventUpcomingForFeed(event.event_date))
            .map((event: any) => {
            const rawImg = pickFeedImageUrlFromPayload({
                images: event.images,
                poster_image_url: undefined,
                event_media_url: undefined,
                media_urls: undefined,
            });
            const image_url = resolveFeedImageUri(rawImg ?? event.images?.[0]?.url) ?? undefined;
            return {
                id: event.id,
                title: event.title?.trim() ? String(event.title) : 'Untitled Event',
                artist_name: (event.artist_id ? artistMap.get(event.artist_id) : null) || '',
                venue_name: (event.venue_id ? venueMap.get(event.venue_id) : null) || '',
                venue_city: event.venue_city || undefined,
                venue_state: event.venue_state || undefined,
                event_date: event.event_date || '',
                image_url,
                feedLabel: undefined,
                artist_id: event.artist_id != null ? String(event.artist_id) : undefined,
                venue_id: event.venue_id != null ? String(event.venue_id) : undefined,
                interested_count: 0,
                user_is_interested: false,
                ticket_url: getCompliantEventLinkFromPayload(event) ?? undefined,
            } satisfies UnifiedPersonalizedEvent;
        });
    }

    /** Secondary fallback when normalized `events` table returns no rows. */
    private static async getFallbackFromEventsView(limit: number): Promise<UnifiedPersonalizedEvent[]> {
        const today = todayLocalYmd();
        const { data, error } = await supabase
            .from('events_with_artist_venue')
            .select('id, title, artist_name_normalized, venue_name_normalized, venue_city, venue_state, event_date, images, ticket_urls, artist_id, venue_id')
            .gte('event_date', today)
            .order('event_date', { ascending: true })
            .limit(limit);

        if (error || !data?.length) {
            if (error) console.warn('[homeFeed] events_with_artist_venue fallback', error.message);
            return [];
        }

        return data
            .filter((event: any) => isEventUpcomingForFeed(event.event_date))
            .map((event: any) => {
                const rawImg = pickFeedImageUrlFromPayload(event);
                const image_url = resolveFeedImageUri(rawImg ?? event.images?.[0]?.url) ?? undefined;
                return {
                    id: event.id,
                    title: event.title || 'Event',
                    artist_name: event.artist_name_normalized || '',
                    venue_name: event.venue_name_normalized || '',
                    venue_city: event.venue_city || undefined,
                    venue_state: event.venue_state || undefined,
                    event_date: event.event_date || '',
                    image_url,
                    feedLabel: undefined,
                    artist_id: event.artist_id != null ? String(event.artist_id) : undefined,
                    venue_id: event.venue_id != null ? String(event.venue_id) : undefined,
                    interested_count: 0,
                    user_is_interested: false,
                    ticket_url: getCompliantEventLinkFromPayload(event) ?? undefined,
                } satisfies UnifiedPersonalizedEvent;
            });
    }

    /**
     * Recent public reviews from everyone except the viewer. Friends only change
     * connection_degree (1 = friend, 2 = anyone else) for the card label.
     */
    static async getNetworkReviews(userId: string, limit = 20): Promise<NetworkReview[]> {
        try {
            const { data: friends, error: friendsError } = await supabase
                .from('user_relationships')
                .select('user_id, related_user_id')
                .eq('relationship_type', 'friend')
                .eq('status', 'accepted')
                .or(`user_id.eq.${userId},related_user_id.eq.${userId}`);

            if (friendsError) throw friendsError;

            const friendIdSet = new Set((friends ?? []).map(f => (f.user_id === userId ? f.related_user_id : f.user_id)));

            const selectFields = `
          id,
          user_id,
          event_id,
          artist_id,
          venue_id,
          rating,
          review_text,
          artist_performance_feedback,
          venue_feedback,
          photos,
          likes_count,
          comments_count,
          shares_count,
          created_at,
          Event_date,
          artist_performance_rating,
          production_rating,
          venue_rating,
          location_rating,
          value_rating,
          events (
            id,
            title,
            event_date,
            artist_id,
            venue_id
          )
        `;

            const query = supabase
                .from('reviews')
                .select(selectFields)
                // Align with review detail + web: treat NULL is_draft / is_public as published / public
                .or('is_draft.eq.false,is_draft.is.null')
                .or('review_text.is.null,review_text.neq.ATTENDANCE_ONLY')
                .or('is_public.eq.true,is_public.is.null')
                .neq('user_id', userId);

            const { data: reviews, error: reviewsError } = await query
                .order('created_at', { ascending: false })
                .limit(limit);

            if (reviewsError) throw reviewsError;
            if (!reviews?.length) return [];

            const userIds = [...new Set(reviews.map((r: { user_id: string }) => r.user_id))];
            const artistIds = new Set<string>();
            const venueIds = new Set<string>();
            reviews.forEach((review: any) => {
                if (review.artist_id) artistIds.add(review.artist_id);
                if (review.venue_id) venueIds.add(review.venue_id);
                if (review.events?.artist_id) artistIds.add(review.events.artist_id);
                if (review.events?.venue_id) venueIds.add(review.events.venue_id);
            });

            // Authors, artists, venues and the viewer's likes only depend on the review
            // rows, so fetch them together instead of four round trips in a row.
            const [usersRes, artistsRes, venuesRes, likedIds] = await Promise.all([
                supabase.from('users').select('user_id, name, avatar_url').in('user_id', userIds),
                artistIds.size > 0
                    ? supabase.from('artists').select('id, name, image_url').in('id', Array.from(artistIds))
                    : Promise.resolve({ data: [] as { id: string; name: string; image_url: string | null }[], error: null }),
                venueIds.size > 0
                    ? supabase.from('venues').select('id, name').in('id', Array.from(venueIds))
                    : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
                ReviewEngagementService.getReviewIdsLikedByUser(
                    userId,
                    reviews.map((r: any) => String(r.id))
                ).catch((engErr: unknown) => {
                    console.error('[homeFeed] getReviewIdsLikedByUser', engErr);
                    return new Set<string>();
                }),
            ]);

            const { data: users, error: usersError } = usersRes;
            if (usersError) throw usersError;

            const usersMap = new Map<string, { name: string | null; avatar_url: string | null }>();
            users?.forEach(u => usersMap.set(u.user_id, { name: u.name, avatar_url: u.avatar_url }));

            const artistsMap = new Map<string, { name: string; image_url: string | null }>();
            const venuesMap = new Map<string, string>();
            if (artistsRes.error) console.warn('[homeFeedService] artists query failed', artistsRes.error);
            artistsRes.data?.forEach(a => artistsMap.set(a.id, { name: a.name, image_url: a.image_url }));
            if (venuesRes.error) console.warn('[homeFeedService] venues query failed', venuesRes.error);
            venuesRes.data?.forEach(v => venuesMap.set(v.id, v.name));

            const filtered = reviews.filter((review: any) => usersMap.has(review.user_id));

            return filtered.map((review: any) => {
                const user = usersMap.get(review.user_id)!;
                const artistId = review.artist_id || review.events?.artist_id;
                const venueId = review.venue_id || review.events?.venue_id;
                const artistData = artistId ? artistsMap.get(artistId) : undefined;
                const venueName = venueId ? venuesMap.get(venueId) : undefined;

                return {
                    id: String(review.id),
                    event_id: review.event_id || review.events?.id,
                    artist_id: artistId != null ? String(artistId) : undefined,
                    venue_id: venueId != null ? String(venueId) : undefined,
                    author: {
                        id: review.user_id,
                        name: user.name || 'User',
                        avatar_url: user.avatar_url || undefined,
                    },
                    created_at: review.created_at,
                    rating: review.rating ?? undefined,
                    content: review.review_text ?? undefined,
                    artist_performance_feedback: review.artist_performance_feedback ?? undefined,
                    venue_feedback: review.venue_feedback ?? undefined,
                    photos: review.photos ?? undefined,
                    artist_image_url: artistData?.image_url || undefined,
                    event_info: {
                        artist_name: artistData?.name || (review.events as any)?.artist_name || undefined,
                        venue_name: venueName || (review.events as any)?.venue_name || undefined,
                        // Most reviews have no event_id; the show date lives on the review itself.
                        event_date: review.events?.event_date ?? (review as any).Event_date ?? undefined,
                    },
                    artist_performance_rating: review.artist_performance_rating != null ? Number(review.artist_performance_rating) : undefined,
                    production_rating: review.production_rating != null ? Number(review.production_rating) : undefined,
                    venue_rating: review.venue_rating != null ? Number(review.venue_rating) : undefined,
                    location_rating: review.location_rating != null ? Number(review.location_rating) : undefined,
                    value_rating: review.value_rating != null ? Number(review.value_rating) : undefined,
                    likes_count: typeof review.likes_count === 'number' ? review.likes_count : 0,
                    comments_count: typeof review.comments_count === 'number' ? review.comments_count : 0,
                    shares_count: typeof review.shares_count === 'number' ? review.shares_count : 0,
                    is_liked_by_user: likedIds.has(String(review.id)),
                    connection_degree: friendIdSet.has(review.user_id) ? (1 as const) : (2 as const),
                };
            });
        } catch (error) {
            console.error('[homeFeed] getNetworkReviews', error);
            return [];
        }
    }

    /**
     * Get events where friends (1st degree) are interested or going.
     * Groups by event so each event appears once with all interested friends listed.
     */
    static async getNetworkEvents(userId: string, limit = 30): Promise<NetworkEvent[]> {
        try {
            // Bidirectional friends query (relationship can be stored either direction)
            const { data: rels, error: relsError } = await supabase
                .from('user_relationships')
                .select('user_id, related_user_id')
                .eq('status', 'accepted')
                .eq('relationship_type', 'friend')
                .or(`user_id.eq.${userId},related_user_id.eq.${userId}`);
            if (relsError) console.warn('[homeFeedService] rels query failed', relsError);

            if (!rels || rels.length === 0) return [];

            const friendIds = rels.map(r => r.user_id === userId ? r.related_user_id : r.user_id);

            // Get all interested/going rows for those friends, including event + user info
            const { data: rows, error } = await supabase
                .from('user_event_relationships')
                .select(`
                    event_id,
                    relationship_type,
                    created_at,
                    user_id,
                    users:user_id ( user_id, name, avatar_url ),
                    events:event_id (
                        id, title, artist_id, venue_id, venue_city, venue_state,
                        event_date, images, event_media_url, media_urls
                    )
                `)
                .in('user_id', friendIds)
                .in('relationship_type', ['interested', 'going', 'maybe'])
                .order('created_at', { ascending: false })
                .limit(limit * 8);

            if (error) throw error;
            if (!rows || rows.length === 0) return [];

            // Group by event_id
            const byEvent = new Map<string, { rows: any[]; ev: any }>();
            for (const row of rows as any[]) {
                if (!row.events) continue;
                const eid = row.event_id as string;
                if (!byEvent.has(eid)) byEvent.set(eid, { rows: [], ev: row.events });
                byEvent.get(eid)!.rows.push(row);
            }

            // events has no artist_name/venue_name columns; resolve them from the id columns.
            const artistIds = [...new Set([...byEvent.values()].map(({ ev }) => ev.artist_id).filter(Boolean))];
            const venueIds = [...new Set([...byEvent.values()].map(({ ev }) => ev.venue_id).filter(Boolean))];
            const [artistRes, venueRes] = await Promise.all([
                artistIds.length ? supabase.from('artists').select('id, name').in('id', artistIds) : { data: [] },
                venueIds.length ? supabase.from('venues').select('id, name').in('id', venueIds) : { data: [] },
            ]);
            const artistNames = new Map<string, string>((artistRes.data ?? []).map((a: any) => [String(a.id), a.name]));
            const venueNames = new Map<string, string>((venueRes.data ?? []).map((v: any) => [String(v.id), v.name]));

            // Build one NetworkEvent per event, sorted by most-recently-actioned
            const results: NetworkEvent[] = [];
            byEvent.forEach(({ rows: eventRows, ev }) => {
                const primary = eventRows[0];
                const user = primary.users as any;

                const image_url =
                    resolveFeedImageUri(
                        pickFeedImageUrlFromPayload({
                            images: ev.images,
                            event_media_url: ev.event_media_url,
                            media_urls: ev.media_urls,
                        })
                    ) ?? undefined;

                results.push({
                    id: ev.id,
                    title: ev.title || 'Event',
                    artist_name: artistNames.get(String(ev.artist_id)) || '',
                    artist_id: ev.artist_id != null ? String(ev.artist_id) : undefined,
                    venue_name: venueNames.get(String(ev.venue_id)) || '',
                    venue_city: ev.venue_city || undefined,
                    venue_state: ev.venue_state || undefined,
                    event_date: ev.event_date || '',
                    image_url,
                    friend_id: user?.user_id || primary.user_id,
                    friend_name: user?.name || 'Friend',
                    friend_avatar: user?.avatar_url || undefined,
                    action_type: primary.relationship_type === 'going' ? 'going' : 'interested',
                    interested_count: eventRows.length,
                    friends_all: eventRows.map((r: any) => ({
                        id: (r.users as any)?.user_id || r.user_id,
                        name: (r.users as any)?.name || 'Friend',
                        avatar_url: (r.users as any)?.avatar_url ?? null,
                    })),
                });
            });

            return results
                .filter(e => isEventUpcomingForFeed(e.event_date))
                .sort((a, b) => (b.interested_count ?? 0) - (a.interested_count ?? 0))
                .slice(0, limit);
        } catch (err) {
            console.error('Error fetching network events:', err);
            return [];
        }
    }

    /**
     * Get trending events based on overall platform engagement
     */
    static async getTrendingEvents(): Promise<TrendingEvent[]> {
        try {
            const { data, error } = await supabase
                .from('events')
                .select('*, user_event_relationships(count)')
                .order('event_date', { ascending: true })
                .gte('event_date', todayLocalYmd())
                .limit(10);

            if (error) throw error;

            return (data || []).map((event: any) => ({
                id: event.id,
                title: event.title,
                artist_name: event.artist_name,
                venue_name: event.venue_name,
                event_date: event.event_date,
                image_url: event.images?.[0]?.url || undefined,
                trending_score: (event.user_event_relationships?.[0]?.count || 0) * 10,
                interest_count: (event.user_event_relationships?.[0]?.count || 0),
            }));
        } catch (error) {
            console.error('Error fetching trending events:', error);
            return [];
        }
    }

    /**
     * Friend suggestions rail — same pool + ranking as web HomeFeed (via @synth/shared).
     */
    static async getFriendSuggestionsForRail(userId: string, maxCards = 20): Promise<FriendSuggestion[]> {
        try {
            const pool = await getSimilarUsersToFriend(supabase, userId, 20);
            return rankFriendSuggestionsForRail(pool, maxCards) as FriendSuggestion[];
        } catch (error) {
            console.error('Error loading friend suggestions for rail:', error);
            return [];
        }
    }

    /**
     * Shows JamBase first listed in the last 10 days near the browse location, the
     * viewer's own artists first (get_just_announced_events). Woven into the feed with
     * the shared weaveJustAnnouncedIntoFeed helper, same as web.
     */
    static async getJustAnnouncedEvents(
        lat: number,
        lng: number,
        radiusMiles = 50,
        limit = 20
    ): Promise<UnifiedPersonalizedEvent[]> {
        try {
            const { data, error } = await supabase.rpc('get_just_announced_events', {
                p_latitude: lat,
                p_longitude: lng,
                p_radius_miles: Math.round(radiusMiles),
                p_limit: limit,
            });
            if (error) throw error;
            return ((data as any[]) ?? []).map((p: any) => ({
                id: String(p.id),
                title: p.title ?? p.artist_name ?? '',
                artist_name: p.artist_name ?? '',
                venue_name: p.venue_name ?? '',
                venue_city: p.venue_city || undefined,
                venue_state: p.venue_state || undefined,
                event_date: String(p.event_date),
                image_url: resolveFeedImageUri(pickFeedImageUrlFromPayload(p)) ?? undefined,
                artist_id: p.artist_id ?? undefined,
                venue_id: p.venue_id ?? undefined,
                ticket_url: getCompliantEventLinkFromPayload(p) ?? undefined,
                interested_count: 0,
                user_is_interested: false,
                is_fan: Boolean(p.is_fan),
            }));
        } catch (error) {
            // Feed must still load if the RPC isn't deployed yet.
            console.warn('[homeFeed] getJustAnnouncedEvents', error);
            return [];
        }
    }

    /** Upcoming events for the user's ranked bucket-list artists — same logic as web. */
    static async getBucketListEvents(
        userId: string,
        limit = 10,
        near?: { lat: number; lng: number; radiusMiles?: number }
    ): Promise<UnifiedPersonalizedEvent[]> {
        try {
            // Already sorted by rank_order (nulls last), then added_at asc.
            const bucketList = await BucketListService.getBucketList(userId);
            const rankedArtists = bucketList
                .filter(item => item.entity_type === 'artist' && !!item.entity_id)
                .map(item => ({ id: item.entity_id, name: item.entity_name }));

            const events = await getEventsFromRankedArtists(supabase, rankedArtists, { limit, near });
            // Shaped as ordinary feed events and labelled RECOMMENDED, not as a distinct
            // rail item type. The bucket list informs what gets recommended; it is not its
            // own shelf. Web weaves these into the feed the same way, via the same shared
            // helper, so the two home pages stay in step.
            const shows: UnifiedPersonalizedEvent[] = events.map((e: any) => ({
                id: String(e.id),
                title: e.title ?? e.artist_name ?? '',
                artist_name: e.artist_name ?? '',
                venue_name: e.venue_name ?? '',
                venue_city: e.venue_city || undefined,
                venue_state: e.venue_state || undefined,
                event_date: e.event_date,
                image_url: resolveFeedImageUri(pickFeedImageUrlFromPayload(e)) ?? undefined,
                artist_id: e.artist_id != null ? String(e.artist_id) : undefined,
                venue_id: e.venue_id != null ? String(e.venue_id) : undefined,
                ticket_url: getCompliantEventLinkFromPayload(e) ?? undefined,
                feedLabel: 'RECOMMENDED',
                interested_count: 0,
                user_is_interested: false,
            }));
            return await this.enrichUnifiedEventsWithArtistImages(shows);
        } catch (error) {
            console.error('Error loading bucket list events for feed:', error);
            return [];
        }
    }
}
