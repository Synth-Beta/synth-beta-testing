import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Star, ThumbsUp, MessageCircle, Share2, ChevronLeft, EllipsisVertical, SquarePen, Trash2, Flag, Ban, X } from 'lucide-react';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { reviewCategoryRows, reviewOverallScore, showLocalDate, withOpenerCategoryRow } from '@synth/shared';
import { SetlistDisplay } from './SetlistDisplay';
import { supabase } from '@/integrations/supabase/client';
import { ReviewService, type ReviewWithEngagement } from '@/services/reviewService';
import { ReviewCommentsModal } from './ReviewCommentsModal';
import { ReviewShareModal } from './ReviewShareModal';
import { ReportContentModal } from '@/components/moderation/ReportContentModal';
import { BlockUserModal } from '@/components/moderation/BlockUserModal';

interface ReviewDetailViewProps {
  reviewId: string;
  currentUserId?: string;
  onBack: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onOpenArtist?: (artistId: string, artistName: string) => void;
  onOpenVenue?: (venueId: string, venueName: string) => void;
  onOpenProfile?: (userId: string) => void;
}

interface FullReviewData {
  id: string;
  user_id: string;
  review_text: string | null;
  rating: number | null;
  photos: string[] | null;
  videos?: string[] | null;
  ticket_price_paid?: number | null;
  recommend_at_price?: boolean | null;
  created_at: string;
  artist_performance_rating?: number | null;
  production_rating?: number | null;
  venue_rating?: number | null;
  location_rating?: number | null;
  value_rating?: number | null;
  artist_performance_feedback?: string | null;
  production_feedback?: string | null;
  venue_feedback?: string | null;
  location_feedback?: string | null;
  value_feedback?: string | null;
  setlist?: any;
  custom_setlist?: any[] | null;
  Event_date?: string | null;
  likes_count?: number;
  comments_count?: number;
  artist_id?: string | null;
  venue_id?: string | null;
  attendees?:
    | Array<
        | { type: 'user'; user_id: string; name: string; avatar_url?: string }
        | { type: 'phone'; phone: string; name?: string }
      >
    | string[]
    | null;
  author?: {
    id: string;
    name: string;
    avatar_url?: string | null;
  };
  event_info?: {
    artist_name?: string;
    venue_name?: string;
    event_date?: string;
  };
}

