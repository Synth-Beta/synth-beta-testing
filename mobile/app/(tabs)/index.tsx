import {
  appendFeedPage,
  type FeedArea,
  FRIEND_EVENT_WEAVE,
  isSameFeedArea,
  weaveBucketListIntoFeed,
  withDeadline,
  boostEventsByArtistAffinity,
  getUserArtistAffinity,
  BUCKET_LIST_TOP_LIMIT,
  JUST_ANNOUNCED_LABEL,
  logJustAnnounced,
  planNaturalWeave,
  dailySeed,
  reviewEventMatch,
  type ReviewMatch,
  fetchReviewHighlights,
  EMPTY_REVIEW_HIGHLIGHTS,
  type ReviewHighlights,
  fetchFeedHidden,
  isHiddenFromFeed,
  NOTHING_HIDDEN,
  type FeedHidden,
} from '@synth/shared';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { StyleSheet, View, RefreshControl, Platform, Pressable, Text, ActivityIndicator } from 'react-native';
import { Search } from 'lucide-react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTabNavigation } from '../../lib/useTabNavigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import type { EventArg } from '@react-navigation/native';
import { useTour } from '../../lib/tourProgress';
import { isEventPast } from '../../src/utils/eventStatusUtils';
import { FeedHeader } from '../../src/components/Feed/FeedHeader';
import { EventCard, type CardRatingLine } from '../../src/components/Feed/EventCard';
import { ThreadReviewCard } from '../../src/components/Feed/ThreadReviewCard';
import { LocationPill } from '../../src/components/discover/LocationPill';
import { ArtistExclusionService } from '../../src/services/artistExclusionService';
import { SynthText } from '../../src/components/SynthText';
import { showToast } from '../../src/components/Toast';
import { FriendSuggestionsRail } from '../../src/components/Feed/FriendSuggestionsRail';
import { CollapsedRailChip } from '../../src/components/Feed/CollapsedRailChip';
import { FeedListSkeleton } from '../../src/components/skeletons/FeedListSkeleton';
import {
  FriendSuggestion,
  HomeFeedService,
  NetworkReview,
  UnifiedPersonalizedEvent,
} from '../../src/services/homeFeedService';
import { NotificationService } from '../../src/services/notificationService';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { supabase } from '../../src/integrations/supabase/client';
import { EventService } from '../../src/services/eventService';
import { bottomSafeContentPadding } from '../../src/components/navigation/SynthTabBar';
import { useInterested } from '../../src/contexts/InterestedContext';
import { useBrowseLocation } from '../../src/contexts/BrowseLocationContext';
import { resolveFeedImageUri } from '../../src/utils/eventImages';
import { isEventUpcomingForFeed } from '../../src/utils/localYmd';

type ListItem =
  | { kind: 'event'; data: UnifiedPersonalizedEvent }
  | { kind: 'review'; data: NetworkReview; match: ReviewMatch | null };

// Same spacing as web UnifiedEventsFeed.
const REVIEW_WEAVE = { firstAt: 4, minGap: 5, maxGap: 9 };

