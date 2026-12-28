import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Image,
  Share,
  Text,
  Dimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Share2, Star } from 'lucide-react-native';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { supabase } from '../../src/integrations/supabase/client';
import { EventRow as EventRowItem } from '../../src/components/Feed/EventRow';
import { NetworkReviewCard } from '../../src/components/Feed/NetworkReviewCard';
import { NetworkReview } from '../../src/services/homeFeedService';
import { ReviewEngagementService } from '../../src/services/reviewEngagementService';
import { EventService } from '../../src/services/eventService';
import { VenueFollowService } from '../../src/services/venueFollowService';
import { JamBaseAttributionInline } from '../../src/components/Feed/JamBaseAttributionInline';
import { venueScore } from '@synth/shared';
import { isUuid } from '../../src/utils/isUuid';
import { SynthMap } from '../../src/components/maps/SynthMap';
import { pickFeedImageUrlFromPayload, resolveFeedImageUri } from '../../src/utils/eventImages';
import { SafeImage } from '../../src/components/SafeImage';
import { getCompliantEventLinkFromPayload } from '../../src/utils/eventTicketUrl';
import { localYmdToStartOfDayIso, todayLocalYmd } from '../../src/utils/localYmd';
import { showToast } from '../../src/components/Toast';

const PINK = SynthTokens.colors.brandPink500;
const INITIAL_UPCOMING_LIMIT = 20;
const UPCOMING_PAGE_SIZE = 1000;

interface EventRow {
  id: string;
  title: string;
  artist_name: string;
  venue_name: string;
  venue_city?: string;
  venue_state?: string;
  event_date: string;
  image_url?: string;
  artist_id?: string;
  venue_id?: string;
  ticket_url?: string;
}

interface ReviewRow {
  id: string;
  user_id: string;
  rating?: number | null;
  review_text?: string | null;
  created_at: string;
  event_id?: string | null;
  photos?: string[] | null;
  likes_count?: number | null;
  comments_count?: number | null;
  artist_performance_rating?: number | null;
  production_rating?: number | null;
  venue_rating?: number | null;
  location_rating?: number | null;
  value_rating?: number | null;
  // PostgREST many-to-one joins return single objects, not arrays
  users?: { id: string; name: string; avatar_url?: string | null } | null;
  // Reviews are keyed by artist + venue + Event_date; event_id is never set.
  Event_date?: string | null;
  artists?: { name?: string | null } | null;
  venues?: { name?: string | null } | null;
}

function mapEventRow(e: any, venueName: string): EventRow {
  const rawImg = pickFeedImageUrlFromPayload(e) ?? e.images?.[0]?.url;
  return {
    id: e.id,
    title: e.title || 'Event',
    artist_name: e.artist_name || '',
    venue_name: e.venue_name || venueName,
    venue_city: e.venue_city ?? undefined,
    venue_state: e.venue_state ?? undefined,
    event_date: e.event_date,
    image_url: resolveFeedImageUri(rawImg) ?? undefined,
    artist_id: e.artist_id != null ? String(e.artist_id) : undefined,
    venue_id: e.venue_id != null ? String(e.venue_id) : undefined,
    ticket_url: getCompliantEventLinkFromPayload(e) ?? undefined,
  };
}

async function fetchUpcomingEventPages(venueIds: string[], offset: number): Promise<any[]> {
  const rows: any[] = [];
  let from = offset;
  const todayYmd = localYmdToStartOfDayIso(todayLocalYmd()); // local midnight, not UTC midnight
  while (true) {
    const { data, error } = await supabase
      .from('events')
      .select('*')
      .in('venue_id', venueIds)
      .gte('event_date', todayYmd)
      .order('event_date', { ascending: true })
      .range(from, from + UPCOMING_PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < UPCOMING_PAGE_SIZE) break;
    from += UPCOMING_PAGE_SIZE;
  }
  return rows;
}


