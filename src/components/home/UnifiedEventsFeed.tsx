import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { hapticLight } from '@/utils/haptics';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PersonalizationEngineV5, type PersonalizedEvent } from '@/services/personalizedFeedService';
import { UserEventService } from '@/services/userEventService';
import { supabase } from '@/integrations/supabase/client';
import type { EventReason } from './CompactEventCard';
import { ThreadEventCard, type CardRatings } from './thread/ThreadEventCard';
import { findPick5Band } from './thread/pick5';
import { useReviewHighlights } from './thread/useReviewHighlights';
import { ArtistExclusionService } from '@/services/artistExclusionService';
import './thread/thread.css';
import { Button } from '@/components/ui/button';
import { SynthLoadingInline, SynthLoader } from '@/components/ui/SynthLoader';
import { resolveEventCardImageUrl } from '@/utils/eventImageFallbacks';
import type { PersonalizedFeedFilters } from '@/services/personalizedFeedService';
import { useIntersectionTrackingList } from '@/hooks/useIntersectionTracking';
import { getEventUuid, getEventMetadata } from '@/utils/entityUuidResolver';
import { VerifiedChatService } from '@/services/verifiedChatService';
import { getUserArtistAffinity, boostEventsByArtistAffinity } from '@/services/artistAffinityService';
import { BucketListService } from '@/services/bucketListService';
import {
  appendFeedPage,
  FRIEND_EVENT_WEAVE,
  getEventsFromRankedArtists,
  fetchFeedHidden,
  weaveBucketListIntoFeed,
  BUCKET_LIST_TOP_LIMIT,
  JUST_ANNOUNCED_LABEL,
  logJustAnnounced,
  planNaturalWeave,
  dailySeed,
  reviewEventMatch,
  type ReviewMatch,
} from '@synth/shared';
// import { useViewportHeight } from '@/hooks/useViewportHeight';
import { LocationService } from '@/services/locationService';
import { getLastKnownLocation, saveLastKnownLocation } from '@/services/locationCacheService';
import { isEventUpcomingForFeed } from '@/utils/localYmd';
import { FEED_HORIZON_DAYS } from '@synth/shared';

interface UnifiedEventItem {
  event_id: string;
  title: string;
  artist_id?: string;
  artist_name?: string;
  venue_id?: string;
  venue_name?: string;
  venue_city?: string;
  venue_state?: string;
  event_date: string;
  image_url?: string;
  poster_image_url?: string;
  images?: any;
  event_media_url?: string;
  ticket_urls?: string[];
  reason: EventReason;
  /** Badge text override, e.g. "#1 on your bucket list". */
  reasonLabel?: string;
  interested_count?: number;
  friends_interested_count?: number;
  user_is_interested?: boolean;
  /** Just-announced show by an artist the viewer follows / has bucket-listed. */
  is_fan?: boolean;
  /** Pinned to the top by get_personalized_feed_v5 (context.just_announced). */
  just_announced?: boolean;
  distance_miles?: number | null;
}

/** Non-event stop on the thread (e.g. a friend's review). */
export interface ThreadNode {
  key: string;
  /** Gets the side of the show it sits after (artist / venue), or null when unrelated. */
  render: (match: ReviewMatch | null) => React.ReactNode;
  /** Lets the card sit right after a show by the same artist / at the same venue. */
  artistId?: string | null;
  venueId?: string | null;
  /** A venue-only pairing needs venue text (see reviewEventMatch). */
  venueFeedback?: string | null;
}

type ThreadEntry =
  | { kind: 'event'; item: UnifiedEventItem }
  | { kind: 'review'; key: string; node: React.ReactNode }
  | { kind: 'section'; node: React.ReactNode };

// Natural spacing for non-ranked cards (naturalWeave in @synth/shared): gaps vary inside
// these ranges instead of a fixed every-Nth slot. Pick5 shows only arrive through the
// ranker's groups (Trending gives Pick5 artists a lift server-side).
const REVIEW_WEAVE = { firstAt: 4, minGap: 5, maxGap: 9 };
const BUCKET_SPACING = 4;

/** Shows the RPC pinned (new shows from the user's own artists) stay on top after client re-ranking. */
const keepPinnedFirst = (items: UnifiedEventItem[]) => [
  ...items.filter((e) => e.just_announced),
  ...items.filter((e) => !e.just_announced),
];

const formatDistance = (miles?: number | null) =>
  miles == null ? undefined : miles < 10 ? 'Near you' : `${Math.round(miles).toLocaleString()} mi away`;

interface UnifiedEventsFeedProps {
  currentUserId: string;
  filters?: PersonalizedFeedFilters | { selectedCities?: string[]; city?: string; genres?: string[]; dateRange?: { from?: Date; to?: Date }; radiusMiles?: number; latitude?: number; longitude?: number };
  onEventClick?: (eventId: string) => void;
  onInterestToggle?: (eventId: string, interested: boolean) => void;
  onShareClick?: (event: UnifiedEventItem, e: React.MouseEvent) => void;
  /** Insert this ReactNode after N events (e.g. friend suggestions rail after 3 events) */
  insertSectionAfterIndex?: number;
  middleSection?: React.ReactNode;
  /** Friends' reviews woven between events */
  reviewNodes?: ThreadNode[];
  /** Extra events to inject into the feed (e.g. friend-interested events labeled FRIENDS) */
  extraEvents?: UnifiedEventItem[];
  /** True while the parent is still fetching reviewNodes/extraEvents; the first paint waits for them */
  extrasLoading?: boolean;
  /** Event IDs to hide (e.g. saved from the event modal outside this component) */
  hiddenEventIds?: ReadonlySet<string>;
}

const FAILED_LINE = 'px-4 pb-2 text-center text-sm font-medium text-[var(--status-error-500)]';
const PAGE_SIZE = 20;
const INITIAL_FEED_SIZE = 20; // First load: fewer events for faster first paint
const BATCH_SIZE = 100; // Load-more batches
const PREFETCH_THRESHOLD = 60; // Start prefetching when 60 events are displayed (3rd load more)
const LOCATION_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

