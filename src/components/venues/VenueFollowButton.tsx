import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MapPin, MapPinned, Loader2 } from 'lucide-react';
import { VenueFollowService } from '@/services/venueFollowService';
import { VerifiedChatService } from '@/services/verifiedChatService';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { trackInteraction } from '@/services/interactionTrackingService';

interface VenueFollowButtonProps {
  venueId: string;
  venueName: string;
  userId: string;
  variant?: 'default' | 'outline' | 'ghost' | 'secondary';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  showFollowerCount?: boolean;
  className?: string;
  onFollowChange?: (isFollowing: boolean) => void;
}

/**
 * Venue follow button component
 * Handles following/unfollowing venues with real-time updates
 */
export function VenueFollowButton({
  venueId,
  venueName,
  userId,
  variant = 'outline',
  size = 'sm',
  showFollowerCount = false,
  className,
  onFollowChange
}: VenueFollowButtonProps) {
  const [isFollowing, setIsFollowing] = useState(false);
  const [followerCount, setFollowerCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
// Load follow status and stats
  const loadFollowStatus = React.useCallback(async () => {
    if (!userId || !venueId) return;

    try {
      const stats = await VenueFollowService.getVenueFollowStats(venueId, userId);

      setIsFollowing(stats.is_following);
      setFollowerCount(stats.follower_count);
    } catch (error) {
      console.error('Error loading venue follow status:', error);
    }
  }, [venueId, userId]);

  useEffect(() => {
    void loadFollowStatus();
  }, [loadFollowStatus]);

  // Subscribe to real-time follow changes
  useEffect(() => {
    if (!userId) return;

    const channel = VenueFollowService.subscribeToVenueFollows(
      userId,
      (follow, event) => {
        // DELETE payloads carry no venue, so any unfollow re-reads this venue's status.
        // Re-reading (not +1/-1) also stops our own click from being counted twice.
        if (event === 'DELETE' || follow.venue_id === venueId) {
          void loadFollowStatus();
        }
      }
    );

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [userId, venueId, loadFollowStatus]);

  const handleToggleFollow = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!userId) {
      return;
    }

    setLoading(true);
    setFailed(false);

    try {
      const newIsFollowing = !isFollowing;
      await VenueFollowService.setVenueFollow(userId, venueId, newIsFollowing);
      setIsFollowing(newIsFollowing);
      setFollowerCount(prev => newIsFollowing ? prev + 1 : Math.max(0, prev - 1));
      onFollowChange?.(newIsFollowing);

      // Following also joins the venue's verified chat; the follow stands if that fails.
      if (newIsFollowing) {
        await VerifiedChatService.joinOrOpenVerifiedChat('venue', venueId, venueName, userId)
          .catch((error) => console.error('Error joining venue verified chat (non-fatal):', error));
      }
    } catch (error) {
      console.error('Error toggling venue follow:', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // Don't render if no userId or venueName provided
  if (!userId) {
    console.warn('⚠️ VenueFollowButton: No userId provided, not rendering');
    return null;
  }

  if (!venueName) {
    console.warn('⚠️ VenueFollowButton: No venueName provided, not rendering');
    return null;
  }

  return (
    <>
    <Button
      variant={isFollowing ? 'default' : variant}
      size={size}
      className={cn('gap-2', className)}
      onClick={handleToggleFollow}
      disabled={loading}
      data-venue-name={venueName}
      data-testid="venue-follow-button"
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : isFollowing ? (
        <MapPinned className="h-4 w-4" />
      ) : (
        <MapPin className="h-4 w-4" />
      )}
      <span>
        {isFollowing ? 'Following' : 'Follow'}
        {showFollowerCount && followerCount > 0 && ` (${followerCount})`}
      </span>
    </Button>
    {failed ? <p role="alert" className="text-sm text-destructive">Could not save. Please try again.</p> : null}
    </>
  );
}