export function ReviewDetailView({
  reviewId,
  currentUserId,
  onBack,
  onEdit,
  onDelete,
  onOpenArtist,
  onOpenVenue,
  onOpenProfile,
}: ReviewDetailViewProps) {
  const [reviewData, setReviewData] = useState<FullReviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [isLiking, setIsLiking] = useState(false);
  const [commentsModalOpen, setCommentsModalOpen] = useState(false);
  const [focusCommentId, setFocusCommentId] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [commentsCount, setCommentsCount] = useState(0);
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const optionsMenuContainerRef = useRef<HTMLDivElement | null>(null);

  // Normalize attendees: DB stores as TEXT[] (JSON strings), but UI expects attendee objects
  const attendeesNormalized: any[] = useMemo(() => {
    const raw = (reviewData as any)?.attendees;
    if (!Array.isArray(raw)) return [];
    if (typeof raw[0] === 'string') {
      return (raw as string[])
        .map((s) => {
          try {
            return JSON.parse(s);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    }
    return raw as any[];
  }, [(reviewData as any)?.attendees]);

  const taggedUserAttendees = useMemo(
    () =>
      attendeesNormalized.filter(
        (a): a is { type: 'user'; user_id: string; name: string; avatar_url?: string } =>
          a && (a as any).type === 'user' && typeof (a as any).user_id === 'string'
      ),
    [attendeesNormalized]
  );

  useEffect(() => {
    const fetchReviewData = async () => {
      try {
        setLoading(true);
        setLoadFailed(false);
        setNotFound(false);
        
        // Fetch review with all details
        const { data: review, error: reviewError } = await supabase
          .from('reviews')
          .select(`
            id,
            user_id,
            review_text,
            rating,
            photos,
            videos,
            ticket_price_paid,
            recommend_at_price,
            is_public,
            created_at,
            artist_performance_rating,
            production_rating,
            venue_rating,
            location_rating,
            value_rating,
            artist_performance_feedback,
            production_feedback,
            venue_feedback,
            location_feedback,
            value_feedback,
            setlist,
            custom_setlist,
            Event_date,
            likes_count,
            comments_count,
            event_id,
            artist_id,
            venue_id,
            attendees,
            opener_artist_id,
            opener_rating,
            opener_feedback
          `)
          .eq('id', reviewId)
          .maybeSingle();

        if (reviewError) throw reviewError;
        if (!review) {
          setNotFound(true);
          return;
        }

        // Fetch author info
        const { data: author } = await supabase
          .from('users')
          .select('user_id, name, avatar_url')
          .eq('user_id', review.user_id)
          .maybeSingle();

        // Fetch event/artist/venue info
        let eventInfo: any = {};
        let artistId: string | null = null;
        let venueId: string | null = null;
        
        if (review.event_id) {
          const { data: event } = await supabase
            .from('events')
            .select(`
              id,
              title,
              event_date,
              artist_id,
              venue_id,
              artists(name),
              venues(name)
            `)
            .eq('id', review.event_id)
            .single();

          if (event) {
            artistId = event.artist_id;
            venueId = event.venue_id;
            eventInfo = {
              artist_name: (event.artists as any)?.name,
              venue_name: (event.venues as any)?.name,
              event_date: event.event_date,
            };
          }
        } else if (review.artist_id || review.venue_id) {
          // Most reviews carry artist_id/venue_id with no event_id; either one may be missing.
          artistId = review.artist_id;
          venueId = review.venue_id;
          const [artistRes, venueRes] = await Promise.all([
            review.artist_id ? supabase.from('artists').select('name').eq('id', review.artist_id).maybeSingle() : null,
            review.venue_id ? supabase.from('venues').select('name').eq('id', review.venue_id).maybeSingle() : null,
          ]);

          eventInfo = {
            artist_name: artistRes?.data?.name,
            venue_name: venueRes?.data?.name,
          };
        }
        eventInfo.event_date ??= (review as any).Event_date ?? undefined;

        let openerName: string | null = null;
        if ((review as any).opener_artist_id) {
          try {
            const { data: o } = await supabase.from('artists').select('name').eq('id', (review as any).opener_artist_id).maybeSingle();
            openerName = o?.name ?? null;
          } catch { /* non-fatal */ }
        }

        const finalReviewData = {
          ...review,
          artist_id: artistId || review.artist_id || null,
          venue_id: venueId || review.venue_id || null,
          author: author ? {
            id: author.user_id,
            name: author.name,
            avatar_url: author.avatar_url,
          } : undefined,
          event_info: eventInfo,
          opener_name: openerName,
        };
        
        setReviewData(finalReviewData);
        setLikesCount(review.likes_count || 0);
        setCommentsCount(review.comments_count || 0);

        // Check if user has liked this review
        if (currentUserId) {
          try {
            // Avoid querying the entities table (can be blocked by RLS); instead, look directly in engagements.
            // 1) Primary path: engagements where entity_id is the reviewId
            // 2) Fallback: legacy records with metadata->>review_id and null entity_id
            const [byEntityId, byMetadata] = await Promise.all([
              supabase
                .from('engagements')
                .select('id')
                .eq('user_id', currentUserId)
                .eq('entity_id', reviewId)
                .eq('engagement_type', 'like')
                .maybeSingle(),
              supabase
                .from('engagements')
                .select('id')
                .eq('user_id', currentUserId)
                .is('entity_id', null)
                .eq('engagement_type', 'like')
                .eq('metadata->>review_id', reviewId)
                .maybeSingle()
            ]);

            const isLiked = !!(byEntityId.data || byMetadata.data);
            setIsLiked(isLiked);
          } catch (likeCheckError) {
            // If like check fails, just set to false and continue - don't block review display
            console.error('Error checking if review is liked:', likeCheckError);
            setIsLiked(false);
          }
        }
      } catch (error) {
        console.error('Error fetching review data:', error);
        // A malformed link is a missing review, not a connection problem.
        if ((error as { code?: string })?.code === '22P02') setNotFound(true);
        else setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    };

    if (reviewId) {
      fetchReviewData();
    }
  }, [reviewId, currentUserId, reloadKey]);

  const handleLike = async () => {
    if (!currentUserId || isLiking || !reviewData) return;

    setIsLiking(true);
    setNotice(null);
    try {
      if (isLiked) {
        await ReviewService.unlikeReview(currentUserId, reviewId);
        setLikesCount(prev => Math.max(0, prev - 1));
        setIsLiked(false);
      } else {
        await ReviewService.likeReview(currentUserId, reviewId);
        setLikesCount(prev => prev + 1);
        setIsLiked(true);
      }
    } catch (error) {
      console.error('Error toggling like:', error);
      setNotice({ error: true, text: 'Could not save your like. Try again.' });
    } finally {
      setIsLiking(false);
    }
  };

  const handleComment = () => {
    setCommentsModalOpen(true);
  };

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ reviewId?: string; commentId?: string }>).detail;
      if (!detail?.reviewId || detail.reviewId !== reviewId) return;
      setFocusCommentId(detail.commentId?.trim() || null);
      setCommentsModalOpen(true);
    };
    window.addEventListener('open-review-comments', handler);
    return () => window.removeEventListener('open-review-comments', handler);
  }, [reviewId]);

  const handleShare = () => {
    setShareModalOpen(true);
  };

  const handleCommentAdded = () => {
    setCommentsCount(prev => prev + 1);
  };

  const handleCommentsLoaded = (count: number) => {
    setCommentsCount(count);
  };

  const isOwner = !!reviewData && currentUserId === reviewData.user_id;
  
  useEffect(() => {
    if (!optionsMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (optionsMenuContainerRef.current?.contains(target)) return;
      setOptionsMenuOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown, { capture: true });
    return () => window.removeEventListener('pointerdown', handlePointerDown, { capture: true } as any);
  }, [optionsMenuOpen]);

  const menuItems = useMemo(() => {
    if (isOwner) {
      return [
        { key: 'edit', label: 'Edit', icon: SquarePen },
        { key: 'delete', label: 'Delete', icon: Trash2 },
      ] as const;
    }
    return [
      { key: 'report', label: 'Report', icon: Flag },
      { key: 'block', label: 'Block User', icon: Ban },
    ] as const;
  }, [isOwner]);

  const handleMenuAction = async (key: 'edit' | 'delete' | 'report' | 'block') => {
    setOptionsMenuOpen(false);
    if (!reviewData) return;

    if (key === 'edit') {
      if (onEdit) onEdit();
      else {
        // Callers without an edit handler (artist/venue modals) use the app-wide edit listener.
        onBack();
        window.dispatchEvent(new CustomEvent('synth-open-review-edit', { detail: { reviewId } }));
      }
      return;
    }

    if (key === 'delete') {
      setDeleteConfirmOpen(true);
      return;
    }

    if (key === 'report') {
      setReportModalOpen(true);
      return;
    }

    // block
    if (!currentUserId) {
      setNotice({ error: true, text: 'Sign in to block people.' });
      return;
    }

    setBlockModalOpen(true);
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setDeleteConfirmOpen(false);
  };

  const confirmDelete = async () => {
    if (!currentUserId || !reviewData || isDeleting) return;
    try {
      setIsDeleting(true);
      setNotice(null);
      await ReviewService.deleteEventReview(currentUserId, reviewId);
      await onDelete?.();
      setDeleteConfirmOpen(false);
      onBack();
    } catch (error) {
      console.error('Error deleting review:', error);
      setNotice({ error: true, text: 'Could not delete this post. Try again.' });
    } finally {
      setIsDeleting(false);
    }
  };

  if (loading) {
    return (
      <div role="dialog" aria-label="Review" className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'var(--neutral-50)' }}>
        <div className="text-center">
          <p className="text-lg" style={{ color: 'var(--neutral-600)' }}>Loading review...</p>
        </div>
      </div>
    );
  }

  if (loadFailed || notFound || !reviewData) {
    return (
      <div role="dialog" aria-label="Review" className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'var(--neutral-50)' }}>
        <div className="text-center" style={{ padding: '32px' }}>
          <p className="text-lg font-semibold" style={{ color: 'var(--neutral-800)', marginBottom: '8px' }}>{loadFailed ? 'Could not load this review' : 'Review not found'}</p>
          <p className="text-sm" style={{ color: 'var(--neutral-500)', marginBottom: '24px' }}>{loadFailed ? 'Check your connection and try again.' : 'This review may have been deleted or is unavailable.'}</p>
          <button
            onClick={loadFailed ? () => setReloadKey((k) => k + 1) : onBack}
            style={{
              background: 'var(--brand-pink-500, #e91e8c)',
              color: '#FFFDFA',
              border: 'none',
              borderRadius: '10px',
              padding: '10px 24px',
              fontSize: '15px',
              fontWeight: '600',
              cursor: 'pointer',
            }}
          >
            {loadFailed ? 'Try again' : 'Go Back'}
          </button>
          {loadFailed && (
            <button onClick={onBack} style={{ display: 'block', margin: '12px auto 0', minHeight: 44, padding: '0 16px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--neutral-600)' }}>
              Go Back
            </button>
          )}
        </div>
      </div>
    );
  }

  // The opener sits right under the headliner's row (same as mobile).
  const categoryRows = withOpenerCategoryRow(reviewCategoryRows(reviewData as unknown as Record<string, unknown>), {
    name: (reviewData as any).opener_name,
    rating: (reviewData as any).opener_rating,
    feedback: (reviewData as any).opener_feedback,
  });
  const overallScore = reviewOverallScore(reviewData as unknown as Record<string, unknown>);
  const eventDateRaw = reviewData.event_info?.event_date;
  const eventDate = showLocalDate(eventDateRaw);
  const reviewText = reviewData.review_text && reviewData.review_text !== 'ATTENDANCE_ONLY' ? reviewData.review_text : null;
  const price = reviewData.ticket_price_paid != null && Number(reviewData.ticket_price_paid) > 0 ? Number(reviewData.ticket_price_paid) : null;
  const priceLine = [
    price != null ? `Paid $${price.toFixed(2)}` : null,
    reviewData.recommend_at_price == null
      ? null
      : `${price != null ? 'w' : 'W'}orth it at that price: ${reviewData.recommend_at_price ? 'yes' : 'no'}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const customSongs = Array.isArray(reviewData.custom_setlist) && reviewData.custom_setlist.length > 0 ? reviewData.custom_setlist : null;

  const fallbackPhotoUrl = reviewData.photos && reviewData.photos.length > 0 ? reviewData.photos[0] : null;
  const mainImage = fallbackPhotoUrl
    ? supabase.storage.from('review-photos').getPublicUrl(`${reviewData.id}/thumbnail.jpg`).data.publicUrl
    : null;

  const openArtistDetail = () => {
    if (!reviewData.artist_id) return;
    const artistName = reviewData.event_info?.artist_name || '';

    // Always open the global Discover-style artist detail modal (not an event header layout).
    // Close the review first so we don't keep the review header mounted behind the detail view.
    onBack();
    window.dispatchEvent(
      new CustomEvent('open-artist-card', {
        detail: { artistId: reviewData.artist_id, artistName },
      })
    );

    // Backward-compatible hook (should not be used to navigate to an event-layout page).
    onOpenArtist?.(reviewData.artist_id, artistName);
  };

  const openVenueDetail = () => {
    if (!reviewData.venue_id) return;
    const venueName = reviewData.event_info?.venue_name || '';

    // Always open the global Discover-style venue detail modal (not an event header layout).
    onBack();
    window.dispatchEvent(
      new CustomEvent('open-venue-card', {
        detail: { venueId: reviewData.venue_id, venueName },
      })
    );

    // Backward-compatible hook (should not be used to navigate to an event-layout page).
    onOpenVenue?.(reviewData.venue_id, venueName);
  };

  return (
    <div
      data-review-detail
      // role=dialog puts it in the global [role=dialog] layer (index.css), so it opens above artist/venue modals.
      role="dialog"
      aria-label="Review"
      className="fixed inset-0 z-50 overflow-y-auto"
      style={{
        backgroundColor: 'var(--neutral-50)',
        WebkitOverflowScrolling: 'touch',
        zIndex: 100,
      }}
    >
      {/* Header: who wrote it. One hairline, no shadow. */}
      <div
        className="sticky top-0 z-10"
        style={{
          backgroundColor: 'var(--neutral-50)',
          borderBottom: '1px solid var(--neutral-200)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="max-w-2xl mx-auto flex items-center" style={{ gap: 8, padding: '8px 12px 8px 4px' }}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex items-center justify-center shrink-0"
            style={{ width: 44, height: 44, background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          >
            <ChevronLeft size={28} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onOpenProfile?.(reviewData.user_id)}
            className="flex items-center min-w-0 flex-1 text-left"
            style={{ gap: 12, background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          >
            <Avatar className="w-10 h-10 shrink-0">
              <AvatarImage src={reviewData.author?.avatar_url || undefined} alt="" />
              <AvatarFallback style={{ background: 'var(--neutral-200)', color: 'var(--neutral-600)', fontWeight: 600 }}>
                {reviewData.author?.name?.charAt(0).toUpperCase() || 'U'}
              </AvatarFallback>
            </Avatar>
            <span className="truncate" style={{ fontSize: 16, fontWeight: 600, lineHeight: '20px', color: 'var(--neutral-900)' }}>
              {reviewData.author?.name || 'User'}
            </span>
            {(reviewData as any).is_public === false && (
              <span className="shrink-0" style={{ fontSize: 13, color: 'var(--neutral-600)' }}>Friends only</span>
            )}
          </button>

          {/* Options menu */}
          <div ref={optionsMenuContainerRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              aria-label="More options"
              aria-haspopup="menu"
              aria-expanded={optionsMenuOpen}
              onClick={() => setOptionsMenuOpen((v) => !v)}
              className="flex items-center justify-center"
              style={{ width: 44, height: 44, padding: 0, margin: 0, background: 'none', border: 'none', cursor: 'pointer' }}
            >
              <EllipsisVertical size={22} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
            </button>

            {optionsMenuOpen && (
              <div
                role="menu"
                style={{
                  position: 'absolute',
                  top: 48,
                  right: 0,
                  width: 200,
                  borderRadius: 12,
                  boxShadow: '0 4px 12px 0 var(--shadow-color)',
                  background: 'var(--neutral-0)',
                  overflow: 'hidden',
                  zIndex: 50,
                  padding: 4,
                }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                {menuItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitem"
                      onClick={() => handleMenuAction(item.key)}
                      className="w-full flex items-center text-left rounded-lg hover:bg-[var(--neutral-100)]"
                      style={{ gap: 12, padding: '12px 12px', background: 'transparent', border: 'none', cursor: 'pointer' }}
                    >
                      <Icon size={20} style={{ color: 'var(--neutral-600)', flexShrink: 0 }} aria-hidden="true" />
                      <span style={{ fontSize: 16, fontWeight: 500, color: 'var(--neutral-900)' }}>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto" style={{ padding: '20px 20px 32px' }}>
        <div className="flex flex-col" style={{ gap: 24 }}>
          {/* The show: artist, then venue and date. Both names open their pages. */}
          <div className="flex flex-col" style={{ gap: 4 }}>
            {reviewData.event_info?.artist_name ? (
              <h1 style={{ margin: 0, fontSize: 24, lineHeight: '30px', fontWeight: 600, color: 'var(--neutral-900)' }}>
                <button
                  type="button"
                  onClick={openArtistDetail}
                  className="text-left hover:underline underline-offset-4"
                  style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
                >
                  {reviewData.event_info.artist_name}
                </button>
              </h1>
            ) : (
              <h1 style={{ margin: 0, fontSize: 24, lineHeight: '30px', fontWeight: 600, color: 'var(--neutral-900)' }}>
                {reviewData.event_info?.venue_name || 'Concert review'}
              </h1>
            )}
            {(reviewData.event_info?.artist_name && reviewData.event_info?.venue_name) || eventDate ? (
              <p style={{ margin: 0, fontSize: 15, lineHeight: '20px', color: 'var(--neutral-600)' }}>
                {reviewData.event_info?.artist_name && reviewData.event_info?.venue_name ? (
                  <button
                    type="button"
                    onClick={openVenueDetail}
                    className="hover:underline underline-offset-4"
                    style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}
                  >
                    {reviewData.event_info.venue_name}
                  </button>
                ) : null}
                {reviewData.event_info?.artist_name && reviewData.event_info?.venue_name && eventDate ? ' · ' : null}
                {eventDate ? format(eventDate, 'EEE, MMM d, yyyy') : null}
              </p>
            ) : null}
          </div>

          {/* The moment: their score and their words. */}
          {overallScore != null || reviewText ? (
            <div className="flex flex-col" style={{ gap: 12 }}>
              {overallScore != null && (
                <div className="flex items-center" style={{ gap: 12 }} aria-label={`Rated ${overallScore.toFixed(1)} out of 5`}>
                  <span style={{ fontSize: 40, lineHeight: '44px', fontWeight: 600, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--neutral-900)' }}>
                    {overallScore.toFixed(1)}
                  </span>
                  <span className="flex" style={{ gap: 2 }} aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((i) => {
                      const on = overallScore >= i - 0.25;
                      return (
                        <Star
                          key={i}
                          size={18}
                          strokeWidth={on ? 0 : 1.5}
                          style={{ color: 'var(--neutral-400)', fill: on ? 'var(--rating-star)' : 'transparent' }}
                        />
                      );
                    })}
                  </span>
                </div>
              )}
              {reviewText && (
                <p style={{ margin: 0, fontSize: 17, lineHeight: '26px', color: 'var(--neutral-900)', whiteSpace: 'pre-line' }}>
                  {reviewText}
                </p>
              )}
            </div>
          ) : null}

          {/* Tagged friends */}
          {taggedUserAttendees.length > 0 && (
            <div className="flex flex-wrap items-center" style={{ gap: 8 }}>
              <span style={{ fontSize: 15, color: 'var(--neutral-600)' }}>With</span>
              {taggedUserAttendees.map((attendee) => (
                <button
                  key={attendee.user_id}
                  type="button"
                  onClick={() => onOpenProfile?.(attendee.user_id)}
                  className="inline-flex items-center max-w-full hover:bg-[var(--neutral-200)]"
                  style={{ gap: 6, padding: '4px 10px 4px 4px', borderRadius: 999, border: 'none', background: 'var(--neutral-100)', cursor: 'pointer' }}
                >
                  <Avatar className="w-6 h-6">
                    <AvatarImage src={attendee.avatar_url || undefined} alt="" />
                    <AvatarFallback style={{ background: 'var(--neutral-200)', color: 'var(--neutral-600)', fontSize: 11, fontWeight: 600 }}>
                      {attendee.name?.charAt(0).toUpperCase() || '?'}
                    </AvatarFallback>
                  </Avatar>
                  <span className="truncate" style={{ fontSize: 15, fontWeight: 500, color: 'var(--neutral-900)' }}>
                    {attendee.name}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Photos and videos */}
          {mainImage && !imageFailed && (
            <div className="rounded-xl overflow-hidden" style={{ aspectRatio: '353/250', background: 'var(--neutral-100)' }}>
              <img
                src={mainImage}
                alt="Photo from the show"
                className="w-full h-full object-cover"
                onError={(e) => {
                  const target = e.currentTarget;
                  // Prefer `${reviewId}/thumbnail.jpg` if present; otherwise fall back to first uploaded photo.
                  if (fallbackPhotoUrl && target.src.includes('/thumbnail.jpg')) {
                    target.src = fallbackPhotoUrl;
                    return;
                  }
                  setImageFailed(true);
                }}
              />
            </div>
          )}

          {((reviewData.photos?.length ?? 0) > 1 || (reviewData.videos?.length ?? 0) > 0) && (
            <div className="grid grid-cols-2 gap-2">
              {(reviewData.photos ?? []).slice(1).map((src, i) => (
                <a key={`p-${i}`} href={src} target="_blank" rel="noreferrer" className="rounded-xl overflow-hidden" style={{ aspectRatio: '1', background: 'var(--neutral-100)' }}>
                  <img src={src} alt={`Photo ${i + 2} from the show`} className="w-full h-full object-cover" />
                </a>
              ))}
              {(reviewData.videos ?? []).map((src, i) => (
                <video key={`v-${i}`} src={src} controls playsInline className="rounded-xl w-full bg-black" style={{ aspectRatio: '1' }} />
              ))}
            </div>
          )}

          {/* Category breakdown: only what they actually scored or wrote. */}
          {categoryRows.length > 0 && (
            <section className="flex flex-col" style={{ gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17, lineHeight: '22px', fontWeight: 600, color: 'var(--neutral-900)' }}>How it rated</h2>
              <div
                className="flex flex-col"
                style={{ gap: 16, padding: 16, borderRadius: 12, border: '1px solid var(--neutral-200)', background: 'var(--neutral-0)' }}
              >
                {categoryRows.map((row) => (
                  <div key={row.key} className="flex flex-col" style={{ gap: 4 }}>
                    <div className="flex items-baseline justify-between" style={{ gap: 12 }}>
                      <span style={{ fontSize: 15, lineHeight: '20px', fontWeight: 600, color: 'var(--neutral-900)' }}>{row.label}</span>
                      {row.score != null && (
                        <span style={{ fontSize: 15, lineHeight: '20px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--neutral-900)' }}>
                          {row.score.toFixed(1)}
                        </span>
                      )}
                    </div>
                    {row.note && (
                      <p style={{ margin: 0, fontSize: 15, lineHeight: '22px', color: 'var(--neutral-600)' }}>{row.note}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {priceLine && (
            <p style={{ margin: 0, fontSize: 15, lineHeight: '20px', color: 'var(--neutral-600)', fontVariantNumeric: 'tabular-nums' }}>
              {priceLine}
            </p>
          )}

          {reviewData.setlist && <SetlistDisplay setlist={reviewData.setlist} type="api" />}
          {customSongs && <SetlistDisplay customSetlist={customSongs} type="custom" />}

          {notice && (
            <p role={notice.error ? 'alert' : 'status'} style={{ margin: 0, fontSize: 15, lineHeight: '20px', color: notice.error ? 'var(--status-error-500)' : 'var(--neutral-600)' }}>
              {notice.text}
            </p>
          )}

          {/* Actions */}
          <div className="flex items-center" style={{ gap: 8 }}>
            <Button
              variant="secondary-neutral"
              className="flex items-center gap-2 flex-1"
              style={{
                height: 44,
                fontVariantNumeric: 'tabular-nums',
                ...(isLiked ? { color: 'var(--brand-pink-500)', borderColor: 'var(--brand-pink-500)' } : { color: 'var(--neutral-900)' }),
              }}
              onClick={handleLike}
              disabled={isLiking || !currentUserId}
              aria-pressed={isLiked}
            >
              <ThumbsUp className={cn('w-4 h-4', isLiked && 'fill-current')} aria-hidden="true" />
              <span style={{ fontSize: 15, fontWeight: 500 }}>{likesCount > 0 ? `${likesCount} helpful` : 'Helpful'}</span>
            </Button>

            <Button
              variant="secondary-neutral"
              className="flex items-center gap-2 flex-1"
              style={{ height: 44, color: 'var(--neutral-900)', fontVariantNumeric: 'tabular-nums' }}
              onClick={handleComment}
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              <span style={{ fontSize: 15, fontWeight: 500 }}>
                {commentsCount > 0 ? `${commentsCount} ${commentsCount === 1 ? 'comment' : 'comments'}` : 'Comment'}
              </span>
            </Button>

            <Button
              variant="secondary-neutral"
              className="shrink-0"
              style={{ width: 44, height: 44, padding: 0, color: 'var(--neutral-900)' }}
              onClick={handleShare}
              aria-label="Share review"
            >
              <Share2 className="w-5 h-5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      {/* Comments Modal */}
      {commentsModalOpen && (
        <ReviewCommentsModal
          reviewId={reviewId}
          isOpen={commentsModalOpen}
          onClose={() => {
            setCommentsModalOpen(false);
            setFocusCommentId(null);
          }}
          currentUserId={currentUserId}
          onCommentAdded={handleCommentAdded}
          onCommentsLoaded={handleCommentsLoaded}
          focusCommentId={focusCommentId}
        />
      )}

      {/* Share Modal */}
      {shareModalOpen && reviewData && (
        <ReviewShareModal
          review={{
            id: reviewData.id,
            user_id: reviewData.user_id,
            event_id: (reviewData as any).event_id || '',
            rating: reviewData.rating || 0,
            review_text: reviewData.review_text || '',
            is_public: (reviewData as any).is_public !== false,
            created_at: reviewData.created_at,
            updated_at: reviewData.created_at,
            likes_count: likesCount,
            comments_count: commentsCount,
            shares_count: 0,
            is_liked_by_user: isLiked,
            reaction_emoji: '',
            photos: reviewData.photos || [],
            videos: [],
            mood_tags: [],
            genre_tags: [],
            context_tags: [],
            artist_name: reviewData.event_info?.artist_name,
            artist_id: (reviewData as any).artist_id,
            venue_name: reviewData.event_info?.venue_name,
            venue_id: (reviewData as any).venue_id,
          } as ReviewWithEngagement}
          currentUserId={currentUserId || ''}
          isOpen={shareModalOpen}
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {blockModalOpen && reviewData && (
        <BlockUserModal
          open
          onClose={() => setBlockModalOpen(false)}
          user={{ id: reviewData.user_id, name: reviewData.author?.name || 'this user' }}
          onBlockToggled={onBack}
        />
      )}

      {/* Report Modal */}
      {reportModalOpen && reviewData && (
        <ReportContentModal
          open={reportModalOpen}
          onClose={() => setReportModalOpen(false)}
          contentType="review"
          contentId={reviewId}
          contentTitle={reviewData.event_info?.artist_name && reviewData.event_info?.venue_name
            ? `${reviewData.event_info.artist_name} at ${reviewData.event_info.venue_name}`
            : reviewData.event_info?.artist_name || 'Review'}
          onReportSubmitted={() => {
            setReportModalOpen(false);
            setNotice({ error: false, text: 'Thanks for the report. We will look at this review.' });
          }}
        />
      )}

      {/* Delete Confirm Modal (matches chat delete styling) */}
      {deleteConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{
            backgroundColor: 'rgba(0, 0, 0, 0.30)',
            paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
            paddingRight: 'var(--spacing-screen-margin-x, 20px)',
          }}
          onMouseDown={() => {
            closeDeleteModal();
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 460,
              backgroundColor: 'var(--neutral-50)',
              borderRadius: 'var(--radius-corner, 10px)',
              boxShadow: '0 4px 12px 0 var(--shadow-color)',
              position: 'relative',
              paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
              paddingRight: 'var(--spacing-screen-margin-x, 20px)',
              paddingTop: 'var(--spacing-grouped, 24px)',
              paddingBottom: 'var(--spacing-grouped, 24px)',
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Close X button in top right */}
            <button
              onClick={() => closeDeleteModal()}
              style={{
                position: 'absolute',
                top: 'var(--spacing-grouped, 24px)',
                right: 'var(--spacing-screen-margin-x, 20px)',
                width: '44px',
                height: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                margin: 0,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
              }}
              aria-label="Close dialog"
              type="button"
              disabled={isDeleting}
            >
              <X size={24} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
            </button>

            {/* Title */}
            <h2
              style={{
                fontFamily: 'var(--font-family)',
                fontSize: 'var(--typography-body-size, 20px)',
                fontWeight: 'var(--typography-bold-weight, 700)',
                lineHeight: 'var(--typography-body-line-height, 1.5)',
                color: 'var(--neutral-900)',
                margin: 0,
                marginBottom: 'var(--spacing-small, 12px)',
                paddingRight: '44px', // Account for X button space
              }}
            >
              Are you sure you want to delete this post?
            </h2>

            {/* Subtitle */}
            <p
              style={{
                fontFamily: 'var(--font-family)',
                fontSize: 'var(--typography-meta-size, 16px)',
                fontWeight: 'var(--typography-meta-weight, 500)',
                lineHeight: 'var(--typography-meta-line-height, 1.5)',
                color: 'var(--neutral-600)',
                margin: 0,
                marginBottom: 'var(--spacing-small, 12px)',
              }}
            >
              This action cannot be undone
            </p>

            {notice?.error && (
              <p role="alert" className="text-sm" style={{ color: 'var(--status-error-500)', margin: '0 0 12px' }}>{notice.text}</p>
            )}

            {/* Delete Button */}
            <Button
              className="btn-synth-primary w-full"
              onClick={confirmDelete}
              disabled={isDeleting}
              style={{
                backgroundColor: 'var(--status-error-500)',
                color: 'var(--on-accent)',
                height: 'var(--size-input-height, 44px)',
                boxShadow: '0 4px 4px 0 var(--shadow-color)',
              }}
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
