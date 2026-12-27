import React, { useState, useEffect, useRef } from 'react';
import { Star, Music, Share2, ChevronLeft } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { ArtistFollowButton } from '@/components/artists/ArtistFollowButton';
import { EventDateRow } from '@/components/events/EventDateRow';
import type { ReviewWithEngagement } from '@/services/reviewService';
import { ReviewDetailView } from '@/components/reviews/ReviewDetailView';
import { JamBaseAttribution } from '@/components/attribution';
import { ClickableImage } from '@/components/modals/FullScreenImageModal';
import { ShareService } from '@/services/shareService';
import { UniversalShareModal } from '@/components/share/UniversalShareModal';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useModalHeaderTitle } from '@/hooks/useModalHeaderTitle';
import { useDetailModalLayout, DETAIL_MODAL_Z } from '@/hooks/useDetailModalLayout';
import { isEventUpcomingLocalDay, localStartOfTodayIso } from '@/utils/localYmd';
import { sortEventsNearestFirst, spotifyArtistUrl, asOpenerReviewRow, openedForLabel, type LatLng } from '@synth/shared';
import { getViewerLocationQuiet } from '@/lib/viewerLocation';
import {
  iosModalBackdrop,
  iosHeader,
  iosIconButton,
  textStyles,
  animations,
} from '@/styles/glassmorphism';

interface ArtistDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  artistId: string;
  artistName: string;
  currentUserId: string;
  /** When provided, clicking an event card navigates to the event page/details. When omitted, dispatches 'open-event-details' for global handling (e.g. MainApp). */
  onEventClick?: (eventId: string) => void;
}

const INITIAL_UPCOMING_COUNT = 5;
const INITIAL_PAST_COUNT = 3;
const LOAD_MORE_COUNT = 10;
const UPCOMING_PAGE_SIZE = 1000;
const PAST_EVENTS_LIMIT = 200;

async function fetchUpcomingEventPages(artistId: string, offset: number): Promise<any[]> {
  const rows: any[] = [];
  let from = offset;
  const todayStart = localStartOfTodayIso();
  while (true) {
    const { data, error } = await supabase
      .from('events')
      .select('*, venues:venue_id(name, latitude, longitude)')
      .eq('artist_id', artistId)
      .gte('event_date', todayStart)
      .order('event_date', { ascending: true })
      .range(from, from + UPCOMING_PAGE_SIZE - 1);
    if (error || !data?.length) break;
    rows.push(...data);
    if (data.length < UPCOMING_PAGE_SIZE) break;
    from += UPCOMING_PAGE_SIZE;
  }
  return rows;
}

/** Remounts per artist, so one artist's photo, rating or late answer never shows on another's page. */
export const ArtistDetailModal: React.FC<ArtistDetailModalProps> = (props) =>
  props.isOpen ? <ArtistDetailPage key={props.artistId} {...props} /> : null;