// Module-level: FlashList can't change viewabilityConfig after mount.
/** Longest the shows wait for friends' reviews, bucket-list shows and streaming taste. */
const FEED_EXTRAS_WAIT_MS = 4000;
const JUST_ANNOUNCED_VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 500 };
/** Must match the size of the first load in fetchFeed. */
const FEED_PAGE_SIZE = 50;
export default function FeedScreen() {
  const router = useRouter();
  const navigation = useTabNavigation();
  const insets = useSafeAreaInsets();
  const [events, setEvents] = useState<UnifiedPersonalizedEvent[]>([]);
  const [reviews, setReviews] = useState<NetworkReview[]>([]);
  const [notificationCount, setNotificationCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState(false);
  const [friendSuggestions, setFriendSuggestions] = useState<FriendSuggestion[]>([]);
  const [bucketListEvents, setBucketListEvents] = useState<UnifiedPersonalizedEvent[]>([]);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [highlights, setHighlights] = useState<ReviewHighlights>(EMPTY_REVIEW_HIGHLIGHTS);
  const retryAttemptRef = useRef(0);
  const fetchSeqRef = useRef(0);
  /** The newest fetch that reached the screen; more pages are only added to that one. */
  const loadedSeqRef = useRef(0);
  /** A short first page means there is nothing more to ask for. */
  const firstPageFullRef = useRef(false);
  const pagingRef = useRef({ seq: 0, offset: FEED_PAGE_SIZE, done: false, busy: false });
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [hidden, setHidden] = useState<FeedHidden | null>(null);
  const hiddenForRef = useRef<string | null>(null);
  /** Where the shows on screen are from; null when that was "anywhere" or nothing has loaded. */
  const shownAreaRef = useRef<FeedArea | null>(null);
  const [changingArea, setChangingArea] = useState(false);
  /** Friends' shows still waiting for room further down. */
  const friendShowsRef = useRef<UnifiedPersonalizedEvent[]>([]);
  const { seedFromFeed } = useInterested();
  const { coords: browseCoords, radiusMiles: browseRadiusMiles, loading: browseLoading } = useBrowseLocation();
  const locationReady = browseCoords != null || !browseLoading;

  // Save the browse location server-side so "just announced" alerts match the area the
  // user actually browses. Rounded to ~1km: enough for a radius match, avoids storing
  // exact GPS, and stops GPS jitter from triggering a write on every render.
  const browseLat = browseCoords ? Math.round(browseCoords.latitude * 100) / 100 : null;
  const browseLng = browseCoords ? Math.round(browseCoords.longitude * 100) / 100 : null;
  useEffect(() => {
    if (!viewerUserId || browseLat == null || browseLng == null) return;
    supabase
      .rpc('set_browse_location', {
        p_latitude: browseLat,
        p_longitude: browseLng,
        p_radius_miles: Math.round(browseRadiusMiles),
      })
      .then(({ error }) => {
        if (error) console.warn('[home] set_browse_location failed', error.message);
      });
  }, [viewerUserId, browseLat, browseLng, browseRadiusMiles]);

  // Bucket-list shows are woven into the ranked feed rather than shown on their own rail,
  // matching web. Ones the ranker already returned keep its ordering and its enriched copy;
  // only the ones it missed get injected, spaced out. Shared helper so both platforms
  // order the feed identically.
  //
  // One thread like web: reviews go after the pinned new shows, spaced naturally, and next
  // to a show by the same artist or at the same venue when one comes up.
  const listData: ListItem[] = useMemo(() => {
    const shown = (e: UnifiedPersonalizedEvent) => !isHiddenFromFeed(hidden ?? NOTHING_HIDDEN, e.id, e.artist_id);
    const woven = weaveBucketListIntoFeed(
      events.filter(shown),
      bucketListEvents.filter(shown),
      e => e.id,
      4,
      viewerUserId ? dailySeed(`${viewerUserId}:bucket`) : undefined
    );
    const firstUnpinned = woven.findIndex(e => !e.just_announced);
    const pinnedCount = firstUnpinned < 0 ? woven.length : firstUnpinned;
    const placed = planNaturalWeave(woven.slice(pinnedCount), reviews, {
      seed: dailySeed(`${viewerUserId ?? 'anon'}:reviews`),
      ...REVIEW_WEAVE,
      relatesTo: (review, event) => reviewEventMatch(review, event) !== null,
    });
    const items: ListItem[] = [];
    woven.forEach((data, i) => {
      items.push({ kind: 'event', data });
      const review = i >= pinnedCount ? placed.get(i - pinnedCount) : undefined;
      if (review) items.push({ kind: 'review', data: review, match: reviewEventMatch(review, data) });
    });
    return items;
  }, [events, bucketListEvents, reviews, viewerUserId, hidden]);

  // Artist / venue average rating lines under each show (shared rules with web).
  const highlightKey = events.map(e => e.id).join(',');
  useEffect(() => {
    let cancelled = false;
    const artistIds = events.flatMap(e => (e.artist_id ? [String(e.artist_id)] : []));
    const venueIds = events.flatMap(e => (e.venue_id ? [String(e.venue_id)] : []));
    void fetchReviewHighlights(supabase, artistIds, venueIds).then(h => {
      if (!cancelled) setHighlights(h);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightKey]);

  const getRatings = (e: UnifiedPersonalizedEvent): { artist?: CardRatingLine; venue?: CardRatingLine } | undefined => {
    const artist = e.artist_id ? highlights.artists.get(String(e.artist_id)) : undefined;
    const venue = e.venue_id ? highlights.venues.get(String(e.venue_id)) : undefined;
    if (!artist && !venue) return undefined;
    return {
      artist: artist && e.artist_name ? { ...artist, name: e.artist_name } : undefined,
      venue: venue && e.venue_name ? { ...venue, name: e.venue_name } : undefined,
    };
  };

  const hideArtist = useCallback(
    (artistId: string, artistName?: string) => {
      if (!viewerUserId) return;
      const name = artistName?.trim() || 'this artist';
      const mark = (hide: boolean) =>
        setHidden(prev => {
          const artistIds = new Set(prev?.artistIds);
          if (hide) artistIds.add(artistId);
          else artistIds.delete(artistId);
          return { ...(prev ?? NOTHING_HIDDEN), artistIds };
        });
      const undo = () => {
        mark(false);
        ArtistExclusionService.restore(viewerUserId, artistId).catch(err => {
          console.warn('[home] restore artist failed', err);
          mark(true);
          showToast('Check your connection and try again.', { title: `Could not bring ${name} back` });
        });
      };
      mark(true);
      ArtistExclusionService.exclude(viewerUserId, artistId)
        .then(() => showToast('Their shows are hidden from your feed.', { title: `${name} hidden`, action: { label: 'Undo', onPress: undo } }))
        .catch(err => {
          console.warn('[home] hide artist failed', err);
          mark(false);
          showToast('Check your connection and try again.', { title: `Could not hide ${name}` });
        });
    },
    [viewerUserId]
  );

  // Impressions for the 10-day just-announced test (just_announced_feed_report): once per
  // card per screen mount. Stable ref - FlashList ignores a changed callback.
  const loggedJustAnnouncedRef = useRef<Set<string>>(new Set());
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ item: ListItem }> }) => {
      for (const { item } of viewableItems) {
        if (item?.kind !== 'event' || item.data.feedLabel !== JUST_ANNOUNCED_LABEL) continue;
        if (loggedJustAnnouncedRef.current.has(item.data.id)) continue;
        loggedJustAnnouncedRef.current.add(item.data.id);
        logJustAnnounced(supabase, item.data.id, 'impression', Boolean(item.data.is_fan), Platform.OS === 'ios' ? 'ios' : 'android');
      }
    }
  ).current;

  const fetchFeed = useCallback(async () => {
    // Only the newest fetch may write: a slow no-location load must not replace the local feed.
    const seq = ++fetchSeqRef.current;
    const isStale = () => seq !== fetchSeqRef.current;
    const area = browseCoords ? { ...browseCoords, radiusMiles: browseRadiusMiles } : null;
    // Another city: never leave the old city's shows up under the new name.
    if (shownAreaRef.current && !isSameFeedArea(shownAreaRef.current, area)) {
      shownAreaRef.current = null;
      setEvents([]);
      setBucketListEvents([]);
      setMoreState('idle');
      setChangingArea(true);
    }
    try {
      // Use getSession() (local storage, no network) so the feed loads even on
      // spotty first-launch connectivity. getUser() validates the JWT remotely
      // and returns null on any hiccup, causing an empty feed that refresh can't fix.
      // Location comes from the shared BrowseLocationContext (GPS by default,
      // or whatever the user picked in Discover) rather than a fresh GPS call
      // here, so Home and Discover always agree on "where am I browsing".
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      // A failed token refresh (slow network) is an error, not "signed out": throw so
      // the catch below keeps the last-loaded feed instead of wiping it.
      if (sessionError) throw sessionError;
      if (isStale()) return;
      const loc = browseCoords;
      const user = session?.user ?? null;
      if (!user) {
        setViewerUserId(null);
        setEvents([]);
        setReviews([]);
        setFriendSuggestions([]);
        setBucketListEvents([]);
        return;
      }
      setViewerUserId(user.id);

      // Friend suggestions rail / main feed content are all independent
      // of each other — run them together so total load time is the slowest request.
      const suggestionsPromise = HomeFeedService.getFriendSuggestionsForRail(user.id, 20);
      const bucketListEventsPromise = HomeFeedService.getBucketListEvents(
        user.id,
        BUCKET_LIST_TOP_LIMIT,
        loc ? { lat: loc.latitude, lng: loc.longitude, radiusMiles: browseRadiusMiles } : undefined
      );
      // Web has boosted the feed by streamed/reviewed artists since the affinity service
      // was added; mobile never did, which is most of why the two home feeds ranked
      // differently for the same account. Never rejects (it swallows its own errors).
      const affinityPromise = getUserArtistAffinity(supabase, user.id);

      {
        // Doesn't reorder the feed, so the shows never wait for it.
        void suggestionsPromise.then((list) => { if (!isStale()) setFriendSuggestions(list); });

        // These do reorder it, so wait for them, but never hold the shows hostage to a slow
        // one (web has the same limit). null keeps what is already on screen.
        const extra = <T,>(work: Promise<T>) => withDeadline<T | null>(work, FEED_EXTRAS_WAIT_MS, null);
        const [bucketEvents, affinity, unified, friendEvents, networkReviews] = await Promise.all([
          extra(bucketListEventsPromise),
          extra(affinityPromise),
          HomeFeedService.getUnifiedPersonalizedEvents(
            user.id, 50, loc?.latitude ?? null, loc?.longitude ?? null, browseRadiusMiles
          ),
          extra(HomeFeedService.getNetworkEvents(user.id, 20)),
          extra(HomeFeedService.getNetworkReviews(user.id, 20)),
        ]);
        if (isStale()) return;
        if (bucketEvents) setBucketListEvents(bucketEvents);
        if (networkReviews) setReviews(networkReviews);

        // Artists the user actually streams or has reviewed move to the front, keeping the
        // RPC's order within each group. New shows from the user's own artists (pinned by
        // get_personalized_feed_v5, context.just_announced) stay on top of that.
        const boosted = affinity ? boostEventsByArtistAffinity(unified, affinity) : unified;
        const ranked = [
          ...boosted.filter(e => e.just_announced),
          ...boosted.filter(e => !e.just_announced),
        ];

        // Convert friend network events → UnifiedPersonalizedEvent with FRIENDS label
        const friendEventIds = new Set(ranked.map(e => e.id));
        const friendsAsUnified: UnifiedPersonalizedEvent[] = (friendEvents ?? [])
          .filter(ne => !friendEventIds.has(ne.id)) // deduplicate
          .map(ne => ({
            id: ne.id,
            title: ne.title,
            artist_name: ne.artist_name,
            venue_name: ne.venue_name,
            venue_city: ne.venue_city,
            venue_state: ne.venue_state,
            event_date: ne.event_date,
            image_url: resolveFeedImageUri(ne.image_url) ?? undefined,
            feedLabel: 'FRIENDS' as const,
            interested_count: ne.interested_count ?? 0,
            user_is_interested: false,
            ticket_url: undefined,
            artist_id: ne.artist_id,
            venue_id: undefined,
            friends_interested: ne.friends_all ?? [],
          }));

        // Friend events: natural spacing after the pinned shows (same helper + ranges as web).
        const pinnedCount = ranked.filter(e => e.just_announced).length;
        const rest = ranked.slice(pinnedCount);
        // Ranked shows already had their images filled in by the service.
        const friendShows = await HomeFeedService.enrichUnifiedEventsWithArtistImages(friendsAsUnified);
        if (isStale()) return;
        const placed = planNaturalWeave(rest, friendShows, {
          seed: dailySeed(`${user.id}:friend-events`),
          ...FRIEND_EVENT_WEAVE,
        });
        const merged: UnifiedPersonalizedEvent[] = ranked.slice(0, pinnedCount);
        rest.forEach((e, i) => {
          merged.push(e);
          const extra = placed.get(i);
          if (extra) merged.push(extra);
        });

        const upcomingOnly = merged.filter((e) => isEventUpcomingForFeed(e.event_date));
        setEvents(upcomingOnly);
        seedFromFeed(upcomingOnly);
        shownAreaRef.current = area;
        friendShowsRef.current = friendShows.filter((e) => isEventUpcomingForFeed(e.event_date));
        firstPageFullRef.current = unified.length >= FEED_PAGE_SIZE;
      }
      setFeedError(false);
      retryAttemptRef.current = 0;
      loadedSeqRef.current = seq;
    } catch (error) {
      if (isStale()) return;
      // Deliberately NOT clearing events/reviews/viewerUserId here:
      // a transient backend failure (e.g. an RPC timeout) must never present as
      // "no events" by wiping out whatever was last successfully loaded. Only
      // the "no session" branch above clears those, since that's a real reason
      // to show nothing. See the feed_v5 RPC-500 hotfix history for why this
      // distinction matters.
      console.error('Error fetching feed:', error);
      setFeedError(true);
    } finally {
      if (!isStale()) {
        setRefreshing(false);
        setFeedLoading(false);
        setChangingArea(false);
      }
    }
    // browseCoords in deps: refetch whenever the active browse location
    // changes (picked in Discover, or reset back to live GPS) - this is
    // what makes Home actually reflect a manually chosen location.
  }, [browseCoords?.latitude, browseCoords?.longitude, browseRadiusMiles]);

  // Give location a moment to resolve so the first load is local, but never hold the feed
  // behind an unanswered permission prompt.
  useEffect(() => {
    if (locationReady) {
      void fetchFeed();
      return;
    }
    const timer = setTimeout(() => void fetchFeed(), 3000);
    return () => clearTimeout(timer);
  }, [fetchFeed, locationReady]);

  // Saved shows and hidden artists: once per person, again on every refresh.
  useEffect(() => {
    if (!viewerUserId) {
      hiddenForRef.current = null;
      setHidden(null);
      return;
    }
    if (hiddenForRef.current === viewerUserId && !refreshing) return;
    hiddenForRef.current = viewerUserId;
    void fetchFeedHidden(supabase, viewerUserId).then(h => {
      if (hiddenForRef.current === viewerUserId) setHidden(h);
    });
    // Never hold the feed for a slow lookup.
    const timer = setTimeout(() => setHidden(h => h ?? NOTHING_HIDDEN), 4000);
    return () => clearTimeout(timer);
  }, [viewerUserId, refreshing]);

  const loadMore = useCallback(async () => {
    const seq = loadedSeqRef.current;
    if (!viewerUserId || seq === 0 || seq !== fetchSeqRef.current) return;
    if (pagingRef.current.seq !== seq) pagingRef.current = { seq, offset: FEED_PAGE_SIZE, done: !firstPageFullRef.current, busy: false };
    const paging = pagingRef.current;
    if (paging.done || paging.busy) return;
    paging.busy = true;
    setMoreState('loading');
    try {
      const { events: next, done } = await HomeFeedService.getMorePersonalizedEvents(
        viewerUserId, paging.offset, FEED_PAGE_SIZE, browseCoords?.latitude ?? null, browseCoords?.longitude ?? null, browseRadiusMiles
      );
      paging.offset += FEED_PAGE_SIZE;
      paging.done = done;
      if (seq !== fetchSeqRef.current) return;
      setEvents(list =>
        appendFeedPage(list, next, friendShowsRef.current, e => e.id, dailySeed(`${viewerUserId}:friend-events:${list.length}`))
      );
      setMoreState('idle');
    } catch (error) {
      console.warn('[home] more shows failed', error);
      if (seq === fetchSeqRef.current) setMoreState('failed');
    } finally {
      paging.busy = false;
    }
  }, [viewerUserId, browseCoords?.latitude, browseCoords?.longitude, browseRadiusMiles]);

  // A fresh feed starts paging again from the top.
  useEffect(() => {
    if (feedLoading || refreshing) setMoreState('idle');
  }, [feedLoading, refreshing]);

  const refreshNotificationBadge = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    if (!user) {
      setNotificationCount(0);
      return;
    }
    const unread = await NotificationService.getUnreadCount(user.id);
    setNotificationCount(unread);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshNotificationBadge();
    }, [refreshNotificationBadge])
  );

  // Auto-retry with backoff while we still have nothing to show. Covers two
  // cases: (1) GPS cold-start / RPC warm-up where the first call succeeds but
  // returns 0 results, and (2) a real backend failure (feedError) — in both
  // cases we keep trying quietly rather than ever settling on a dead-end empty
  // state after a single attempt. Capped at 6 attempts (~65s total) so a
  // genuinely persistent outage doesn't retry forever in the background.
  useEffect(() => {
    if (feedLoading || refreshing || changingArea) return; // still loading or user-triggered refresh in progress
    const isEmpty = events.length === 0;
    if (!isEmpty) {
      retryAttemptRef.current = 0; // reset once we have data
      return;
    }
    if (retryAttemptRef.current >= 6) return; // give up retrying automatically; pull-to-refresh still works
    const attempt = retryAttemptRef.current;
    const delayMs = Math.min(4000 * Math.pow(1.6, attempt), 20000);
    const t = setTimeout(() => {
      retryAttemptRef.current += 1;
      void fetchFeed();
    }, delayMs);
    return () => clearTimeout(t);
  }, [feedLoading, refreshing, changingArea, events.length, fetchFeed]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchFeed();
    void refreshNotificationBadge();
  }, [fetchFeed, refreshNotificationBadge]);

  // App tutorial: the first show is the one it spotlights; bring it into view for those steps.
  const listRef = useRef<FlashListRef<ListItem>>(null);

  // Home tab tap: scroll to top and refresh (same as web bottom-nav home).
  useEffect(() => {
    const onTabPress = (_e: EventArg<'tabPress', true>) => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      onRefresh();
    };
    const unsub = navigation.addListener('tabPress', onTabPress);
    return unsub;
  }, [navigation, onRefresh]);

  const tourStep = useTour()?.step;
  // The "save" step needs an I'm-interested button: past cards show Write review instead, and an
  // already-saved card would un-save on tap. Fall back to the first event so "feed" still has a card.
  const tourCardIndex = useMemo(() => {
    const saveable = listData.findIndex(
      (i) =>
        i.kind === 'event' &&
        !(i.data.event_date && isEventPast(i.data.event_date)) &&
        !i.data.user_is_interested
    );
    return saveable >= 0 ? saveable : listData.findIndex((i) => i.kind === 'event');
  }, [listData]);
  useEffect(() => {
    if ((tourStep === 'feed' || tourStep === 'save') && tourCardIndex >= 0) {
      void listRef.current?.scrollToIndex({ index: tourCardIndex, animated: true });
    }
  }, [tourStep, tourCardIndex]);

  // Interested events leave Home (they live in Saved) so the feed keeps showing new
  // shows. The short delay lets the user see the tap land. Not during the tutorial,
  // whose "save" step points at this card.
  const hideInterestedEvent = useCallback(
    (eventId: string) => {
      if (tourStep) return;
      setTimeout(() => {
        setHidden(prev => ({ ...(prev ?? NOTHING_HIDDEN), savedEventIds: new Set(prev?.savedEventIds).add(eventId) }));
      }, 900);
    },
    [tourStep]
  );

  const renderItem = ({ item, index }: { item: ListItem; index: number }) => {
    if (item.kind === 'review') {
      return (
        <ThreadReviewCard
          review={item.data}
          match={item.match}
          currentUserId={viewerUserId}
          onPress={() => router.push(`/review/${item.data.id}`)}
        />
      );
    }

    return (
      <EventCard
        id={item.data.id}
        title={item.data.title}
        artist_name={item.data.artist_name}
        venue_name={item.data.venue_name}
        venue_city={item.data.venue_city}
        venue_state={item.data.venue_state}
        event_date={item.data.event_date}
        image_url={item.data.image_url}
        cornerLabel={item.data.feedLabel}
        initialInterested={Boolean(item.data.user_is_interested)}
        interested_count={item.data.interested_count}
        ticket_url={item.data.ticket_url}
        artist_id={item.data.artist_id}
        venue_id={item.data.venue_id}
        currentUserId={viewerUserId}
        friendsInterested={item.data.friends_interested}
        ratings={getRatings(item.data)}
        onHideArtist={item.data.artist_id ? () => hideArtist(String(item.data.artist_id), item.data.artist_name) : undefined}
        onInterested={() => hideInterestedEvent(String(item.data.id))}
        tourTarget={index === tourCardIndex}
        onPress={() => {
          if (item.data.feedLabel === JUST_ANNOUNCED_LABEL) {
            logJustAnnounced(supabase, item.data.id, 'open', Boolean(item.data.is_fan), Platform.OS === 'ios' ? 'ios' : 'android');
          }
          void EventService.toEventRouteId(item.data.id).then((rid) => {
            router.push(`/event/${rid}` as any);
          });
        }}
      />
    );
  };

  // Only claim "no events/reviews" when the last fetch actually succeeded with
  // zero results. If it failed, say so and keep retrying instead — a backend
  // hiccup must never present as "there's nothing here".
  const emptyMessage = feedError
    ? (retryAttemptRef.current >= 6 ? 'Having trouble loading. Pull to refresh.' : 'Having trouble loading. Retrying…')
    : 'No events yet. Pull to refresh.';

  // Friends rail folds into a header chip once scrolled past; flips state only when crossing the line.
  const railBottomRef = useRef(0);
  const [railChipShown, setRailChipShown] = useState(false);
  const onFeedScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const past = railBottomRef.current > 0 && e.nativeEvent.contentOffset.y > railBottomRef.current;
    setRailChipShown((prev) => (prev === past ? prev : past));
  }, []);

  // With nothing on screen the empty message says it instead.
  const refreshFailed = feedError && !refreshing && events.length > 0;
  const listHeader = useMemo(
    () => (
      <>
        {/* Search + location live on Home now (Community replaced Discover), like web. */}
        <View style={styles.searchWrap}>
          <Pressable
            style={styles.searchBar}
            onPress={() => router.push('/(tabs)/search')}
            accessibilityRole="search"
            accessibilityLabel="Search artists, venues, people and events"
          >
            <Search size={20} color={SynthTokens.colors.neutral400} />
            <Text style={styles.searchPlaceholder}>Try "Radiohead"</Text>
          </Pressable>
          <LocationPill />
        </View>
        {friendSuggestions.length > 0 ? (
          <View onLayout={(e) => { railBottomRef.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height; }}>
            <FriendSuggestionsRail suggestions={friendSuggestions} />
          </View>
        ) : null}
        {refreshFailed ? (
          <Pressable onPress={onRefresh} accessibilityRole="button" style={styles.more}>
            <Text style={styles.moreText}>Could not refresh your feed. Try again</Text>
          </Pressable>
        ) : null}
      </>
    ),
    [friendSuggestions, router, refreshFailed, onRefresh]
  );

  return (
    <View style={styles.container}>
      <FeedHeader
        notificationsCount={notificationCount}
        onMenuPress={() => router.push('/app-menu')}
      />

      {feedLoading || (viewerUserId && !hidden) ? (
        <View style={styles.skeletonWrap}>
          <FeedListSkeleton />
        </View>
      ) : (
        <View style={styles.feedWrap}>
        <CollapsedRailChip
          visible={railChipShown && friendSuggestions.length > 0}
          suggestions={friendSuggestions}
          onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
        />
        <FlashList
          ref={listRef}
          onScroll={onFeedScroll}
          scrollEventThrottle={32}
          data={listData}
          renderItem={renderItem}
          extraData={highlights}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={JUST_ANNOUNCED_VIEWABILITY}
          keyExtractor={item =>
            item.kind === 'event' ? `ev-${item.data.id}` : `rv-${item.data.id}`
          }
          ListHeaderComponent={listHeader}
          onEndReached={() => { if (moreState !== 'failed') void loadMore(); }}
          onEndReachedThreshold={1}
          ListFooterComponent={
            moreState === 'loading' ? (
              <ActivityIndicator style={styles.more} color={SynthTokens.colors.brandPink500} accessibilityLabel="Loading more shows" />
            ) : moreState === 'failed' ? (
              <Pressable onPress={() => void loadMore()} accessibilityRole="button" style={styles.more}>
                <Text style={styles.moreText}>Could not load more shows. Try again</Text>
              </Pressable>
            ) : null
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: bottomSafeContentPadding(insets.bottom) },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={SynthTokens.colors.brandPink500}
            />
          }
          ListEmptyComponent={changingArea ? <FeedListSkeleton /> : (
            <View style={styles.empty}>
              <SynthText variant="meta" color="secondary">
                {emptyMessage}
              </SynthText>
            </View>
          )}
        />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: SynthTokens.colors.neutral50,
  },
  skeletonWrap: {
    flex: 1,
  },
  feedWrap: { flex: 1 },
  listContent: {
    paddingTop: SynthTokens.spacing.sm,
  },
  searchWrap: {
    paddingHorizontal: SynthTokens.spacing.screenMarginX,
    marginBottom: SynthTokens.spacing.md,
    gap: 8,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  searchPlaceholder: {
    fontSize: 16,
    color: SynthTokens.colors.neutral400,
  },
  more: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 15, fontWeight: '600', color: SynthTokens.colors.neutral900 },
  empty: {
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
});
