import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { ArtistFollowService } from '@/services/artistFollowService';
import { ShareService } from '@/services/shareService';

export type GlobalDetailModalState =
  | { open: false }
  | { open: true; type: 'artist'; artistId: string; artistName: string }
  | { open: true; type: 'venue'; venueId: string; venueName: string }
  | { open: true; type: 'profile'; userId: string; userName: string };

const PENDING_KEY = 'synth:openDetail';

/** For /artist/:id and /venue/:id links: the main app opens this once it is loaded and signed in. */
export function setPendingDetail(event: 'open-artist-card' | 'open-venue-card', detail: Record<string, string>) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ event, detail }));
  } catch {
    // Storage blocked: the link lands on Home.
  }
}

export function useGlobalDetailModal(
  userId: string | undefined,
  handleEventClickFromVenue: (eventId: string) => void,
) {
  const [detailModal, setDetailModal] = useState<GlobalDetailModalState>({ open: false });
  const [manualArtistDetail, setManualArtistDetail] = useState<{
    open: boolean;
    artistId?: string;
    artistName?: string;
    following?: boolean;
  }>({ open: false });
  const [isEventDetailsOpen, setIsEventDetailsOpen] = useState(false);

  useEffect(() => {
    const openArtist = async (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      let artistId: string | null = detail.artistId || null;
      let artistName: string = detail.artistName || '';

      if (artistId && !artistName) {
        try {
          const { data, error: queryError } = await supabase.from('artists').select('name').eq('id', artistId).maybeSingle();
          if (queryError) console.warn('[useGlobalDetailModal] data query failed', queryError);
          if (data?.name) artistName = data.name;
        } catch {
          // Non-fatal; modal can still open with fallback name
        }
      }

      if (!artistId && artistName) {
        try {
          const { data, error: queryError2 } = await supabase.from('artists').select('id, name').ilike('name', artistName).limit(1).maybeSingle();
          if (queryError2) console.warn('[useGlobalDetailModal] data query failed', queryError2);
          if (data?.id) artistId = data.id;
          if (data?.name) artistName = data.name;
        } catch {
          // Ignore
        }
      }

      if (artistId) {
        try {
          const { data: artistRow, error: artistRowError } = await supabase
            .from('artists')
            .select('id, name, identifier')
            .eq('id', artistId)
            .maybeSingle();
          if (artistRowError) console.warn('[useGlobalDetailModal] artistRow query failed', artistRowError);

          if (artistRow?.identifier?.startsWith('manual:')) {
            if (!userId) return;
            const following = await ArtistFollowService.isFollowingArtist(artistId, userId);
            setManualArtistDetail({
              open: true,
              artistId,
              artistName: artistRow.name || artistName || 'Artist',
              following,
            });
            return;
          }
        } catch (error) {
          console.error('Error fetching manual artist row:', error);
          // Continue to open the standard modal even if the manual check fails
        }

        setDetailModal({
          open: true,
          type: 'artist',
          artistId,
          artistName: artistName || 'Artist',
        });
      }
    };

    const openVenue = async (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      let venueId: string | null = detail.venueId || null;
      let venueName: string = detail.venueName || '';

      if (venueId && !venueName) {
        try {
          const { data, error: queryError3 } = await supabase.from('venues').select('name').eq('id', venueId).maybeSingle();
          if (queryError3) console.warn('[useGlobalDetailModal] data query failed', queryError3);
          if (data?.name) venueName = data.name;
        } catch {
          // Non-fatal
        }
      }

      if (!venueId && venueName) {
        try {
          const { data, error: queryError4 } = await supabase.from('venues').select('id, name').ilike('name', venueName).limit(1).maybeSingle();
          if (queryError4) console.warn('[useGlobalDetailModal] data query failed', queryError4);
          if (data?.id) venueId = data.id;
          if (data?.name) venueName = data.name;
        } catch {
          // Ignore
        }
      }

      if (venueId) {
        setDetailModal({
          open: true,
          type: 'venue',
          venueId,
          venueName: venueName || 'Venue',
        });
      }
    };

    const handleEventDetailsOpen = () => setIsEventDetailsOpen(true);
    const handleEventDetailsClose = () => setIsEventDetailsOpen(false);
    const handleOpenEventDetails = (e: Event) => {
      const detail = (e as CustomEvent).detail as { eventId?: string };
      if (detail?.eventId) {
        setDetailModal({ open: false });
        handleEventClickFromVenue(detail.eventId);
      }
    };

    window.addEventListener('open-artist-card', openArtist as EventListener);
    window.addEventListener('open-venue-card', openVenue as EventListener);
    window.addEventListener('event-details-open', handleEventDetailsOpen as EventListener);
    window.addEventListener('event-details-close', handleEventDetailsClose as EventListener);
    window.addEventListener('open-event-details', handleOpenEventDetails as EventListener);

    if (userId) {
      try {
        const pending = sessionStorage.getItem(PENDING_KEY);
        sessionStorage.removeItem(PENDING_KEY);
        if (pending) {
          const { event, detail } = JSON.parse(pending);
          window.dispatchEvent(new CustomEvent(event, { detail }));
        }
      } catch {
        // Nothing pending, or storage blocked.
      }
    }
    return () => {
      window.removeEventListener('open-artist-card', openArtist as EventListener);
      window.removeEventListener('open-venue-card', openVenue as EventListener);
      window.removeEventListener('event-details-open', handleEventDetailsOpen as EventListener);
      window.removeEventListener('event-details-close', handleEventDetailsClose as EventListener);
      window.removeEventListener('open-event-details', handleOpenEventDetails as EventListener);
    };
  }, [handleEventClickFromVenue, userId]);

  const handleCloseGlobalDetail = useCallback(() => setDetailModal({ open: false }), []);

  const handleShareGlobalDetail = useCallback(async () => {
    if (!detailModal.open) return;
    try {
      if (detailModal.type === 'artist') {
        await ShareService.shareArtist(
          detailModal.artistId,
          `${detailModal.artistName} on Synth`,
          `Check out ${detailModal.artistName} on Synth.`,
        );
      } else if (detailModal.type === 'venue') {
        await ShareService.shareVenue(
          detailModal.venueId,
          `${detailModal.venueName} on Synth`,
          `Check out ${detailModal.venueName} on Synth.`,
        );
      }
    } catch (error) {
      console.error('Error sharing detail:', error);
    }
  }, [detailModal]);

  const closeManualArtistDetail = useCallback(() => setManualArtistDetail({ open: false }), []);

  const toggleManualArtistFollow = useCallback(async () => {
    if (!userId || !manualArtistDetail.artistId) return;
    const currentlyFollowing = manualArtistDetail.following === true;
    try {
      await ArtistFollowService.setArtistFollow(userId, manualArtistDetail.artistId, !currentlyFollowing);
      setManualArtistDetail((prev) =>
        prev.open ? { ...prev, following: !currentlyFollowing } : prev,
      );
    } catch (error) {
      console.error('Error toggling manual artist follow:', error);
    }
  }, [userId, manualArtistDetail]);

  return {
    detailModal,
    setDetailModal,
    manualArtistDetail,
    isEventDetailsOpen,
    handleCloseGlobalDetail,
    handleShareGlobalDetail,
    closeManualArtistDetail,
    toggleManualArtistFollow,
  };
}