const ArtistDetailPage: React.FC<ArtistDetailModalProps> = ({
  isOpen,
  onClose,
  artistId,
  artistName,
  currentUserId,
  onEventClick,
}) => {
  const [artistImage, setArtistImage] = useState<string | null>(null);
  const [spotifyUrl, setSpotifyUrl] = useState<string | null>(null);
  const [events, setEvents] = useState<any[]>([]);
  // Viewer location for listing upcoming shows nearest-first (never prompts; null = by date).
  const [viewerOrigin, setViewerOrigin] = useState<LatLng | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void getViewerLocationQuiet(currentUserId).then((loc) => {
      if (!cancelled) setViewerOrigin(loc);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUserId]);
  const [reviews, setReviews] = useState<ReviewWithEngagement[]>([]);
  const [reviewUserProfiles, setReviewUserProfiles] = useState<Record<string, { name: string; avatar_url?: string }>>({});
  const [mediaItems, setMediaItems] = useState<{ url: string; type: 'photo' | 'video' }[]>([]);
  const [averageRating, setAverageRating] = useState<number | null>(null);
  const [totalReviews, setTotalReviews] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [upcomingShown, setUpcomingShown] = useState(INITIAL_UPCOMING_COUNT);
  const [pastShown, setPastShown] = useState(INITIAL_PAST_COUNT);
  const [reviewsShown, setReviewsShown] = useState(3);
  const [hasMoreUpcomingToFetch, setHasMoreUpcomingToFetch] = useState(false);
  const [loadingAllUpcoming, setLoadingAllUpcoming] = useState(false);
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [hasOuterMobileHeader, setHasOuterMobileHeader] = useState(true);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  useLockBodyScroll(isOpen);

  useEffect(() => {
    if (isOpen && artistId) {
      loadArtistData();
      // Reset pagination when modal opens
      setUpcomingShown(INITIAL_UPCOMING_COUNT);
      setPastShown(INITIAL_PAST_COUNT);
      setHasMoreUpcomingToFetch(false);
    }
  }, [isOpen, artistId]);

  // If this modal is opened from a context that doesn't render the standard MobileHeader
  // (for example, inside the EventDetailsModal), render an internal header so we never
  // "inherit" an event-style header above.
  useEffect(() => {
    if (!isOpen) return;
    const check = () => {
      const el = document.querySelector('.mobile-header');
      setHasOuterMobileHeader(Boolean(el));
    };
    check();
    const t = window.setTimeout(check, 0);
    return () => window.clearTimeout(t);
  }, [isOpen]);

  const { isWebDesktop, railWidth: DESKTOP_RAIL_WIDTH } = useDetailModalLayout();
  // On web-desktop there's no MobileHeader to inherit (the app chrome is the left rail),
  // so this modal always owns its header there — same rule EventDetailsModal follows.
  const useInternalHeader = isOpen && (isWebDesktop || !hasOuterMobileHeader);
  const {
    titleRef: artistTitleRef,
    variant: artistTitleVariant,
    allowWrap: artistTitleWrap,
  } = useModalHeaderTitle(artistName);

  // Focus management for accessibility
  useEffect(() => {
    if (isOpen) {
      // Store the element that had focus before modal opened
      previousFocusRef.current = document.activeElement as HTMLElement;
      
      // Focus first focusable element in modal
      const firstFocusable = modalRef.current?.querySelector(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      ) as HTMLElement;
      
      // Use setTimeout to ensure modal is rendered
      setTimeout(() => {
        firstFocusable?.focus();
      }, 0);

      // Focus trap: prevent tabbing outside modal
      const handleTabKey = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;
        
        const focusableElements = modalRef.current?.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        ) as NodeListOf<HTMLElement>;
        
        if (!focusableElements || focusableElements.length === 0) return;
        
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        
        if (e.shiftKey) {
          // Shift + Tab
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          // Tab
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      };

      document.addEventListener('keydown', handleTabKey);
      
      return () => {
        document.removeEventListener('keydown', handleTabKey);
        // Restore focus to previous element when modal closes
        previousFocusRef.current?.focus();
      };
    }
  }, [isOpen]);

  const reviewSelect = `
    id, user_id, event_id, artist_id, venue_id, rating, review_text, photos, videos,
    mood_tags, genre_tags, context_tags, likes_count, comments_count, shares_count,
    is_public, created_at, updated_at, artist_performance_rating, production_rating,
    venue_rating, location_rating, value_rating, "Event_date"
  `;

  const loadArtistData = async () => {
    try {
      setLoading(true);
      setLoadFailed(false);

      // Wave 1: artist, upcoming events, past events, direct reviews in parallel.
      // Upcoming is queried separately so a large past-events backlog cannot
      // push far-future dates past PostgREST's default row cap (the same events
      // still appear in Tour Tracker, which only fetches upcoming rows).
      // No public filter on reviews: RLS also returns friends-only ones to friends, and the card labels them.
      // They stay out of the average and the count.
      const todayStart = localStartOfTodayIso();
      const [artistRes, upcomingRes, pastRes, directReviewsRes, openerReviewsRes] = await Promise.all([
        supabase.from('artists').select('id, name, image_url, external_identifiers').eq('id', artistId).maybeSingle(),
        supabase.from('events').select('*, venues:venue_id(name, latitude, longitude)').eq('artist_id', artistId).gte('event_date', todayStart).order('event_date', { ascending: true }).limit(UPCOMING_PAGE_SIZE),
        // Capped: artists with long histories returned thousands of rows here, and every id
        // then went into the event-linked reviews query below.
        supabase.from('events').select('*, venues:venue_id(name)').eq('artist_id', artistId).lt('event_date', todayStart).order('event_date', { ascending: false }).limit(PAST_EVENTS_LIMIT),
        supabase.from('reviews').select(reviewSelect).eq('artist_id', artistId).eq('is_draft', false).order('created_at', { ascending: false }),
        // Shows where this artist opened: their score is the opener rating, not the night's (same as mobile).
        supabase.from('reviews').select(`${reviewSelect}, opener_rating, opener_feedback, artists:artist_id(name)`)
          .eq('opener_artist_id', artistId).eq('is_draft', false).not('opener_rating', 'is', null)
          .order('created_at', { ascending: false }).limit(50),
      ]);

      const failed = [artistRes, upcomingRes, pastRes, directReviewsRes].find(res => res.error);
      if (failed) throw failed.error;

      const artistData = artistRes.data;
      const upcomingData = upcomingRes.data || [];
      const pastData = pastRes.data || [];
      const eventsData = [...upcomingData, ...pastData];
      const directReviews = directReviewsRes.data || [];

      if (artistData?.image_url) setArtistImage(artistData.image_url);
      setSpotifyUrl(spotifyArtistUrl(artistData?.external_identifiers));
      setHasMoreUpcomingToFetch(upcomingData.length >= UPCOMING_PAGE_SIZE);
      setEvents(eventsData);

      // Past shows only: nobody reviews a show that has not happened, and hundreds of ids
      // make a web address too long to send.
      const eventIds = pastData.map(e => e.id);

      // Wave 2: event-linked reviews
      let eventLinkedReviews: any[] = [];
      if (eventIds.length > 0) {
        const { data: eventReviews } = await supabase
          .from('reviews')
          .select(reviewSelect)
          .in('event_id', eventIds)
          .eq('is_draft', false)
          .order('created_at', { ascending: false });
        eventLinkedReviews = eventReviews || [];
      }

      const openerReviews = ((openerReviewsRes.data || []) as any[]).map((r) => asOpenerReviewRow(r, r.artists?.name));
      const allReviewsRaw: any[] = [...directReviews, ...eventLinkedReviews, ...openerReviews];
      const uniqueReviewIds = new Set<string>();
      const uniqueReviews = allReviewsRaw.filter(r => {
        if (uniqueReviewIds.has(r.id)) return false;
        uniqueReviewIds.add(r.id);
        return true;
      }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

      // Calculate average rating
      const publicReviews = uniqueReviews.filter(r => r.is_public !== false);
      if (publicReviews.length > 0) {
        const validRatings = publicReviews.filter(r => r.rating && r.rating > 0);
        if (validRatings.length > 0) {
          const avgRating = validRatings.reduce((sum, r) => sum + r.rating, 0) / validRatings.length;
          setAverageRating(avgRating);
        }
        setTotalReviews(publicReviews.length);
      }

      const userIds = [...new Set(uniqueReviews.map(r => r.user_id).filter(Boolean))];
      const venueIds = [...new Set(uniqueReviews.map(r => r.venue_id).filter(Boolean))];

      // Wave 3: profiles and venues in parallel
      const [profilesRes, venuesRes] = await Promise.all([
        userIds.length > 0 ? supabase.from('users').select('user_id, name, avatar_url').in('user_id', userIds) : Promise.resolve({ data: [] }),
        venueIds.length > 0 ? supabase.from('venues').select('id, name').in('id', venueIds) : Promise.resolve({ data: [] })
      ]);
      const profiles = profilesRes.data || [];
      const venues = venuesRes.data || [];

      if (profiles.length > 0) {
        const profileMap: Record<string, { name: string; avatar_url?: string }> = {};
        profiles.forEach(p => {
          profileMap[p.user_id] = { name: p.name || 'User', avatar_url: p.avatar_url || undefined };
        });
        setReviewUserProfiles(profileMap);
      }

      if (!artistData?.image_url && eventsData.length > 0) {
        const firstEvent = eventsData.find(e => e.images && Array.isArray(e.images) && e.images.length > 0);
        if (firstEvent?.images) {
          const imageUrl = firstEvent.images.find((img: any) => img?.url)?.url;
          if (imageUrl) setArtistImage(imageUrl);
        }
      }

      // Transform reviews to ReviewWithEngagement format
      const transformedReviews: ReviewWithEngagement[] = uniqueReviews.map(r => {
        const profile = profiles?.find(p => p.user_id === r.user_id);
        const venue = venues?.find(v => v.id === r.venue_id);
        const event = eventsData?.find(e => e.id === r.event_id);

        return {
          id: r.id,
          user_id: r.user_id,
          event_id: r.event_id || '',
          artist_id: r.artist_id,
          venue_id: r.venue_id,
          rating: r.rating,
          review_text: r.review_text,
          is_public: r.is_public,
          created_at: r.created_at,
          updated_at: r.updated_at,
          likes_count: r.likes_count || 0,
          comments_count: r.comments_count || 0,
          shares_count: r.shares_count || 0,
          is_liked_by_user: false,
          reaction_emoji: '',
          photos: r.photos || [],
          videos: r.videos || [],
          mood_tags: r.mood_tags || [],
          genre_tags: r.genre_tags || [],
          context_tags: r.context_tags || [],
          artist_name: openedForLabel(artistName, r.opened_for),
          opened_for: r.opened_for ?? null,
          venue_name: venue?.name || event?.venue_name || '',
          Event_date: r.Event_date || event?.event_date,
          artist_performance_rating: r.artist_performance_rating,
          production_rating: r.production_rating,
          venue_rating: r.venue_rating,
          location_rating: r.location_rating,
          value_rating: r.value_rating,
        };
      });

      setReviews(transformedReviews);

      // Collect media from reviews
      const allMedia: { url: string; type: 'photo' | 'video' }[] = [];
      uniqueReviews.forEach(r => {
        if (r.photos && Array.isArray(r.photos)) {
          r.photos.forEach((url: string) => {
            if (url) allMedia.push({ url, type: 'photo' });
          });
        }
        if (r.videos && Array.isArray(r.videos)) {
          r.videos.forEach((url: string) => {
            if (url) allMedia.push({ url, type: 'video' });
          });
        }
      });
      setMediaItems(allMedia);

    } catch (error) {
      console.error('Error loading artist data:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const loadAllUpcoming = async () => {
    if (loadingAllUpcoming) return;
    if (!hasMoreUpcomingToFetch) {
      setUpcomingShown(Number.MAX_SAFE_INTEGER);
      return;
    }
    setLoadingAllUpcoming(true);
    try {
      const extra = await fetchUpcomingEventPages(artistId, events.filter(e => isEventUpcomingLocalDay(e.event_date)).length);
      if (extra.length > 0) {
        setEvents(prev => {
          const seen = new Set(prev.map(e => e.id));
          return [...prev, ...extra.filter(e => e?.id && !seen.has(e.id))];
        });
      }
      setHasMoreUpcomingToFetch(false);
      setUpcomingShown(Number.MAX_SAFE_INTEGER);
    } finally {
      setLoadingAllUpcoming(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  // Nearest to the viewer first, then by date (date order when location is unknown).
  const upcomingEvents = sortEventsNearestFirst(
    events.filter(e => isEventUpcomingLocalDay(e.event_date)),
    viewerOrigin,
  );
  const pastEvents = events.filter(e => !isEventUpcomingLocalDay(e.event_date));

  const hasMoreUpcoming = upcomingEvents.length > upcomingShown;
  const hasMorePast = pastEvents.length > pastShown;

  const loadMoreButtonStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '12px 0',
    fontSize: 15,
    fontWeight: 600,
    border: 'none',
    background: 'none',
    color: 'var(--brand-pink-500)',
    cursor: 'pointer',
  };

  return (
    <>
      {/* Backdrop */}
      <div
        style={{
          ...iosModalBackdrop,
          // Keep app chrome (header + bottom nav) above the overlay.
          zIndex: useInternalHeader ? DETAIL_MODAL_Z.backdropOwnHeader : DETAIL_MODAL_Z.backdropNested,
          left: isWebDesktop ? DESKTOP_RAIL_WIDTH : 0,
          top: isWebDesktop
            ? 0
            : useInternalHeader
              ? 'var(--onboarding-banner-height, 0px)'
              : 'calc(var(--onboarding-banner-height, 0px) + var(--mobile-header-padding-top, env(safe-area-inset-top, 0px)) + 68px)',
          bottom: isWebDesktop ? 0 : 'calc(env(safe-area-inset-bottom, 0px) + 80px)',
        }}
        onClick={onClose}
      />

      {/* Detail overlay (scrolls between header and bottom nav) */}
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Artist details: ${artistName}`}
        style={{
          position: 'fixed',
          left: isWebDesktop ? DESKTOP_RAIL_WIDTH : 0,
          right: 0,
          top: isWebDesktop
            ? 0
            : useInternalHeader
              ? 'var(--onboarding-banner-height, 0px)'
              : 'calc(var(--onboarding-banner-height, 0px) + var(--mobile-header-padding-top, env(safe-area-inset-top, 0px)) + 68px)',
          bottom: isWebDesktop ? 0 : 'calc(env(safe-area-inset-bottom, 0px) + 80px)',
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
          background: 'var(--neutral-50, var(--neutral-50))',
          zIndex: useInternalHeader ? DETAIL_MODAL_Z.contentOwnHeader : DETAIL_MODAL_Z.contentNested,
        }}
      >
        {useInternalHeader && (
          <div
            style={{
              ...iosHeader,
              position: 'sticky',
              top: 0,
              paddingTop: 'calc(env(safe-area-inset-top, 0px) + 8px)',
              zIndex: DETAIL_MODAL_Z.internalHeader,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <button
              onClick={onClose}
              type="button"
              aria-label="Back"
              style={{
                ...iosIconButton,
                width: 44,
                height: 44,
                minWidth: 44,
                minHeight: 44,
                flex: '0 0 auto',
              }}
            >
              <ChevronLeft size={24} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
            </button>

            <div
              style={{
                flex: 1,
                minWidth: 0,
                marginLeft: 6,
                marginRight: 6,
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {(() => {
                const TitleTag = artistTitleVariant === 'h1' ? 'h1' : 'h2';
                const titleTypography =
                  artistTitleVariant === 'h1' ? textStyles.largeTitle : textStyles.title2;
                const titleStyles: React.CSSProperties = {
                  ...titleTypography,
                  color: 'var(--neutral-900)',
                  margin: 0,
                  textAlign: 'left',
                  lineHeight: 1.2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  display: artistTitleWrap ? '-webkit-box' : 'block',
                  whiteSpace: artistTitleWrap ? 'normal' : 'nowrap',
                  WebkitLineClamp: artistTitleWrap ? 2 : 1,
                  WebkitBoxOrient: artistTitleWrap ? 'vertical' : undefined,
                };

                return (
                  <TitleTag ref={artistTitleRef} style={titleStyles}>
                    {artistName}
                  </TitleTag>
                );
              })()}
            </div>

            <div style={{ flex: '0 0 auto' }}>
              <button
                onClick={() => setShareModalOpen(true)}
                type="button"
                aria-label="Share"
                style={{
                  ...iosIconButton,
                  width: 44,
                  height: 44,
                  minWidth: 44,
                  minHeight: 44,
                }}
              >
                <Share2 size={24} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Content */}
        <div
          style={{
            paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
            paddingRight: 'var(--spacing-screen-margin-x, 20px)',
            paddingTop: 'var(--spacing-small, 12px)',
            paddingBottom: 'var(--spacing-bottom-nav, 32px)',
          }}
        >
          {loading ? (
            <div 
              aria-busy="true"
              aria-live="polite"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 0' }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  border: '3px solid var(--neutral-200)',
                  borderTopColor: 'var(--brand-pink-500)',
                  borderRadius: '50%',
                  animation: 'spin 1s linear infinite',
                }}
              />
              <span className="sr-only">Loading artist information...</span>
            </div>
        ) : loadFailed ? (
            <div role="alert" style={{ padding: '60px 0', textAlign: 'center' }}>
              <p style={{ ...textStyles.body, color: 'var(--neutral-600)' }}>Could not load this artist. Check your connection.</p>
              <button type="button" onClick={() => void loadArtistData()} style={{ ...loadMoreButtonStyle, margin: '0 auto' }}>
                Try again
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
              {/* Hero: photo, name, one stats line */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  {artistImage ? (
                    <ClickableImage imageUrl={artistImage} alt={artistName}>
                      <img
                        src={artistImage}
                        alt={artistName}
                        style={{ width: 88, height: 88, borderRadius: '50%', objectFit: 'cover', cursor: 'pointer', flex: '0 0 auto' }}
                      />
                    </ClickableImage>
                  ) : null}
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ ...textStyles.title1, color: 'var(--neutral-900)', margin: 0, letterSpacing: '-0.01em' }}>
                      {artistName}
                    </h2>
                    {averageRating !== null && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, fontSize: 15, color: 'var(--neutral-600)' }}>
                        <Star size={14} fill="var(--rating-star)" style={{ color: 'var(--rating-star)' }} aria-hidden />
                        <span style={{ fontWeight: 600, color: 'var(--neutral-900)', fontVariantNumeric: 'tabular-nums' }}>{averageRating.toFixed(1)}</span>
                        {totalReviews > 0 && <span>· {totalReviews} {totalReviews === 1 ? 'review' : 'reviews'}</span>}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {/* Follow Button */}
                <ArtistFollowButton
                  artistName={artistName}
                  artistId={artistId}
                  userId={currentUserId}
                />
                {spotifyUrl && (
                  <a
                    href={spotifyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Listen to ${artistName} on Spotify`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      height: 40,
                      padding: '0 14px',
                      borderRadius: 10,
                      background: '#1DB954',
                      color: '#000',
                      fontWeight: 600,
                      fontSize: 14,
                      textDecoration: 'none',
                    }}
                  >
                    <Music size={16} aria-hidden />
                    Spotify
                  </a>
                )}
                </div>
              </div>

              {/* Reviews Section - Yelp/Google style (ABOVE events) */}
              <div>
                <h3 style={{ ...textStyles.title2, color: 'var(--neutral-900)', marginBottom: 8 }}>
                  Reviews {reviews.length > 0 && <span style={{ fontWeight: 400, color: 'var(--neutral-400)' }}>{reviews.length}</span>}
                </h3>
                {reviews.length > 0 ? (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                      {reviews.slice(0, reviewsShown).map((review) => {
                        const profile = reviewUserProfiles[review.user_id];
                        const artistPerfRating = (review as any).artist_performance_rating;
                        return (
                          <div
                            key={review.id}
                            onClick={() => setSelectedReviewId(review.id)}
                            style={{
                              padding: 16,
                              borderRadius: 12,
                              background: 'var(--neutral-0)',
                              border: '1px solid var(--neutral-200)',
                              cursor: 'pointer',
                            }}
                          >
                            {/* Rating Row - Artist Performance Only */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                {/* Primary Rating: Artist Performance (or fallback to overall) */}
                                <div style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  color: 'var(--neutral-900)',
                                  fontSize: 15,
                                  fontWeight: 600,
                                  fontVariantNumeric: 'tabular-nums',
                                }}>
                                  <Star size={14} fill="var(--rating-star)" style={{ color: 'var(--rating-star)' }} />
                                  {(artistPerfRating || review.rating)?.toFixed(1) || 'N/A'}
                                </div>
                              </div>
                              <span style={{ ...textStyles.caption, color: 'var(--neutral-500)' }}>
                                {review.is_public === false && 'Friends only · '}
                                {new Date(review.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                              </span>
                            </div>
                            
                            {/* Opening set: score above is the opener score */}
                            {(review as any).opened_for && (
                              <p style={{ ...textStyles.caption, color: 'var(--neutral-600)', margin: '4px 0 0' }}>
                                {openedForLabel(artistName, (review as any).opened_for)}
                              </p>
                            )}

                            {/* Review Text */}
                            {review.review_text && (
                              <p style={{
                                ...textStyles.body,
                                color: 'var(--neutral-700)',
                                margin: '8px 0',
                                lineHeight: 1.5,
                              }}>
                                "{review.review_text}"
                              </p>
                            )}
                            
                            {/* User Profile Button with Avatar */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                window.dispatchEvent(
                                  new CustomEvent('open-user-profile', { detail: { userId: review.user_id } })
                                );
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                marginTop: 12,
                                padding: 0,
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                              }}
                            >
                              {/* Profile Pic */}
                              <div style={{
                                width: 24,
                                height: 24,
                                borderRadius: '50%',
                                background: profile?.avatar_url ? `url(${profile.avatar_url}) center/cover` : 'var(--neutral-200)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--neutral-600)',
                                fontSize: 11,
                                fontWeight: 600,
                              }}>
                                {!profile?.avatar_url && (profile?.name?.charAt(0).toUpperCase() || 'U')}
                              </div>
                              <span style={{
                                fontSize: 14,
                                color: 'var(--neutral-900)',
                                fontWeight: 500,
                              }}>
                                {profile?.name || 'User'}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {reviews.length > reviewsShown && (
                      <button
                        onClick={() => setReviewsShown(prev => prev + LOAD_MORE_COUNT)}
                        style={loadMoreButtonStyle}
                      >
                        Show {Math.min(LOAD_MORE_COUNT, reviews.length - reviewsShown)} more reviews
                      </button>
                    )}
                  </>
                ) : (
                  <p style={{ ...textStyles.body, color: 'var(--neutral-600)' }}>
                      No reviews yet for {artistName}
                    </p>
                )}
              </div>

              {/* Upcoming Events Section */}
              {upcomingEvents.length > 0 && (
                <div>
                  <h3 style={{ ...textStyles.title2, color: 'var(--neutral-900)', marginBottom: 8 }}>
                    Upcoming shows <span style={{ fontWeight: 400, color: 'var(--neutral-400)' }}>{upcomingEvents.length}</span>
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {upcomingEvents.slice(0, upcomingShown).map((event) => (
                      <EventDateRow
                        key={event.id}
                        eventDate={event.event_date}
                        title={event.venue_name || event.venues?.name || ''}
                        subtitle={[event.venue_city, event.venue_state].filter(Boolean).join(', ') || undefined}
                        onClick={() => {
                          const eventId = event.id || (event as any).jambase_event_id;
                          if (!eventId) return;
                          
                          // Use callback if available (partner's approach)
                          if (onEventClick) {
                            onEventClick(eventId);
                            return;
                          }
                          
                          window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId } }));
                        }}
                      />
                    ))}
                  </div>
                  {(hasMoreUpcoming || hasMoreUpcomingToFetch) && (
                    <button
                      onClick={() => void loadAllUpcoming()}
                      disabled={loadingAllUpcoming}
                      style={{
                        ...loadMoreButtonStyle,
                        opacity: loadingAllUpcoming ? 0.7 : 1,
                        cursor: loadingAllUpcoming ? 'wait' : 'pointer',
                      }}
                    >
                      {loadingAllUpcoming ? 'Loading…' : 'Show all upcoming shows'}
                    </button>
                  )}
                </div>
              )}

              {/* Past Events Section */}
              {pastEvents.length > 0 && (
                <div>
                  <h3 style={{ ...textStyles.title2, color: 'var(--neutral-900)', marginBottom: 8 }}>
                    Past shows <span style={{ fontWeight: 400, color: 'var(--neutral-400)' }}>{pastEvents.length}</span>
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {pastEvents.slice(0, pastShown).map((event) => (
                      <EventDateRow
                        key={event.id}
                        eventDate={event.event_date}
                        title={event.venue_name || event.venues?.name || ''}
                        subtitle={[event.venue_city, event.venue_state].filter(Boolean).join(', ') || undefined}
                        onClick={() => {
                          const eventId = event.id || (event as any).jambase_event_id;
                          if (!eventId) return;
                          
                          // Use callback if available (partner's approach)
                          if (onEventClick) {
                            onEventClick(eventId);
                            return;
                          }
                          
                          window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId } }));
                        }}
                      />
                    ))}
                  </div>
                  {hasMorePast && (
                    <button
                      onClick={() => setPastShown(prev => prev + LOAD_MORE_COUNT)}
                      style={loadMoreButtonStyle}
                    >
                      Show {Math.min(LOAD_MORE_COUNT, pastEvents.length - pastShown)} more past shows
                    </button>
                  )}
                </div>
              )}

              {/* Media Section */}
              {mediaItems.length > 0 && (
                <div>
                  <h3 style={{ ...textStyles.title2, color: 'var(--neutral-900)', marginBottom: 8 }}>
                    Photos <span style={{ fontWeight: 400, color: 'var(--neutral-400)' }}>{mediaItems.length}</span>
                  </h3>
                  <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: 'repeat(3, 1fr)', 
                    gap: 4,
                  }}>
                    {mediaItems.slice(0, 6).map((media, idx) => (
                      <div 
                        key={idx}
                        style={{
                          aspectRatio: '1',
                          borderRadius: 4,
                          overflow: 'hidden',
                          background: 'var(--neutral-100)',
                        }}
                      >
                        {media.type === 'photo' ? (
                          <img 
                            src={media.url} 
                            alt={`Media ${idx + 1}`}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <video 
                            src={media.url}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  {mediaItems.length > 6 && (
                    <p style={{ ...textStyles.footnote, color: 'var(--neutral-600)', textAlign: 'center', marginTop: 8 }}>
                      +{mediaItems.length - 6} more
                    </p>
                  )}
                </div>
              )}

              {/* Empty State */}
              {events.length === 0 && (
                <div>
                  <p style={{ ...textStyles.body, color: 'var(--neutral-600)' }}>
                    No shows listed for this artist yet
                  </p>
                </div>
              )}

              {/* JamBase Attribution – match event details footer spacing/style */}
              <div className="pt-4">
                <JamBaseAttribution variant="footer" />
              </div>
            </div>
          )}
        </div>
      </div>

      {shareModalOpen && (
        <UniversalShareModal
          type="artist"
          title={artistName}
          url={ShareService.getArtistUrl(artistId)}
          currentUserId={currentUserId}
          isOpen={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {/* Full-screen review detail overlay when a review is selected */}
      {selectedReviewId && (
        <ReviewDetailView
          reviewId={selectedReviewId}
          currentUserId={currentUserId}
          onBack={() => setSelectedReviewId(null)}
          onOpenProfile={(userId) => {
            // Close the review detail overlay and open the tapped user's profile
            setSelectedReviewId(null);
            window.dispatchEvent(
              new CustomEvent('open-user-profile', {
                detail: { userId },
              })
            );
          }}
        />
      )}
    </>
  );
};