function filterUpcomingFeedItems(items: UnifiedEventItem[]): UnifiedEventItem[] {
  return items.filter((item) => isEventUpcomingForFeed(item.event_date));
}


/**
 * Upcoming nearby events for the user's top-ranked bucket-list artists, #1 first.
 *
 * Labelled 'recommended', not with a bucket badge: the bucket list is meant to inform what
 * gets recommended, not to be its own shelf. It still needs a separate fetch because the
 * feed RPC samples candidates and a #1-ranked artist playing nearby is not guaranteed to
 * be sampled — the bucket-list preference signals raise its score, but only among
 * candidates that were picked in the first place.
 */
async function fetchBucketListTopEvents(
  userId: string,
  loc: { lat: number; lng: number } | null,
  radiusMiles?: number
): Promise<UnifiedEventItem[]> {
  try {
    // getBucketList already returns rank_order asc (nulls last), then added_at asc.
    const bucketList = await BucketListService.getBucketList(userId);
    const rankedArtists = bucketList
      .filter((item) => item.entity_type === 'artist' && !!item.entity_id)
      .map((item) => ({ id: item.entity_id, name: item.entity_name }));

    const events = await getEventsFromRankedArtists(supabase, rankedArtists, {
      limit: BUCKET_LIST_TOP_LIMIT,
      near: loc ? { lat: loc.lat, lng: loc.lng, radiusMiles } : undefined,
    });

    return events.map((e: any) => ({
      event_id: String(e.id),
      title: e.title || e.artist_name || 'Event',
      artist_id: e.artist_id ?? undefined,
      artist_name: e.artist_name || undefined,
      venue_id: e.venue_id ?? undefined,
      venue_name: e.venue_name || undefined,
      venue_city: e.venue_city || undefined,
      venue_state: e.venue_state || undefined,
      event_date: String(e.event_date),
      images: e.images,
      event_media_url: e.event_media_url ?? undefined,
      reason: 'recommended' as EventReason,
      interested_count: 0,
      friends_interested_count: 0,
      user_is_interested: false,
    }));
  } catch (error) {
    console.error('Error loading bucket list events for feed:', error);
    return [];
  }
}

const areaOf = (f: PersonalizedFeedFilters) =>
  f.latitude != null && f.longitude != null ? { lat: f.latitude, lng: f.longitude } : null;

const rememberArea = (f: PersonalizedFeedFilters) => {
  const area = areaOf(f);
  if (area) saveLastKnownLocation(area.lat, area.lng);
};

/** First page: ranked shows with the user's own artists on top and bucket-list shows mixed in. */
async function fetchFeedForLocations(
  userId: string,
  feedFilters: PersonalizedFeedFilters,
  limit: number
): Promise<{ events: UnifiedEventItem[]; hasMore: boolean }> {
  const [affinity, bucketTop, result] = await Promise.all([
    getUserArtistAffinity(userId),
    fetchBucketListTopEvents(userId, areaOf(feedFilters), feedFilters.radiusMiles),
    PersonalizationEngineV5.getUnifiedFeed(userId, limit, 0, feedFilters),
  ]);
  const boosted = boostEventsByArtistAffinity(result.events, affinity);
  return {
    events: weaveBucketListIntoFeed(
      keepPinnedFirst(filterUpcomingFeedItems(boosted.map((e) => personalEventToItem(e, (e as any).event_type)))),
      bucketTop,
      (e) => e.event_id,
      BUCKET_SPACING,
      dailySeed(`${userId}:bucket`)
    ),
    hasMore: result.hasMore,
  };
}

function personalEventToItem(event: PersonalizedEvent, eventType?: string): UnifiedEventItem {
  // Map event_type from context to reason
  const reason: EventReason = eventType === 'following' ? 'following' 
    : eventType === 'recommending' ? 'recommended' 
    : 'trending';
  
  return {
    event_id: event.id || '',
    title: event.title || event.artist_name || 'Event',
    artist_id: event.artist_id ?? undefined,
    artist_name: event.artist_name ?? undefined,
    venue_id: event.venue_id ?? undefined,
    venue_name: event.venue_name ?? undefined,
    venue_city: event.venue_city ?? undefined,
    venue_state: event.venue_state ?? undefined,
    event_date: event.event_date,
    poster_image_url: event.poster_image_url ?? undefined,
    images: event.images,
    event_media_url: event.event_media_url ?? event.poster_image_url ?? undefined,
    ticket_urls: Array.isArray(event.ticket_urls) ? event.ticket_urls : undefined,
    reason,
    ...(event.just_announced
      ? { just_announced: true, is_fan: true, reasonLabel: JUST_ANNOUNCED_LABEL }
      : {}),
    interested_count: event.interested_count ?? 0,
    friends_interested_count: event.friends_interested_count ?? 0,
    user_is_interested: event.user_is_interested ?? false,
  };
}