export default function VenueDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [name, setName] = useState('');
  const [city, setCity] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [venueId, setVenueId] = useState<string | null>(null);
  const [latLng, setLatLng] = useState<{ latitude: number; longitude: number } | null>(null);
  const [upcomingEvents, setUpcomingEvents] = useState<EventRow[]>([]);
  const [pastEvents, setPastEvents] = useState<EventRow[]>([]);
  const [reviews, setReviews] = useState<NetworkReview[]>([]);
  const [mediaPhotos, setMediaPhotos] = useState<string[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [followerCount, setFollowerCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [showAllPast, setShowAllPast] = useState(false);
  const [hasMoreUpcoming, setHasMoreUpcoming] = useState(false);
  const [loadingAllUpcoming, setLoadingAllUpcoming] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const upcomingQueryRef = useRef<{ ids: string[]; name: string } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadFailed(false);
    setHasMoreUpcoming(false);
    upcomingQueryRef.current = null;
    try {
      const raw = String(id);
      let resolvedId: string | null = null;
      let venue: any = null;

      if (isUuid(raw)) {
        resolvedId = raw;
        const { data, error } = await supabase
          .from('venues')
          .select('id, name, city, image_url, latitude, longitude')
          .eq('id', raw)
          .maybeSingle();
        if (error) throw error;
        venue = data;
      } else {
        resolvedId = await EventService.resolveCanonicalVenueId(raw);
        if (resolvedId) {
          const { data, error } = await supabase
            .from('venues')
            .select('id, name, city, image_url, latitude, longitude')
            .eq('id', resolvedId)
            .maybeSingle();
          if (error) throw error;
          venue = data;
        } else {
          const { data, error } = await supabase
            .from('venues')
            .select('id, name, city, image_url, latitude, longitude')
            .ilike('name', raw)
            .limit(1) // names repeat; two matches would otherwise be an error
            .maybeSingle();
          if (error) throw error;
          venue = data;
          resolvedId = data?.id ?? null;
        }
      }

      // Collect all venue IDs that might match events in the DB.
      // Events may store the raw JamBase ID or the canonical Synth UUID — include both.
      const venueIdsToSearch = Array.from(new Set([resolvedId, raw].filter((v): v is string => !!v)));

      // Also resolve any external JamBase IDs mapped to this canonical venue UUID,
      // since some events store the JamBase external ID as venue_id.
      if (resolvedId) {
        const { data: extIds } = await supabase
          .from('external_entity_ids')
          .select('external_id')
          .eq('entity_type', 'venue')
          .eq('entity_uuid', resolvedId);
        if (extIds?.length) {
          for (const e of extIds) {
            if (e.external_id && !venueIdsToSearch.includes(e.external_id)) {
              venueIdsToSearch.push(e.external_id);
            }
          }
        }
      }

      let venueName = venue?.name?.trim() || '';
      if (venue) {
        setName(venueName || 'Venue');
        setCity(venue.city || null);
        setImageUrl(resolveFeedImageUri(venue.image_url) || null);
        setVenueId(resolvedId);
        const lat = venue.latitude;
        const lng = venue.longitude;
        setLatLng(typeof lat === 'number' && typeof lng === 'number' ? { latitude: lat, longitude: lng } : null);
      } else {
        // Venue not found in venues table — will populate name from events below
        setCity(null);
        setImageUrl(null);
        setVenueId(null);
        setLatLng(null);
      }

      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      setSessionUserId(user?.id ?? null);

      if (venueIdsToSearch.length > 0) {
        // events.venue_id and reviews.venue_id are UUID columns.
        // external_entity_ids returns non-UUID values (Setlist.fm numeric IDs,
        // etc.) that cause a PostgreSQL 22P02 cast error when passed to .in() —
        // the error is swallowed by `|| []`, silently showing nothing.
        const venueUuidsToSearch = venueIdsToSearch.filter(isUuid);

        // Use two separate queries (upcoming + past) so a large past-events backlog
        // never pushes future events past the query limit.
        // Use select('*') — explicit column lists fail silently if any column name
        // doesn't match exactly, returning empty data with no error.
        const todayYmd = localYmdToStartOfDayIso(todayLocalYmd()); // local midnight, not UTC midnight
        const [upcomingRes, pastRes] = await Promise.all([
          supabase.from('events').select('*')
            .in('venue_id', venueUuidsToSearch)
            .gte('event_date', todayYmd)
            .order('event_date', { ascending: true })
            .limit(INITIAL_UPCOMING_LIMIT),
          supabase.from('events').select('*')
            .in('venue_id', venueUuidsToSearch)
            .lt('event_date', todayYmd)
            .order('event_date', { ascending: false })
            .limit(50),
        ]);
        if (upcomingRes.error) throw upcomingRes.error;
        const upcomingData = upcomingRes.data || [];
        if (pastRes.error) throw pastRes.error;
        const pastData = pastRes.data || [];
        const allEventsData = [...upcomingData, ...pastData];

        // Populate venue name from events if not found in venues table
        if (!venueName && allEventsData.length > 0) {
          venueName = (allEventsData[0] as any).venue_name || 'Venue';
        }
        setName(venueName || 'Venue');
        upcomingQueryRef.current = { ids: venueUuidsToSearch, name: venueName };
        setHasMoreUpcoming(upcomingData.length >= INITIAL_UPCOMING_LIMIT);
        setUpcomingEvents(upcomingData.map(e => mapEventRow(e, venueName)));
        setPastEvents(pastData.map(e => mapEventRow(e, venueName)));

        // Reviews — two-wave like web: direct (venue_id) + event-linked (event_id IN events)
        const allEventIds = [
          ...upcomingData.map((e: any) => e.id as string),
          ...pastData.map((e: any) => e.id as string),
        ];
        const reviewsSelect = `
          id, user_id, rating, review_text, created_at, event_id, photos, likes_count, comments_count, is_public,
          artist_performance_rating, production_rating, venue_rating, location_rating, value_rating,
          users:user_id (name, avatar_url),
          Event_date, artists:artist_id (name), venues:venue_id (name)
        `;
        // No public filter: RLS also returns friends-only reviews to friends, and the card labels them.
        const [directRes, eventLinkedRes] = await Promise.all([
          supabase.from('reviews').select(reviewsSelect)
            .in('venue_id', venueUuidsToSearch)
            .eq('is_draft', false)
            .order('created_at', { ascending: false }).limit(20),
          allEventIds.length > 0
            ? supabase.from('reviews').select(reviewsSelect)
                .in('event_id', allEventIds)
                .eq('is_draft', false)
                .order('created_at', { ascending: false }).limit(20)
            : Promise.resolve({ data: [] as any[] }),
        ]);
        const seen = new Set<string>();
        const combined = [...(directRes.data || []), ...((eventLinkedRes as any).data || [])]
          .filter((r: any) => { if (seen.has(r.id)) return false; seen.add(r.id); return true; })
          .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 15);
        const reviewRows = combined as ReviewRow[];
        const likedIds = user
          ? await ReviewEngagementService.getReviewIdsLikedByUser(user.id, reviewRows.map((rv) => String(rv.id))).catch(() => new Set<string>())
          : new Set<string>();
        setReviews(reviewRows.map((rv): NetworkReview => ({
          id: String(rv.id),
          event_id: rv.event_id ?? undefined,
          venue_id: resolvedId ?? undefined,
          author: {
            id: String(rv.user_id),
            name: rv.users?.name || 'User',
            avatar_url: rv.users?.avatar_url ?? undefined,
          },
          created_at: String(rv.created_at),
          friends_only: (rv as any).is_public === false,
          rating: rv.rating != null ? Number(rv.rating) : undefined,
          content: rv.review_text || undefined,
          photos: Array.isArray(rv.photos) ? rv.photos : undefined,
          artist_image_url: undefined,
          artist_performance_rating: rv.artist_performance_rating != null ? Number(rv.artist_performance_rating) : undefined,
          production_rating: rv.production_rating != null ? Number(rv.production_rating) : undefined,
          venue_rating: rv.venue_rating != null ? Number(rv.venue_rating) : undefined,
          location_rating: rv.location_rating != null ? Number(rv.location_rating) : undefined,
          value_rating: rv.value_rating != null ? Number(rv.value_rating) : undefined,
          likes_count: typeof rv.likes_count === 'number' ? rv.likes_count : 0,
          comments_count: typeof rv.comments_count === 'number' ? rv.comments_count : 0,
          is_liked_by_user: likedIds.has(String(rv.id)),
          connection_degree: 1,
          event_info: {
            artist_name: rv.artists?.name ?? undefined,
            venue_name: venueName,
            event_date: rv.Event_date ?? undefined,
          },
        })));

        // Collect media photos from all reviews
        const photos: string[] = [];
        reviewRows.forEach(r => {
          const p = (r as any).photos;
          if (Array.isArray(p)) p.forEach((u: string) => u && photos.push(u));
        });
        setMediaPhotos(photos);

        // Average over every public rating, not just the 15 cards shown above.
        // shortcut: first 1000 ratings per query; move to a SQL aggregate for busier pages.
        const ratingQueries = [
          supabase.from('reviews').select('id, rating, venue_rating')
            .in('venue_id', venueUuidsToSearch)
            .eq('is_public', true).eq('is_draft', false).limit(1000),
        ];
        if (allEventIds.length > 0) {
          ratingQueries.push(
            supabase.from('reviews').select('id, rating, venue_rating')
              .in('event_id', allEventIds)
              .eq('is_public', true).eq('is_draft', false).limit(1000)
          );
        }
        const ratingById = new Map<string, number>();
        try {
          for (const res of await Promise.all(ratingQueries)) {
            for (const r of res.data ?? []) {
              const score = venueScore(r);
              if (score != null) ratingById.set(String(r.id), score);
            }
          }
        } catch {
          // Fall back to the loaded cards below.
        }
        const ratings = ratingById.size > 0
          ? [...ratingById.values()]
          : reviewRows.filter((r: any) => r.is_public !== false).map(venueScore).filter((r): r is number => r != null);
        setAvgRating(ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null);

        // Follower count (only meaningful for canonical venues)
        const followId = resolvedId ?? null;
        if (followId) {
          const count = await VenueFollowService.getFollowerCount(followId);
          setFollowerCount(count);
          if (user?.id) {
            const following = await VenueFollowService.isFollowingVenue(user.id, followId);
            setIsFollowing(following);
          }
        }
      } else {
        upcomingQueryRef.current = null;
        setHasMoreUpcoming(false);
        setUpcomingEvents([]);
        setPastEvents([]);
      }
    } catch (err) {
      // A network throw used to escape as an unhandled rejection and leave a blank page.
      console.warn('[venue] load failed', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadAllUpcoming = useCallback(async () => {
    const query = upcomingQueryRef.current;
    if (!query?.ids.length || loadingAllUpcoming) return;
    setLoadingAllUpcoming(true);
    try {
      const extra = await fetchUpcomingEventPages(query.ids, upcomingEvents.length);
      if (extra.length > 0) {
        setUpcomingEvents(prev => {
          const seen = new Set(prev.map(e => e.id));
          const mapped = extra
            .filter(e => e?.id && !seen.has(e.id))
            .map(e => mapEventRow(e, query.name));
          return [...prev, ...mapped];
        });
      }
      setHasMoreUpcoming(false);
    } catch {
      showToast('Check your connection and try again.', { title: 'Could not load more shows' });
    } finally {
      setLoadingAllUpcoming(false);
    }
  }, [upcomingEvents.length, loadingAllUpcoming]);

  useEffect(() => {
    void load();
  }, [load]);

  const onToggleFollow = useCallback(async () => {
    if (!sessionUserId || !venueId || followLoading) return;
    setFollowLoading(true);
    const next = !isFollowing;
    setIsFollowing(next);
    setFollowerCount(c => Math.max(0, next ? c + 1 : c - 1));
    const ok = await VenueFollowService.setVenueFollow(sessionUserId, venueId, next);
    if (!ok) {
      setIsFollowing(!next);
      setFollowerCount(c => Math.max(0, next ? c - 1 : c + 1));
      showToast('Please try again.', { title: next ? 'Could not follow' : 'Could not unfollow' });
    }
    setFollowLoading(false);
  }, [sessionUserId, venueId, isFollowing, followLoading]);

  const onShare = useCallback(async () => {
    try {
      await Share.share({
        title: name,
        message: `Check out ${name} on Synth!`,
      });
    } catch {
      // user dismissed
    }
  }, [name]);

  const [showAllReviews, setShowAllReviews] = useState(false);
  const visiblePast = showAllPast ? pastEvents : pastEvents.slice(0, 3);
  const visibleReviews = showAllReviews ? reviews : reviews.slice(0, 2);
  // Rows lead with the artist. Many rows only carry "Artist at Venue" in title.
  const showArtist = (e: EventRow): string => {
    if (e.artist_name) return e.artist_name;
    const t = e.title?.trim() || '';
    const suffix = ` at ${e.venue_name || name}`;
    return t.endsWith(suffix) ? t.slice(0, -suffix.length) : t;
  };
  // Tour or festival name when it adds something beyond "Artist at Venue".
  const showSubtitle = (e: EventRow) => {
    const t = e.title?.trim();
    const artist = showArtist(e);
    if (!t || t === 'Event' || t === artist || t === `${artist} at ${e.venue_name || name}`) return undefined;
    return t;
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.iconBtn} accessibilityLabel="Back">
            <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
          </Pressable>
          <Pressable onPress={() => void onShare()} style={styles.iconBtn} accessibilityLabel="Share">
            <Share2 size={22} color={SynthTokens.colors.neutral900} />
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={PINK} />
          </View>
        ) : loadFailed ? (
          <View style={styles.loadFailed} accessibilityRole="alert">
            <Text style={[styles.emptyMsg, { textAlign: 'center' }]}>Could not load this venue. Check your connection.</Text>
            <Pressable onPress={() => void load()} style={styles.showMoreBtn} accessibilityRole="button">
              <Text style={styles.showMoreTxt}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {imageUrl ? (
              <SafeImage uri={imageUrl} style={styles.hero} contentFit="cover" />
            ) : null}

            <View style={styles.intro}>
              <Text style={styles.name} numberOfLines={2}>{name || 'Venue'}</Text>
              {city ? <Text style={styles.city}>{city}</Text> : null}
              <View style={styles.statsRow}>
                <Pressable
                  disabled={!venueId}
                  hitSlop={8}
                  onPress={() => {
                    if (!venueId) return;
                    router.push({
                      pathname: '/entity-followers',
                      params: { type: 'venue', id: venueId, name },
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${followerCount} ${followerCount === 1 ? 'follower' : 'followers'}`}
                >
                  <Text style={styles.stat}>
                    <Text style={styles.statNum}>{followerCount.toLocaleString()}</Text>
                    {followerCount === 1 ? ' follower' : ' followers'}
                  </Text>
                </Pressable>
                {avgRating != null ? (
                  <View style={styles.statItem}>
                    <Star size={14} color={SynthTokens.colors.warning} fill={SynthTokens.colors.warning} />
                    <Text style={styles.stat}>
                      <Text style={styles.statNum}>{avgRating.toFixed(1)}</Text> avg rating
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {sessionUserId && venueId ? (
              <Pressable
                onPress={() => void onToggleFollow()}
                style={[styles.followBtn, isFollowing && styles.followBtnOn]}
                disabled={followLoading}
              >
                {followLoading ? (
                  <ActivityIndicator size="small" color={isFollowing ? PINK : SynthTokens.colors.onAccent} />
                ) : (
                  <Text style={[styles.followBtnTxt, isFollowing && styles.followBtnTxtOn]}>
                    {isFollowing ? 'Following' : 'Follow'}
                  </Text>
                )}
              </Pressable>
            ) : null}

            {latLng ? (
              <View style={styles.map}>
                <SynthMap
                  latitude={latLng.latitude}
                  longitude={latLng.longitude}
                  title={name || 'Venue'}
                  subtitle={city || undefined}
                />
              </View>
            ) : null}

            {/* Reviews — above events, like web */}
            {reviews.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  Reviews <Text style={styles.sectionCount}>{reviews.length}</Text>
                </Text>
                <View style={styles.cardsNegMargin}>
                  {visibleReviews.map(r => (
                    <NetworkReviewCard
                      key={r.id}
                      review={r}
                      currentUserId={sessionUserId}
                      onPress={() => router.push(`/review/${r.id}` as any)}
                    />
                  ))}
                </View>
                {reviews.length > 2 && !showAllReviews ? (
                  <Pressable onPress={() => setShowAllReviews(true)} style={styles.showMoreBtn}>
                    <Text style={styles.showMoreTxt}>Show all {reviews.length} reviews</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Media grid — photos from reviews */}
            {mediaPhotos.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  Photos <Text style={styles.sectionCount}>{mediaPhotos.length}</Text>
                </Text>
                <View style={styles.mediaGrid}>
                  {mediaPhotos.slice(0, 6).map((uri, i) => (
                    <ExpoImage
                      key={i}
                      source={{ uri }}
                      style={styles.mediaThumb}
                      contentFit="cover"
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Upcoming shows</Text>
              {upcomingEvents.length === 0 ? (
                <Text style={styles.emptyMsg}>No upcoming shows listed at {name || 'this venue'} yet.</Text>
              ) : (
                <>
                  {upcomingEvents.map(e => (
                    <EventRowItem
                      key={e.id}
                      id={e.id}
                      event_date={e.event_date}
                      title={showArtist(e)}
                      subtitle={showSubtitle(e)}
                      artist_id={e.artist_id}
                      venue_id={e.venue_id}
                    />
                  ))}
                  {hasMoreUpcoming ? (
                    <Pressable
                      onPress={() => void loadAllUpcoming()}
                      disabled={loadingAllUpcoming}
                      style={styles.showMoreBtn}
                      accessibilityLabel="Load all upcoming shows"
                    >
                      {loadingAllUpcoming ? (
                        <ActivityIndicator color={PINK} />
                      ) : (
                        <Text style={styles.showMoreTxt}>Show all upcoming shows</Text>
                      )}
                    </Pressable>
                  ) : null}
                </>
              )}
            </View>

            {pastEvents.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Past shows</Text>
                {visiblePast.map(e => (
                  <EventRowItem
                    key={e.id}
                    id={e.id}
                    event_date={e.event_date}
                    title={showArtist(e)}
                    subtitle={showSubtitle(e)}
                    artist_id={e.artist_id}
                    venue_id={e.venue_id}
                  />
                ))}
                {pastEvents.length > 3 && !showAllPast ? (
                  <Pressable onPress={() => setShowAllPast(true)} style={styles.showMoreBtn}>
                    <Text style={styles.showMoreTxt}>Show {pastEvents.length - 3} more past shows</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            <View style={styles.attributionRow}>
              <JamBaseAttributionInline />
            </View>
          </ScrollView>
        )}
      </View>
    </>
  );
}

const MEDIA_SIZE = (Dimensions.get('window').width - 40 - 8) / 3;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  body: { paddingHorizontal: 20, paddingBottom: 48 },
  hero: { marginHorizontal: -20, height: 220 },
  intro: { paddingTop: 20, gap: 8 },
  name: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '600',
    letterSpacing: -0.5,
    color: SynthTokens.colors.neutral900,
  },
  city: { fontSize: 15, color: SynthTokens.colors.neutral600 },
  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stat: { fontSize: 14, color: SynthTokens.colors.neutral600 },
  statNum: { fontWeight: '600', color: SynthTokens.colors.neutral900, fontVariant: ['tabular-nums'] },
  followBtn: {
    marginTop: 20,
    height: 44,
    borderRadius: SynthTokens.radius.corner,
    backgroundColor: PINK,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followBtnOn: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
  },
  followBtnTxt: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.onAccent },
  followBtnTxtOn: { color: SynthTokens.colors.neutral900 },
  map: { marginTop: 24 },
  section: { marginTop: 32 },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: SynthTokens.colors.neutral900,
    marginBottom: 8,
  },
  sectionCount: { fontWeight: '400', color: SynthTokens.colors.neutral400 },
  emptyMsg: { fontSize: 15, color: SynthTokens.colors.neutral600 },
  cardsNegMargin: { marginHorizontal: -20 },
  loadFailed: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 4 },
  showMoreBtn: { alignItems: 'flex-start', paddingVertical: 12 },
  showMoreTxt: { fontSize: 15, fontWeight: '600', color: PINK },
  mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  mediaThumb: {
    width: MEDIA_SIZE,
    height: MEDIA_SIZE,
    borderRadius: 4,
    backgroundColor: SynthTokens.colors.neutral100,
  },
  attributionRow: { paddingTop: 40, alignItems: 'center' },
});