export const UnifiedEventsFeed: React.FC<UnifiedEventsFeedProps> = ({
  currentUserId,
  filters,
  onEventClick,
  onInterestToggle,
  onShareClick,
  insertSectionAfterIndex,
  middleSection,
  reviewNodes,
  extraEvents,
  extrasLoading = false,
  hiddenEventIds,
}) => {
  const queryClient = useQueryClient();

  // Everything fetched so far; the page shows the first `displayCount` of them.
  const [allFetchedEvents, setAllFetchedEvents] = useState<UnifiedEventItem[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  // Rows asked of the server so far. Never the card count: woven-in friend and bucket-list
  // shows inflate that, and every extra card would skip a ranked show for good.
  const [apiOffset, setApiOffset] = useState(0);
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE); // How many to show
  const [hasMoreFromApi, setHasMoreFromApi] = useState(true); // More from server
  const displayedEvents = useMemo(() => allFetchedEvents.slice(0, displayCount), [allFetchedEvents, displayCount]);
  /** What the last button press or pull could not do, said next to where it happened. */
  const [failed, setFailed] = useState<'more' | 'refresh' | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const [interestedEvents, setInterestedEvents] = useState<Set<string>>(new Set());
  const [engagedAtLoad, setEngagedAtLoad] = useState<Set<string>>(new Set());
  const [excludedArtists, setExcludedArtists] = useState<Set<string>>(new Set());
  const [relationsLoaded, setRelationsLoaded] = useState(false);
  /** The card just used to hide an artist: it turns into a line with Undo, in place. */
  const [hiddenCard, setHiddenCard] = useState<{ eventId: string; artistId: string; name: string } | null>(null);
  /** Message under one card. Pop-ups are not drawn on the web app. */
  const [cardNote, setCardNote] = useState<{ eventId: string; text: string; failed: boolean } | null>(null);
  // Latches true once everything that reshapes the list (reviews, friend shows, saved
  // shows, hidden artists) has arrived, so the feed draws once instead of shuffling.
  const [firstPaintReady, setFirstPaintReady] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);

  useEffect(() => {
    const onStreamingSyncComplete = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (detail?.userId && detail.userId !== currentUserId) return;
      void queryClient.invalidateQueries({ queryKey: ['feed', 'home', currentUserId] });
    };
    window.addEventListener('synth:streaming-sync-complete', onStreamingSyncComplete);
    return () => {
      window.removeEventListener('synth:streaming-sync-complete', onStreamingSyncComplete);
    };
  }, [currentUserId, queryClient]);
  
  // Background prefetching state
  const isPrefetchingRef = useRef(false);
  const prefetchedEventsRef = useRef<UnifiedEventItem[]>([]);
  const prefetchedOffsetRef = useRef<number>(0);
  const prefetchedMoreRef = useRef(true);
  
  // Ref for refresh function to avoid stale closures in touch handlers
  const refreshFnRef = useRef<() => Promise<void>>();
  const isRefreshingRef = useRef(false);
  
  const allFetchedEventsRef = useRef<UnifiedEventItem[]>([]);

  // Device position, only asked for when Home has no browse location to pass in.
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);

  /** Everything the server needs to know about where and when. One value, so every request agrees. */
  const feedFilters = useMemo<PersonalizedFeedFilters>(() => {
    const f = filters as any;
    const cached = getLastKnownLocation(LOCATION_CACHE_MAX_AGE_MS);
    const loc = f?.latitude != null && f?.longitude != null
      ? { lat: f.latitude, lng: f.longitude }
      : userLocation ?? (cached ? { lat: cached.lat, lng: cached.lng } : null);
    const dateTo = f?.dateRange?.to;
    return {
      latitude: loc?.lat,
      longitude: loc?.lng,
      genres: f?.genres?.length ? f.genres : undefined,
      dateRange: f?.dateRange,
      radiusMiles: f?.radiusMiles ?? 50,
      selectedCities: f?.selectedCities,
      includePast: false,
      maxDaysAhead: dateTo ? Math.ceil((dateTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24)) : FEED_HORIZON_DAYS,
    };
  }, [filters, userLocation]);
  const feedKey = JSON.stringify([currentUserId, feedFilters]);

  // The only first-page request. The key holds the area, so a slow answer for the last city can
  // never land in this one, and a city that fails to load shows as failed.
  const { data: cachedFeed, isPending, fetchStatus, isError: feedIsError, refetch: refetchFeed } = useQuery({
    queryKey: ['feed', 'home', currentUserId, feedKey],
    queryFn: () => fetchFeedForLocations(currentUserId, feedFilters, INITIAL_FEED_SIZE),
    enabled: !!currentUserId,
    staleTime: 5 * 60 * 1000,  // treat feed as fresh for 5 min — RPC is expensive
    gcTime: 15 * 60 * 1000,    // keep in memory for 15 min so back-nav is instant
  });
  // Not isLoading: that is false while offline, which drew an empty feed with no message.
  const loading = isPending && !!currentUserId;

  // Mix friend-interested events in with natural spacing (after the pinned shows).
  // Ones that don't fit wait for later pages rather than being dumped at the end.
  const weaveFriendShows = useCallback((ranked: UnifiedEventItem[]): UnifiedEventItem[] => {
    const seen = new Set(ranked.map((e) => e.event_id));
    const fresh = filterUpcomingFeedItems(extraEvents ?? []).filter((e) => !seen.has(e.event_id));
    const firstUnpinned = ranked.findIndex((e) => !e.just_announced);
    const pinnedCount = firstUnpinned < 0 ? ranked.length : firstUnpinned;
    const rest = ranked.slice(pinnedCount);
    const placed = planNaturalWeave(rest, fresh.filter((e) => !hiddenEventIds?.has(e.event_id)), {
      seed: dailySeed(`${currentUserId}:friend-events`),
      ...FRIEND_EVENT_WEAVE,
    });
    const woven = [
      ...ranked.slice(0, pinnedCount),
      ...rest.flatMap((item, i) => {
        const extra = placed.get(i);
        return extra ? [item, extra] : [item];
      }),
    ];
    return hiddenEventIds?.size ? woven.filter((e) => !hiddenEventIds.has(e.event_id)) : woven;
  }, [extraEvents, hiddenEventIds, currentUserId]);

  // Goes up whenever the list starts over. A request that began before that is dropped.
  const listVersionRef = useRef(0);
  const startOver = useCallback((items: UnifiedEventItem[], more: boolean, offset: number) => {
    listVersionRef.current += 1;
    prefetchedEventsRef.current = [];
    prefetchedOffsetRef.current = 0;
    isPrefetchingRef.current = false;
    allFetchedEventsRef.current = items;
    setAllFetchedEvents(items);
    setDisplayCount(PAGE_SIZE);
    setHasMoreFromApi(more);
    setApiOffset(offset);
    setLoadingMore(false);
    setFailed(null);
  }, []);

  /** What the list was last built from; null until this city's first page is in. */
  const appliedRef = useRef<{ feed: unknown; friendShowIds: Set<string> } | null>(null);

  // Another city or filter is another list: never show the old one under the new name.
  const hadAreaRef = useRef(areaOf(feedFilters) != null);
  const listKeyRef = useRef(feedKey);
  useEffect(() => {
    if (listKeyRef.current === feedKey) return;
    listKeyRef.current = feedKey;
    // Going from "anywhere" to a first real location keeps the shows up until the local ones arrive.
    startOver(hadAreaRef.current ? [] : allFetchedEventsRef.current, true, INITIAL_FEED_SIZE);
    hadAreaRef.current = areaOf(feedFilters) != null;
    appliedRef.current = null;
  }, [feedKey, feedFilters, startOver]);

  const displayCountRef = useRef(displayCount);
  displayCountRef.current = displayCount;
  useEffect(() => {
    if (!cachedFeed) return;
    const applied = appliedRef.current;
    if (applied && allFetchedEventsRef.current.length > 0) {
      // Already on screen. Redraw only for something new, and never once the person has gone
      // past the first page: that would throw them back to the top.
      const newFriendShow = (extraEvents ?? []).some((e) => !applied.friendShowIds.has(e.event_id));
      if (displayCountRef.current > PAGE_SIZE || (applied.feed === cachedFeed && !newFriendShow)) return;
    }
    appliedRef.current = { feed: cachedFeed, friendShowIds: new Set((extraEvents ?? []).map((e) => e.event_id)) };
    startOver(weaveFriendShows(filterUpcomingFeedItems(cachedFeed.events)), cachedFeed.hasMore, INITIAL_FEED_SIZE);
    rememberArea(feedFilters);
  }, [cachedFeed, extraEvents, weaveFriendShows, startOver, feedKey, feedFilters]);

  useEffect(() => {
    allFetchedEventsRef.current = allFetchedEvents;
  }, [allFetchedEvents]);

  // Keep retrying quietly in the background while the initial load has failed and we
  // still have nothing to show — react-query's built-in retries (3 attempts, backoff)
  // cover the first few seconds, but a sustained backend issue (e.g. an RPC timeout)
  // can outlast those. Never give up and show "no events": a real backend failure
  // must never be presented as "there's nothing here" — see feed_v5 hotfix history.
  useEffect(() => {
    if (!feedIsError || displayedEvents.length > 0) return;
    const interval = setInterval(() => {
      void refetchFeed();
    }, 10000);
    return () => clearInterval(interval);
  }, [feedIsError, displayedEvents.length, refetchFeed]);

  const attachObserver = useIntersectionTrackingList(
    'event',
    displayedEvents.map((e, idx) => ({
      id: e.event_id,
      metadata: {
        ...getEventMetadata(e),
        source: 'feed',
        position: idx,
        just_announced: e.reasonLabel === JUST_ANNOUNCED_LABEL,
        is_fan: Boolean(e.is_fan),
      },
    })),
    {
      onView: (id, metadata) => {
        if (metadata?.just_announced) logJustAnnounced(supabase, id, 'impression', Boolean(metadata.is_fan), 'web');
      },
    }
  );

  // Compute whether we have more events to show (locally or from API)
  const hasMore = displayCount < allFetchedEvents.length || hasMoreFromApi;

  const hasBrowseArea = (filters as any)?.latitude != null && (filters as any)?.longitude != null;
  useEffect(() => {
    if (hasBrowseArea) return;
    LocationService.getCurrentLocation().then(
      ({ latitude, longitude }) => {
        saveLastKnownLocation(latitude, longitude);
        setUserLocation({ lat: latitude, lng: longitude });
      },
      () => {} // No permission: the feed stays nationwide.
    );
  }, [hasBrowseArea]);

  // An empty answer can be a cold start on the server: ask once more before settling on it.
  const emptyRetryKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || feedIsError || displayedEvents.length > 0 || emptyRetryKeyRef.current === feedKey) return;
    const timer = setTimeout(() => {
      emptyRetryKeyRef.current = feedKey;
      void refetchFeed();
    }, 5000);
    return () => clearTimeout(timer);
  }, [loading, feedIsError, displayedEvents.length, feedKey, refetchFeed]);

  // Fetch a batch of 100 events from the API
  const fetchBatch = useCallback(async (offset: number): Promise<{ events: UnifiedEventItem[]; hasMore: boolean }> => {
    const result = await PersonalizationEngineV5.getUnifiedFeed(currentUserId, BATCH_SIZE, offset, feedFilters);
    rememberArea(feedFilters);
    return {
      events: filterUpcomingFeedItems(result.events.map((e) => personalEventToItem(e, (e as any).event_type))),
      hasMore: result.hasMore,
    };
  }, [currentUserId, feedFilters]);

  const appendPage = useCallback((shown: UnifiedEventItem[], next: UnifiedEventItem[]) =>
    appendFeedPage(
      shown,
      next,
      filterUpcomingFeedItems(extraEvents ?? []).filter((e) => !hiddenEventIds?.has(e.event_id)),
      (e) => e.event_id,
      dailySeed(`${currentUserId}:friend-events:${shown.length}`)
    ), [extraEvents, hiddenEventIds, currentUserId]);

  // Background prefetch function - fetches next batch silently
  const prefetchNextBatch = useCallback(async (currentApiOffset: number) => {
    if (isPrefetchingRef.current || !hasMoreFromApi) return;
    
    isPrefetchingRef.current = true;
    const version = listVersionRef.current;
    
    try {
      const { events: newEvents, hasMore } = await fetchBatch(currentApiOffset);
      if (version !== listVersionRef.current) return;
      prefetchedEventsRef.current = newEvents;
      prefetchedOffsetRef.current = currentApiOffset;
      // Kept until these shows are used: saying "no more" now would hide the ones just fetched.
      prefetchedMoreRef.current = hasMore;
    } catch (error) {
      console.error('Background prefetch error:', error);
    } finally {
      if (version === listVersionRef.current) isPrefetchingRef.current = false;
    }
  }, [fetchBatch, hasMoreFromApi]);

  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setFailed(null);
    const nextDisplayCount = displayCount + PAGE_SIZE;

    // Enough already here, or nothing left to ask for: just show more.
    if (nextDisplayCount <= allFetchedEvents.length || !hasMoreFromApi) {
      setDisplayCount(nextDisplayCount);
      return;
    }

    if (prefetchedEventsRef.current.length > 0 && prefetchedOffsetRef.current === apiOffset) {
      const next = prefetchedEventsRef.current;
      prefetchedEventsRef.current = [];
      prefetchedOffsetRef.current = 0;
      setAllFetchedEvents(appendPage(allFetchedEvents, next));
      setDisplayCount(nextDisplayCount);
      setHasMoreFromApi(prefetchedMoreRef.current);
      setApiOffset(prev => prev + BATCH_SIZE);
      return;
    }

    const version = listVersionRef.current;
    setLoadingMore(true);
    try {
      const { events: newEvents, hasMore } = await fetchBatch(apiOffset);
      if (version !== listVersionRef.current) return;
      // From the current list, not the one before the wait: a show saved meanwhile stays gone.
      setAllFetchedEvents((current) => appendPage(current, newEvents));
      setDisplayCount(nextDisplayCount);
      setHasMoreFromApi(hasMore);
      setApiOffset(prev => prev + BATCH_SIZE);
    } catch (error) {
      console.error('Error loading more:', error);
      if (version === listVersionRef.current) setFailed('more');
    } finally {
      if (version === listVersionRef.current) setLoadingMore(false);
    }
  }, [loadingMore, displayCount, allFetchedEvents, hasMoreFromApi, apiOffset, fetchBatch, appendPage]);

  // Automatically load more events when the user scrolls near the end of the list.
  // Uses a lightweight IntersectionObserver on a sentinel div instead of a button click,
  // so pagination still happens in chunks and we don't load an infinite list all at once.
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    const scrollRoot = feedRef.current;

    if (!sentinel || !scrollRoot) return;
    if (!hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            // Let the existing pagination logic decide whether to use cached items
            // or fetch the next page from the server.
            loadMore();
            break;
          }
        }
      },
      {
        root: scrollRoot,
        // Trigger when the sentinel is close to the bottom of the viewport
        rootMargin: '0px 0px 200px 0px', // Start loading slightly before the user hits the end
        threshold: 0.1,
      }
    );

    observer.observe(sentinel);

    return () => {
      observer.disconnect();
    };
  }, [hasMore, loadMore, displayedEvents.length]);

  // Background prefetch when approaching end of current batch
  useEffect(() => {
    // When displayed events reach threshold and we have more from API, prefetch next batch
    const remainingInBuffer = allFetchedEvents.length - displayCount;
    const shouldPrefetch = displayCount >= PREFETCH_THRESHOLD && 
                           remainingInBuffer <= PAGE_SIZE * 2 && 
                           hasMoreFromApi && 
                           !isPrefetchingRef.current &&
                           prefetchedEventsRef.current.length === 0;
    
    if (shouldPrefetch) {
      prefetchNextBatch(apiOffset);
    }
  }, [displayCount, allFetchedEvents.length, hasMoreFromApi, apiOffset, prefetchNextBatch]);

  // Load interested events
  useEffect(() => {
    void fetchFeedHidden(supabase, currentUserId).then(({ savedEventIds, artistIds }) => {
      setInterestedEvents(savedEventIds);
      // Hide already-saved shows on first paint. Newly saved shows are added in
      // handleInterestToggle (after a short delay so the tap lands).
      setEngagedAtLoad(new Set(savedEventIds));
      setExcludedArtists(artistIds);
      setRelationsLoaded(true);
    });
  }, [currentUserId]);

  useEffect(() => {
    if (firstPaintReady) return;
    if (relationsLoaded && !extrasLoading) {
      setFirstPaintReady(true);
      return;
    }
    // Never hold the feed hostage to a slow side request.
    const timer = setTimeout(() => setFirstPaintReady(true), 4000);
    return () => clearTimeout(timer);
  }, [firstPaintReady, relationsLoaded, extrasLoading]);

  // Initial load is now handled in the location fetch effect above

  // Refresh function with visual feedback - always reference the latest filters via refs
  useEffect(() => {
    refreshFnRef.current = async () => {
      if (isRefreshingRef.current) return;
      isRefreshingRef.current = true;
      setIsRefreshing(true);
      setFailed(null);
      const version = listVersionRef.current;
      try {
        // The same recipe as the first load, so friends' and bucket-list shows stay in the feed.
        const result = await fetchFeedForLocations(currentUserId, feedFilters, BATCH_SIZE);
        if (version !== listVersionRef.current) return; // another city was picked meanwhile
        startOver(weaveFriendShows(filterUpcomingFeedItems(result.events)), result.hasMore, BATCH_SIZE);
        rememberArea(feedFilters);
      } catch (error) {
        console.error('Error refreshing feed:', error);
        if (version === listVersionRef.current) setFailed('refresh');
      } finally {
        isRefreshingRef.current = false;
        setIsRefreshing(false);
        setPullDistance(0);
      }
    };
  }, [currentUserId, feedFilters, weaveFriendShows, startOver]);

  const handleRefreshButtonClick = useCallback(() => {
    if (isRefreshingRef.current) return;
    refreshFnRef.current?.();
  }, []);

  // Pull to refresh - only set up once, uses refs to get latest values
  useEffect(() => {
    const feedElement = feedRef.current;
    if (!feedElement) return;

    let touchStartY = 0;
    let currentPullDistance = 0;
    const pullToRefreshThreshold = 80;
    let isAtTop = false;

    const handleTouchStart = (e: TouchEvent) => {
      // Check if we're at the top of the scroll
      isAtTop = feedElement.scrollTop <= 0;
      touchStartY = e.touches[0].clientY;
      currentPullDistance = 0;
      // Clear any previous transition
      feedElement.style.transition = '';
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isAtTop || isRefreshingRef.current) return;
      
      const touchY = e.touches[0].clientY;
      const deltaY = touchY - touchStartY;
      
      // Only activate when scrolled to top and pulling down
      if (feedElement.scrollTop <= 0 && deltaY > 0) {
        e.preventDefault();
        // Apply resistance (pull further = less movement)
        currentPullDistance = Math.min(deltaY * 0.5, 120);
        setPullDistance(currentPullDistance);
        feedElement.style.transform = `translateY(${currentPullDistance}px)`;
      }
    };

    const handleTouchEnd = () => {
      if (!isAtTop) return;
      
      feedElement.style.transition = 'transform 0.3s ease-out';
      feedElement.style.transform = '';
      
      if (currentPullDistance >= pullToRefreshThreshold && !isRefreshingRef.current) {
        refreshFnRef.current?.();
      } else {
        setPullDistance(0);
      }
      currentPullDistance = 0;
      
      // Clear transition after animation
      setTimeout(() => {
        if (feedElement) {
          feedElement.style.transition = '';
        }
      }, 300);
    };

    feedElement.addEventListener('touchstart', handleTouchStart, { passive: true });
    feedElement.addEventListener('touchmove', handleTouchMove, { passive: false });
    feedElement.addEventListener('touchend', handleTouchEnd, { passive: true });
    
    return () => {
      feedElement.removeEventListener('touchstart', handleTouchStart);
      feedElement.removeEventListener('touchmove', handleTouchMove);
      feedElement.removeEventListener('touchend', handleTouchEnd);
    };
  }, []); // Empty deps - only run once, uses refs for latest values

  const findEvent = (eventId: string): UnifiedEventItem | null => {
    return allFetchedEvents.find((e) => e.event_id === eventId) ?? null;
  };

  const handleInterestToggle = async (eventId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    hapticLight();
    const event = findEvent(eventId);
    const isCurrentlyInterested = interestedEvents.has(eventId);
    const newInterestedState = !isCurrentlyInterested;

    // Optimistic: the heart and count change on this frame; rolled back below if the write fails.
    const applyInterest = (on: boolean) => {
      setInterestedEvents(prev => {
        const next = new Set(prev);
        if (on) next.add(eventId);
        else next.delete(eventId);
        return next;
      });
      const updateEvent = (ev: UnifiedEventItem) =>
        ev.event_id === eventId
          ? { ...ev, user_is_interested: on, interested_count: Math.max(0, (ev.interested_count || 0) + (on ? 1 : -1)) }
          : ev;
      setAllFetchedEvents(prev => prev.map(updateEvent));
    };
    applyInterest(newInterestedState);
    setCardNote(null);

    if (event) {
      void import('@/services/interactionTrackingService')
        .then(({ trackInteraction }) =>
          trackInteraction.interest(
            'event',
            eventId,
            newInterestedState,
            { ...getEventMetadata(event), source: 'feed' },
            getEventUuid(event) || undefined
          )
        )
        .catch((err) => console.error('Error tracking interest toggle:', err));
    }

    try {
      const saved = await UserEventService.setEventInterest(currentUserId, eventId, newInterestedState);
      if (saved !== newInterestedState) {
        applyInterest(saved); // 'going' is kept: put the heart back
        return;
      }

      // Interested events leave the feed (they live in saved) so more new shows
      // surface; the short delay lets the user see the tap land.
      if (newInterestedState) {
        setTimeout(() => {
          setEngagedAtLoad(prev => {
            const next = new Set(prev);
            next.add(eventId);
            return next;
          });
          setAllFetchedEvents(prev => prev.filter(ev => ev.event_id !== eventId));
        }, 900);
        // Fresh next time Home opens. Reloading now would throw the reader back to the top.
        void queryClient.invalidateQueries({ queryKey: ['feed', 'home', currentUserId], refetchType: 'none' });
        void supabase.rpc('invalidate_personalized_feed_cache', { p_user_id: currentUserId });
      }

      onInterestToggle?.(eventId, newInterestedState);
    } catch (error) {
      console.error('Error toggling interest:', error);
      applyInterest(isCurrentlyInterested);
      setCardNote({ eventId, text: 'Could not save this show. Please try again.', failed: true });
    }
  };

  const handleJoinEventChat = async (eventId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    hapticLight();
    const event = findEvent(eventId);
    const eventUuid = event ? getEventUuid(event) : null;
    if (!eventUuid) {
      setCardNote({ eventId, text: 'Could not join the chat for this show.', failed: true });
      return;
    }
    try {
      await VerifiedChatService.joinOrOpenVerifiedChat('event', eventUuid, event?.title || 'Event', currentUserId);
      setCardNote({ eventId, text: 'You joined the chat for this show. Find it in Messages.', failed: false });
    } catch (error) {
      console.error('Error joining event chat:', error);
      setCardNote({ eventId, text: 'Could not join the chat for this show. Please try again.', failed: true });
    }
  };

  const getImageUrl = (event: UnifiedEventItem): string =>
    resolveEventCardImageUrl({
      id: event.event_id,
      event_media_url: event.event_media_url,
      images: event.images,
      poster_image_url: event.poster_image_url,
      image_url: event.image_url,
    });

  const threadEntries = useMemo<ThreadEntry[]>(() => {
    const isVisible = (e: UnifiedEventItem) =>
      !engagedAtLoad.has(e.event_id) &&
      !hiddenEventIds?.has(e.event_id) &&
      (e.event_id === hiddenCard?.eventId || !(e.artist_id && excludedArtists.has(e.artist_id)));
    const events = displayedEvents.filter(isVisible);
    const insertAt = insertSectionAfterIndex != null && middleSection != null ? insertSectionAfterIndex : -1;

    // Reviews go after the pinned new shows, spaced naturally, and next to a show by the
    // same artist or at the same venue when one comes up.
    const firstUnpinned = events.findIndex((e) => !e.just_announced);
    const pinnedCount = firstUnpinned < 0 ? events.length : firstUnpinned;
    const match = (review: ThreadNode, event: UnifiedEventItem) =>
      reviewEventMatch(
        { artist_id: review.artistId, venue_id: review.venueId, venue_feedback: review.venueFeedback },
        event
      );
    const placed = planNaturalWeave(events.slice(pinnedCount), reviewNodes ?? [], {
      seed: dailySeed(`${currentUserId}:reviews`),
      ...REVIEW_WEAVE,
      relatesTo: (review, event) => match(review, event) !== null,
    });

    const entries: ThreadEntry[] = [];
    events.forEach((item, i) => {
      if (i === insertAt) entries.push({ kind: 'section', node: middleSection });
      entries.push({ kind: 'event', item });
      const review = i >= pinnedCount ? placed.get(i - pinnedCount) : undefined;
      if (review) entries.push({ kind: 'review', key: review.key, node: review.render(match(review, item)) });
    });
    if (insertAt >= events.length) entries.push({ kind: 'section', node: middleSection });
    return entries;
  }, [displayedEvents, reviewNodes, engagedAtLoad, hiddenEventIds, excludedArtists, hiddenCard, insertSectionAfterIndex, middleSection, currentUserId]);

  const threadEvents = threadEntries.flatMap((e) => (e.kind === 'event' ? [e.item] : []));
  const reviewHighlights = useReviewHighlights(
    threadEvents.flatMap((e) => (e.artist_id ? [e.artist_id] : [])),
    threadEvents.flatMap((e) => (e.venue_id ? [e.venue_id] : []))
  );

  // Artist average + venue average (max one line each, no counts). The venue line only
  // shows on a show at that venue, and only uses venue ratings/feedback.
  const getRatings = (event: UnifiedEventItem): CardRatings | undefined => {
    const artist = event.artist_id ? reviewHighlights.artists.get(event.artist_id) : undefined;
    const venue = event.venue_id ? reviewHighlights.venues.get(event.venue_id) : undefined;
    if (!artist && !venue) return undefined;
    return {
      artist: artist && event.artist_name ? { ...artist, name: event.artist_name } : undefined,
      venue: venue && event.venue_name ? { ...venue, name: event.venue_name } : undefined,
    };
  };

  const handleHideArtist = async (event: UnifiedEventItem) => {
    const artistId = event.artist_id;
    if (!artistId) return;
    const name = event.artist_name || 'this artist';
    const setHidden = (hidden: boolean) =>
      setExcludedArtists((prev) => {
        const next = new Set(prev);
        if (hidden) next.add(artistId);
        else next.delete(artistId);
        return next;
      });

    hapticLight();
    setCardNote(null);
    setHidden(true);
    setHiddenCard({ eventId: event.event_id, artistId, name });
    try {
      await ArtistExclusionService.exclude(currentUserId, artistId);
    } catch (error) {
      console.error('Error excluding artist:', error);
      setHidden(false);
      setHiddenCard(null);
      setCardNote({ eventId: event.event_id, text: `Could not hide ${name}. Please try again.`, failed: true });
    }
  };

  const handleUndoHideArtist = async () => {
    if (!hiddenCard) return;
    const card = hiddenCard;
    setHiddenCard(null);
    setExcludedArtists((prev) => new Set([...prev].filter((id) => id !== card.artistId)));
    try {
      await ArtistExclusionService.restore(currentUserId, card.artistId);
    } catch (error) {
      console.error('Error restoring artist:', error);
      setExcludedArtists((prev) => new Set(prev).add(card.artistId));
      setHiddenCard(card);
      setCardNote({ eventId: card.eventId, text: `Could not bring ${card.name} back. Please try again.`, failed: true });
    }
  };

  if (!firstPaintReady || ((loading || (cachedFeed && !appliedRef.current)) && displayedEvents.length === 0)) {
    return (
      <div className="swift-ui-feed-container">
        <SynthLoadingInline
          text={feedIsError ? 'Having trouble loading — retrying…' : loading && fetchStatus === 'paused' ? 'You are offline. Shows will load when you reconnect.' : 'Loading events...'}
          size="md"
        />
      </div>
    );
  }

  // Never render the "no events" state off the back of a failed fetch — only a
  // genuinely successful, empty response should ever say there's nothing here.
  if (feedIsError && displayedEvents.length === 0) {
    return (
      <div className="swift-ui-feed-container">
        <SynthLoadingInline text="Having trouble loading — retrying…" size="md" />
      </div>
    );
  }

  if (displayedEvents.length === 0 && !hasMore) {
    return (
      <div className="swift-ui-feed-container flex items-center justify-center">
        <div className="text-center py-12 px-4">
          <p className="text-lg font-semibold var(--neutral-900) mb-2">No events found</p>
          <p className="text-sm text-neutral-600">Try adjusting your filters or check back later</p>
        </div>
      </div>
    );
  }

  return (
    <div className="swift-ui-feed-container h-full relative">
      {/* Pull to refresh indicator */}
      <div 
        className="absolute top-0 left-0 right-0 flex justify-center items-center pointer-events-none z-10 transition-opacity duration-200"
        style={{
          height: '60px',
          opacity: pullDistance > 20 || isRefreshing ? 1 : 0,
          transform: `translateY(${Math.min(pullDistance - 60, 0)}px)`,
        }}
      >
        <div className="flex items-center gap-2 px-4 py-2" style={{ borderRadius: '999px', backgroundColor: 'var(--neutral-50)', border: 'var(--border-default)', boxShadow: 'var(--shadow-default)' }}>
          {isRefreshing ? (
            <>
              <SynthLoader size="sm" delayMs={0} />
              <span className="text-sm font-medium text-neutral-700">Refreshing...</span>
            </>
          ) : pullDistance >= 80 ? (
            <>
              <svg className="w-4 h-4 text-pink-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              <span className="text-sm font-medium text-pink-500">Release to refresh</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
              <span className="text-sm font-medium text-neutral-500">Pull down to refresh</span>
            </>
          )}
        </div>
      </div>
      
      <div
        className="swift-ui-feed h-full"
        ref={feedRef}
        style={{
          paddingTop: '12px',
          paddingBottom: '80px', // Extra padding for load more button
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {failed === 'refresh' && <p role="alert" className={FAILED_LINE}>Could not refresh your feed. These are your last shows.</p>}
        <div className="home-thread">
          <div className="home-thread__list">
          {threadEntries.map((entry, index) => {
            if (entry.kind === 'section') {
              return (
                <div key="thread-section" className="thread-item" data-variant="section" data-reason="friend_interested">
                  <span className="thread-item__node" aria-hidden="true" />
                  {entry.node}
                </div>
              );
            }
            if (entry.kind === 'review') {
              return (
                <div key={`review-${entry.key}`} className="thread-item" data-reason="review">
                  <span className="thread-item__node" aria-hidden="true" />
                  <div className="thread-review">{entry.node}</div>
                </div>
              );
            }
            const event = entry.item;
            const note = cardNote?.eventId === event.event_id ? (
              <p role={cardNote.failed ? 'alert' : 'status'} className="px-1 pt-2 text-sm font-medium" style={{ color: cardNote.failed ? 'var(--status-error-500)' : 'var(--neutral-600)' }}>
                {cardNote.text}
              </p>
            ) : null;
            if (event.event_id === hiddenCard?.eventId) {
              return (
                <div key={`hidden-${event.event_id}`} className="thread-item" data-reason={event.reason}>
                  <span className="thread-item__node" aria-hidden="true" />
                  <div role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--neutral-100)] px-4 py-3 text-sm text-[var(--neutral-600)]">
                    <span>{hiddenCard.name} is hidden from your feed.</span>
                    <button type="button" className="min-h-[44px] shrink-0 px-2 font-semibold text-[var(--neutral-900)] underline" onClick={() => void handleUndoHideArtist()}>
                      Undo
                    </button>
                  </div>
                  {note}
                </div>
              );
            }
            const imageUrl = getImageUrl(event);
            const isInterested = interestedEvents.has(event.event_id) || event.user_is_interested || false;
            const interestedCount = event.interested_count || 0;
            const friendsInterestedCount = event.friends_interested_count || 0;
            const isPick5 = event.reason === 'pick5' || !!findPick5Band(event.artist_name);
            return (
                <div
                  key={`${event.event_id}-${event.reason}`}
                  className="thread-item"
                  data-reason={event.reason}
                  data-pick5={isPick5 || undefined}
                  ref={(el) => attachObserver(el, event.event_id)}
                  style={{ animationDelay: `${Math.min(index, 4) * 60}ms` }}
                >
                  <span className="thread-item__node" aria-hidden="true" />
                  <ThreadEventCard
                    event={{
                      id: event.event_id,
                      title: event.title,
                      artist_name: event.artist_name,
                      venue_name: event.venue_name,
                      event_date: event.event_date,
                      venue_city: event.venue_city,
                      venue_state: event.venue_state,
                      image_url: imageUrl,
                      poster_image_url: event.poster_image_url,
                      ticket_urls: event.ticket_urls,
                    }}
                    reason={event.reason}
                    reasonLabel={event.reasonLabel}
                    interestedCount={interestedCount}
                    friendsInterestedCount={friendsInterestedCount}
                    distanceLabel={formatDistance(event.distance_miles)}
                    isInterested={isInterested}
                    ratings={getRatings(event)}
                    onInterestClick={(e) => handleInterestToggle(event.event_id, e)}
                    onShareClick={(e) => onShareClick?.(event, e)}
                    onJoinChatClick={(e) => handleJoinEventChat(event.event_id, e)}
                    onHideArtist={event.artist_id ? () => void handleHideArtist(event) : undefined}
                    onClick={() => {
                      if (event.reasonLabel === JUST_ANNOUNCED_LABEL) {
                        logJustAnnounced(supabase, event.event_id, 'open', Boolean(event.is_fan), 'web');
                      }
                      onEventClick?.(event.event_id);
                    }}
                  />
                  {note}
                </div>
            );
          })}
          </div>
        </div>
        
        {/* Load More Button - SwiftUI Glassmorphism Style with Synth Pink */}
        {/* Always show the button - users can try to load more even if we think we're done */}
        {failed && (
          <p role={failed === 'more' ? 'alert' : undefined} className={`${FAILED_LINE} pt-6`}>
            {failed === 'more' ? 'Could not load more shows. Please try again.' : 'Could not refresh. Please try again.'}
          </p>
        )}
        <div className="flex justify-center py-6 px-4">
          <Button
            type="button"
            variant="default"
            className="px-8 py-3 rounded-2xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-transform duration-150 active:scale-[0.97]"
            disabled={hasMore ? loadingMore : isRefreshing}
            onClick={hasMore ? loadMore : handleRefreshButtonClick}
          >
            {hasMore ? (
              loadingMore ? (
                <>
                  <SynthLoader size="sm" delayMs={0} />
                  <span>Loading...</span>
                </>
              ) : (
                <>
                  <span className="text-inherit">Load More</span>
                  <svg
                    className="w-4 h-4 text-inherit"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </>
              )
            ) : isRefreshing ? (
              <>
                <SynthLoader size="sm" delayMs={0} />
                <span>Refreshing...</span>
              </>
            ) : (
              <>
                <span>Refresh Feed</span>
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};

