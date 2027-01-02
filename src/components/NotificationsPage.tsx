import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Bell,
  Heart,
  MessageCircle,
  UserPlus,
  Calendar,
  Star,
  Users,
  Check,
  X,
  ChevronLeft,
  Award,
  Stamp,
} from 'lucide-react';
import {
  acceptFriendRequest as acceptFriendRequestShared,
  declineFriendRequest as declineFriendRequestShared,
  deleteFriendRequestNotificationsByRequestId,
  fallbackNotificationTarget,
  friendIdFromNotification,
  isRewindNotification,
  isStoredNotificationId,
  NOTIFICATIONS_PAGE_SIZE,
  reviewInviteFromData,
} from '@synth/shared';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { NotificationService } from '@/services/notificationService';
import type { NotificationWithDetails } from '@/types/notifications';
import { useViewTracking } from '@/hooks/useViewTracking';
import { SynthLoadingScreen } from '@/components/ui/SynthLoader';
import PageShell from '@/components/layout/PageShell';


interface NotificationsPageProps {
  currentUserId: string;
  onBack: () => void;
  onNavigateToProfile?: (userId?: string, tab?: 'timeline' | 'interested' | 'passport') => void;
  /** Says whether the show opened, so a tap that leads nowhere can explain itself. */
  onNavigateToEvent?: (eventId: string) => Promise<'opened' | 'missing' | 'failed'>;
  onNavigateToArtist?: (artistId: string) => void;
  onNavigateToVenue?: (venueName: string) => void;
  onNavigateToChat?: (chatId: string) => void;
  onNavigateToReview?: (reviewId: string, commentId?: string) => void;
  onNavigateToDiscover?: () => void;
  onNavigateToVerification?: () => void;
  filter?: 'friends_only' | 'exclude_friends';
}

export const NotificationsPage = ({ 
  currentUserId, 
  onBack,
  onNavigateToProfile,
  onNavigateToEvent,
  onNavigateToArtist,
  onNavigateToVenue,
  onNavigateToChat,
  onNavigateToReview,
  onNavigateToDiscover,
  onNavigateToVerification,
  filter,
}: NotificationsPageProps) => {
  // Track notifications view
  useViewTracking('view', 'notifications', { source: 'notifications' });

  const queryClient = useQueryClient();
  const { sessionExpired } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  // Shown inside that notification's card, or above the list for "Mark all read".
  const [actionError, setActionError] = useState<{ id: string; text: string } | null>(null);

  // A ref, not part of the query key, so loading older ones keeps the rows already on screen.
  const limitRef = useRef(NOTIFICATIONS_PAGE_SIZE);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');

  const { data: notificationsData, isLoading: loading, isError, isFetching, refetch: fetchNotifications } = useQuery({
    queryKey: ['notifications', 'list', currentUserId, filter],
    queryFn: async () => {
      const limit = limitRef.current;
      // Filtered in the database: 50 newer updates must not push an unread friend row off Friends.
      const result = await NotificationService.getNotifications({ limit, page: filter });
      const hasOlder = result.total > limit;
      let filtered = result.notifications;

      // Auto-clean stale friend_request notifications where the request is no longer pending
      // (friendship was already accepted/declined via another path and the notification wasn't cleaned up)
      const friendRequestNotifs = filtered.filter(n => n.type === 'friend_request');
      if (friendRequestNotifs.length > 0) {
        const requestIds = friendRequestNotifs
          .map(n => (n.data as any)?.request_id)
          .filter(Boolean);

        if (requestIds.length > 0) {
          // Requests live in user_relationships. The old `friend_requests` table doesn't exist, so the
          // failed lookup made every request look resolved and deleted them all unseen.
          const { data: existingRequests, error: requestsError } = await supabase
            .from('user_relationships')
            .select('id, status')
            .in('id', requestIds);

          const pendingIds = new Set(
            (existingRequests || []).filter(r => r.status === 'pending').map(r => String(r.id))
          );

          // Only delete when we can positively confirm the request is resolved — a missing
          // request_id (e.g. share-link referral notifications, which aren't tied to a formal
          // friend_requests row) must NOT be treated as stale, or it gets deleted before the
          // user ever sees it. A failed lookup confirms nothing, so it deletes nothing.
          const staleNotifs = requestsError ? [] : friendRequestNotifs.filter(n => {
            const reqId = (n.data as any)?.request_id;
            return !!reqId && !pendingIds.has(String(reqId));
          });
          // The database writes two notifications per request; drop the extra copy.
          const seenReq = new Set<string>();
          for (const n of friendRequestNotifs) {
            const reqId = String((n.data as any)?.request_id ?? '');
            if (!reqId || !pendingIds.has(reqId)) continue;
            if (seenReq.has(reqId)) staleNotifs.push(n);
            else seenReq.add(reqId);
          }

          if (staleNotifs.length > 0) {
            // Silently delete stale notifications from DB
            await supabase
              .from('notifications')
              .delete()
              .in('id', staleNotifs.map(n => n.id));

            const staleIds = new Set(staleNotifs.map(n => n.id));
            filtered = filtered.filter(n => !staleIds.has(n.id));
          }
        }
      }

      // The menu badge counts pending requests, but a request can lack a notification
      // (old rows, or older than the rows loaded). Show every pending request.
      if (filter !== 'exclude_friends' && currentUserId) {
        const listed = new Set(
          filtered.filter(n => n.type === 'friend_request').map(n => String((n.data as any)?.request_id ?? ''))
        );
        const { data: pending, error: pendingError } = await supabase
          .from('user_relationships')
          .select('id, user_id, created_at')
          .eq('related_user_id', currentUserId)
          .eq('relationship_type', 'friend')
          .eq('status', 'pending');
        // On Friends, an unanswered lookup would read as "no requests".
        if (pendingError && filter === 'friends_only') throw pendingError;
        const missing = (pending ?? []).filter(r => !listed.has(String(r.id)));
        if (missing.length) {
          const { data: senders } = await supabase
            .from('users')
            .select('user_id, name')
            .in('user_id', missing.map(r => r.user_id));
          const nameOf = (id: string) => senders?.find(s => s.user_id === id)?.name || 'Someone';
          filtered = [
            ...filtered,
            ...missing.map(r => ({
              id: `pending-${r.id}`,
              user_id: currentUserId,
              type: 'friend_request' as const,
              title: 'New Friend Request',
              message: `${nameOf(r.user_id)} wants to connect with you!`,
              actor_user_id: r.user_id,
              created_at: r.created_at,
              is_read: true,
              data: { request_id: r.id, sender_id: r.user_id },
            })),
          ].sort((a, b) => b.created_at.localeCompare(a.created_at));
        }
      }

      // Older unread rows count in the menu badge, so they must count here too: otherwise
      // "Mark all read" is missing and the badge can never be cleared.
      const loadedUnread = filtered.filter(n => !n.is_read).length;
      const unread = hasOlder ? await NotificationService.countUnread(currentUserId, filter) : null;
      return { notifications: filtered, unreadCount: Math.max(loadedUnread, unread ?? 0), hasOlder };
    },
    enabled: !!currentUserId && !sessionExpired,
    staleTime: 30 * 1000,
    // Same rhythm as the menu badge, which otherwise goes up while this list stays as it was.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const showOlder = async () => {
    const before = limitRef.current;
    limitRef.current = before + NOTIFICATIONS_PAGE_SIZE;
    setOlder('loading');
    // A refresh already under way would answer with the old, shorter list.
    const { isError: failed } = await fetchNotifications({ cancelRefetch: true });
    if (failed) limitRef.current = before;
    setOlder(failed ? 'failed' : 'idle');
  };

  const notifications = notificationsData?.notifications ?? [];
  const unreadCount = notificationsData?.unreadCount ?? 0;
  const headerTitle = filter === 'friends_only' ? 'Friends' : 'Notifications';

  const unreadQueryKey = ['notifications', 'unread', currentUserId];
  const listQueryKey = ['notifications', 'list', currentUserId, filter];

  // Read state is a local flag, so flip the cache before the network settles. Invalidating
  // alone left the cards looking unread for seconds: the unread badge refetches one cached
  // count, while this list's queryFn runs auth.getUser + two cleanup deletes + the select
  // back to back. Same invalidation still runs after, so the server stays the source of
  // truth and a failed write is corrected by the refetch.
  const revalidateNotifications = () => {
    queryClient.invalidateQueries({ queryKey: unreadQueryKey });
    queryClient.invalidateQueries({ queryKey: listQueryKey });
  };

  const markAsRead = async (notificationId: string) => {
    if (!isStoredNotificationId(notificationId)) return;
    queryClient.setQueryData<typeof notificationsData>(listQueryKey, (old) =>
      old
        ? {
            ...old,
            notifications: old.notifications.map((n) =>
              n.id === notificationId ? { ...n, is_read: true } : n
            ),
            unreadCount: Math.max(0, old.unreadCount - (old.notifications.some((n) => n.id === notificationId && !n.is_read) ? 1 : 0)),
          }
        : old
    );
    try {
      await NotificationService.markAsRead(notificationId);
    } catch (error) {
      console.error('Error marking notification as read:', error);
    } finally {
      revalidateNotifications();
    }
  };

  const markAllAsRead = async () => {
    setActionError(null);
    queryClient.setQueryData<typeof notificationsData>(listQueryKey, (old) =>
      old
        ? { ...old, notifications: old.notifications.map((n) => ({ ...n, is_read: true })), unreadCount: 0 }
        : old
    );
    try {
      await NotificationService.markAllAsRead(filter);
    } catch (error) {
      setActionError({ id: 'ALL', text: "Couldn't mark these as read. Please try again." });
      console.error('Error marking all notifications as read:', error);
    } finally {
      revalidateNotifications();
    }
  };

  const deleteFriendRequestNotification = async (requestId: string): Promise<void> => {
    const { ok, error } = await deleteFriendRequestNotificationsByRequestId(
      supabase,
      currentUserId,
      requestId
    );
    if (!ok && error) {
      throw new Error(error);
    }
  };

  const answerFriendRequest = async (notification: NotificationWithDetails, accept: boolean) => {
    const requestId = String(notification.data?.request_id ?? '');
    if (!requestId || busyId) return;

    setBusyId(notification.id);
    setActionError(null);
    try {
      const answer = accept ? acceptFriendRequestShared : declineFriendRequestShared;
      const result = await answer(supabase, requestId);
      if (!result.ok) throw new Error(result.error);

      try {
        await deleteFriendRequestNotification(requestId);
      } catch (deleteError) {
        console.error('Failed to delete notification, but continuing:', deleteError);
      }
      await fetchNotifications();
      window.dispatchEvent(new CustomEvent('synth-notifications-read')); // refreshes the menu badge
    } catch (error) {
      console.error('Error answering friend request:', error);
      setActionError({
        id: notification.id,
        text: `Couldn't ${accept ? 'accept' : 'decline'} this request. Please try again.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'friend_request':
        return <UserPlus className="w-4 h-4" />;
      case 'friend_tagged_in_review':
        return <Users className="w-4 h-4" />;
      case 'event_interest':
        return <Heart className="w-4 h-4" />;
      case 'review_liked':
        return <Star className="w-4 h-4" />;
      case 'review_commented':
      case 'comment_replied':
        return <MessageCircle className="w-4 h-4" />;
      case 'artist_new_event':
      case 'venue_new_event':
      case 'bucket_list_new_event':
      case 'event_reminder':
      case 'event_reminder_1_week':
      case 'event_reminder_3_days':
      case 'event_reminder_1_day':
        return <Calendar className="w-4 h-4" />;
      case 'event_reminder_day_after':
        return <Star className="w-4 h-4" />;
      case 'stamp_unlocked':
        return <Stamp className="w-4 h-4" />;
      case 'achievement_unlocked':
        return <Award className="w-4 h-4" />;
      case 'verification_status':
        return <Award className="w-4 h-4" />;
      default:
        return <Bell className="w-4 h-4" />;
    }
  };

  const getNotificationColor = (type: string) => {
    switch (type) {
      case 'friend_request':
        return 'text-blue-600';
      case 'event_interest':
        return 'text-red-600';
      case 'review_liked':
        return 'text-yellow-600';
      case 'review_commented':
      case 'comment_replied':
        return 'text-green-600';
      case 'event_reminder':
      case 'event_reminder_1_week':
      case 'event_reminder_3_days':
      case 'event_reminder_1_day':
        return 'text-purple-600';
      case 'event_reminder_day_after':
        return 'text-yellow-600';
      case 'stamp_unlocked':
      case 'achievement_unlocked':
        return 'text-amber-600';
      case 'verification_status':
        return 'text-emerald-600';
      default:
        return 'var(--neutral-600)';
    }
  };

  const formatTimeAgo = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInMinutes = Math.floor((now.getTime() - date.getTime()) / (1000 * 60));
    
    if (diffInMinutes < 1) return 'Just now';
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    if (diffInMinutes < 1440) return `${Math.floor(diffInMinutes / 60)}h ago`;
    return `${Math.floor(diffInMinutes / 1440)}d ago`;
  };

  const openEvent = async (notification: NotificationWithDetails, eventId: string) => {
    setActionError(null);
    const result = await onNavigateToEvent?.(eventId);
    if (result === 'missing') setActionError({ id: notification.id, text: 'This show is no longer on Synth.' });
    if (result === 'failed') setActionError({ id: notification.id, text: "Couldn't open this show. Please try again." });
  };

  const handleNotificationClick = async (notification: NotificationWithDetails) => {
    // Mark as read first (don't await, navigate immediately)
    markAsRead(notification.id);

    const data = notification.data as any;

    // Synth Rewind announcement (hosted web experience — no App Store update required).
    if (isRewindNotification(data)) {
      window.location.assign(typeof data?.url === 'string' ? data.url : '/rewind/2026');
      return;
    }

    // Navigate based on notification type and available data
    switch (notification.type) {
      case 'artist_new_event':
        // Prioritize navigating to event if available (more specific)
        if (data?.event_id && onNavigateToEvent) {
          void openEvent(notification, data.event_id);
        } else if (data?.artist_id && onNavigateToArtist) {
          // Navigate to artist page
          onNavigateToArtist(data.artist_id);
        } else if (notification.artist_name && onNavigateToArtist) {
          // Try to search for artist by name (fallback)
          // For now, navigate using the name as ID (route will handle lookup)
          onNavigateToArtist(notification.artist_name);
        }
        break;

      case 'venue_new_event':
        // The show itself; the venue only when there is no show. Opening both left Back on the wrong page.
        if (data?.event_id && onNavigateToEvent) {
          void openEvent(notification, data.event_id);
        } else {
          const venue = data?.venue_id || notification.venue_name || data?.venue_name;
          if (venue) onNavigateToVenue?.(venue);
        }
        break;

      case 'friend_tagged_in_review':
        // MainApp opens the review form for the same artist, venue and night.
        {
          const invite = reviewInviteFromData(data);
          if (invite.artistId && invite.venueId) {
            window.dispatchEvent(
              new CustomEvent('open-review-invite', {
                detail: {
                  artist_id: invite.artistId,
                  artist_name: invite.artistName,
                  venue_id: invite.venueId,
                  venue_name: invite.venueName,
                  event_date: invite.date,
                  attendees: data?.attendees,
                  review_id: invite.reviewId,
                },
              })
            );
          } else if (invite.reviewId) {
            onNavigateToReview?.(invite.reviewId);
          }
        }
        break;

      case 'event_reminder_day_after': {
        // Only sent to users who RSVP'd going. Open the review composer prefilled
        // rather than the event page — the whole point is "how was it?".
        if (data?.event_id) {
          // send_event_reminders() COALESCEs venue_name down to 'Unknown Venue'
          // and artist to ''. EventReviewForm turns any truthy name without an id
          // into a `manual-` selection, so passing the sentinel through would
          // prefill (and let the user submit) a venue literally named
          // "Unknown Venue". Drop both placeholders instead.
          const venueName = data.event_venue || notification.venue_name;
          const artistName = data.event_artist || notification.artist_name;
          window.dispatchEvent(
            new CustomEvent('open-review-modal', {
              detail: {
                event: {
                  id: data.event_id,
                  title: data.event_title || notification.event_title,
                  artist_id: data.artist_id,
                  artist_name: artistName || undefined,
                  venue_id: data.venue_id,
                  venue_name:
                    venueName && venueName !== 'Unknown Venue' ? venueName : undefined,
                  event_date: data.event_date,
                },
              },
            })
          );
        } else if (onNavigateToDiscover) {
          onNavigateToDiscover();
        }
        break;
      }

      case 'event_interest':
      case 'event_attendance_reminder':
      case 'event_reminder':
      case 'event_reminder_1_week':
      case 'event_reminder_3_days':
      case 'event_reminder_1_day':
      case 'friend_rsvp_going':
      case 'friend_rsvp_changed':
      case 'friend_review_posted':
      case 'friend_attended_same_event':
      case 'follows_new_events_summary':
      case 'friends_event_interest_summary':
      case 'bucket_list_new_events_summary':
        // Navigate to event or discover feed
        if (data?.event_id && onNavigateToEvent) {
          void openEvent(notification, data.event_id);
        } else if (notification.type === 'event_interest' && data?.interested_user_id && onNavigateToProfile) {
          // Merged "interested in N shows": open that friend's Interested tab.
          onNavigateToProfile(String(data.interested_user_id), 'interested');
        } else if (onNavigateToDiscover) {
          onNavigateToDiscover();
        } else if (notification.event_title) {
          console.log('Navigate to event:', notification.event_title);
        }
        break;

      case 'message':
      case 'chat_message':
        // Navigate to chat
        if (data?.chat_id && onNavigateToChat) {
          onNavigateToChat(data.chat_id);
        }
        break;

      case 'friend_request':
      case 'friend_accepted':
        // Navigate to profile
        if (data?.sender_id && onNavigateToProfile) {
          onNavigateToProfile(data.sender_id);
        } else if (data?.friend_id && onNavigateToProfile) {
          onNavigateToProfile(data.friend_id);
        } else if (data?.from_user_id && onNavigateToProfile) {
          onNavigateToProfile(data.from_user_id);
        } else if (notification.actor_user_id && onNavigateToProfile) {
          onNavigateToProfile(notification.actor_user_id);
        }
        break;

      case 'review_liked':
      case 'review_commented':
      case 'comment_replied': {
        const reviewId = data?.review_id || notification.review_id;
        const commentId =
          notification.type === 'review_liked'
            ? undefined
            : data?.comment_id || notification.comment_id;
        if (reviewId) {
          onNavigateToReview?.(reviewId, commentId || undefined);
          break;
        }
        if (data?.event_id && onNavigateToEvent) {
          void openEvent(notification, data.event_id);
        }
        break;
      }

      case 'week1_nudge':
      case 'reengagement':
        if (data?.event_id && onNavigateToEvent) {
          void openEvent(notification, data.event_id);
        } else if (onNavigateToDiscover) {
          onNavigateToDiscover();
        }
        break;

      case 'stamp_unlocked':
      case 'achievement_unlocked':
        // Own passport — stamps / achievements live under the profile passport tab.
        if (onNavigateToProfile) {
          onNavigateToProfile(undefined, 'passport');
        }
        break;

      case 'verification_status':
        onNavigateToVerification?.();
        break;

      default:
        {
          const target = fallbackNotificationTarget(data, notification.actor_user_id);
          if (target?.eventId) void openEvent(notification, target.eventId);
          else if (target?.userId) onNavigateToProfile?.(target.userId);
        }
        break;
    }
  };

  if (loading) {
    return (
      <SynthLoadingScreen
        text={filter === 'friends_only' ? 'Loading friends...' : 'Loading notifications...'}
      />
    );
  }

  return (
    <PageShell>
      <div
        style={{
          width: '100%',
          paddingTop: 'var(--spacing-small, 12px)',
        }}
      >
        {/* Content area with iOS padding */}
        <div style={{ padding: '16px' }}>
        {/* Page header — lives in the scrolling content instead of a separate fixed bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 'var(--spacing-grouped, 24px)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              aria-hidden="true"
              style={{
                width: 40,
                height: 40,
                borderRadius: 11,
                background: 'var(--gradient-brand, linear-gradient(135deg, #CC2486 0%, #8D1FF4 100%))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                boxShadow: '0 3px 8px rgba(204, 36, 134, 0.3)',
              }}
            >
              {filter === 'friends_only' ? (
                <UserPlus size={19} style={{ color: '#FFFDFA' }} />
              ) : (
                <Bell size={19} style={{ color: '#FFFDFA' }} />
              )}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h1
                  style={{
                    fontFamily: 'var(--font-family)',
                    fontSize: 'var(--typography-h1-size, 35px)',
                    fontWeight: 'var(--typography-h1-weight, 700)',
                    lineHeight: 'var(--typography-h1-line-height, 1.2)',
                    color: 'var(--neutral-900)',
                    margin: 0,
                  }}
                >
                  {headerTitle}
                </h1>
                {unreadCount > 0 && (
                  <div
                    style={{
                      backgroundColor: '#EF4444',
                      color: '#FFFDFA',
                      borderRadius: 999,
                      minWidth: 22,
                      height: 22,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 12,
                      fontWeight: 600,
                      paddingLeft: 6,
                      paddingRight: 6,
                      boxSizing: 'border-box',
                    }}
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </div>
                )}
              </div>
              <p
                style={{
                  fontFamily: 'var(--font-family)',
                  fontSize: 14,
                  color: 'var(--neutral-600)',
                  margin: '2px 0 0',
                }}
              >
                {filter === 'friends_only'
                  ? 'Friend requests and new friendships'
                  : 'Updates from friends and events you follow'}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {unreadCount > 0 && (
              <button
                onClick={markAllAsRead}
                type="button"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--spacing-inline, 6px)',
                  height: 'var(--size-button-height, 36px)',
                  padding: '0 var(--spacing-small, 12px)',
                  backgroundColor: 'var(--neutral-50)',
                  border: 'var(--border-brand)',
                  borderRadius: 'var(--radius-corner, 10px)',
                  color: 'var(--brand-pink-500)',
                  fontFamily: 'var(--font-family)',
                  fontSize: 14,
                  fontWeight: 'var(--typography-meta-weight, 500)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  transition: 'background-color 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'var(--brand-pink-050)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'var(--neutral-50)';
                }}
              >
                <Check size={16} style={{ color: 'var(--brand-pink-500)' }} />
                <span>Mark all read</span>
              </button>
            )}

            <button
              onClick={onBack}
              type="button"
              aria-label="Back"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 40,
                height: 40,
                flexShrink: 0,
                background: 'var(--neutral-50)',
                border: 'var(--border-default)',
                borderRadius: 'var(--radius-corner, 10px)',
                color: 'var(--neutral-900)',
                cursor: 'pointer',
                transition: 'background-color 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--neutral-100)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--neutral-50)';
              }}
            >
              <ChevronLeft size={20} />
            </button>
          </div>
        </div>

        {/* Notifications List */}
        {actionError?.id === 'ALL' && (
          <p role="alert" style={{ color: 'var(--status-error-500)', fontSize: 14, margin: '0 0 12px' }}>{actionError.text}</p>
        )}
        {isError && !notificationsData ? (
          <div role="alert" style={{
            backgroundColor: 'var(--neutral-50)',
            border: 'var(--border-default)',
            borderRadius: 'var(--radius-corner, 10px)',
            boxShadow: 'var(--shadow-default)',
            padding: 'var(--spacing-big-section, 60px) var(--spacing-grouped, 24px)',
            textAlign: 'center',
          }}>
            <p style={{ fontSize: 'var(--typography-meta-size, 16px)', color: 'var(--neutral-900)', margin: '0 0 16px' }}>
              {filter === 'friends_only' ? "Couldn't load your friend requests" : "Couldn't load your notifications"}
            </p>
            <Button variant="outline" disabled={isFetching} onClick={() => void fetchNotifications()}>
              {isFetching ? 'Loading...' : 'Try again'}
            </Button>
          </div>
        ) : notifications.length === 0 ? (
          <div style={{
            backgroundColor: 'var(--neutral-50)',
            border: 'var(--border-default)',
            borderRadius: 'var(--radius-corner, 10px)',
            boxShadow: 'var(--shadow-default)',
            padding: 'var(--spacing-big-section, 60px) var(--spacing-grouped, 24px)',
            textAlign: 'center',
          }}>
            {filter === 'friends_only' ? (
              <UserPlus size={48} style={{ color: 'var(--brand-pink-500)', margin: '0 auto 16px' }} />
            ) : (
              <Bell size={48} style={{ color: 'var(--brand-pink-500)', margin: '0 auto 16px' }} />
            )}
            <h3 style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-h2-size, 24px)',
              fontWeight: 'var(--typography-h2-weight, 700)',
              lineHeight: 'var(--typography-h2-line-height, 1.3)',
              color: 'var(--neutral-900)',
              margin: '0 0 var(--spacing-inline, 6px)',
            }}>
              {filter === 'friends_only' ? 'No friend activity' : 'No notifications yet'}
            </h3>
            <p style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-meta-size, 16px)',
              fontWeight: 'var(--typography-meta-weight, 500)',
              lineHeight: 'var(--typography-meta-line-height, 1.5)',
              color: 'var(--neutral-600)',
              margin: 0,
            }}>
              {filter === 'friends_only' 
                ? "Friend requests and new friendships will appear here."
                : "When you get event updates or review activity, they'll appear here."
              }
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {notifications.map((notification) => (
              <div
                key={notification.id}
                onClick={() => handleNotificationClick(notification)}
                style={{
                  backgroundColor: 'var(--neutral-50)',
                  border: !notification.is_read ? 'var(--border-brand)' : 'var(--border-default)',
                  borderRadius: 'var(--radius-corner, 10px)',
                  boxShadow: 'var(--shadow-default)',
                  padding: 'var(--spacing-small, 12px)',
                  cursor: 'pointer',
                  transition: 'box-shadow 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.boxShadow = 'var(--shadow-modal)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = 'var(--shadow-default)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 40,
                    height: 40,
                    backgroundColor: 'var(--brand-pink-050)',
                    borderRadius: 'var(--radius-corner, 10px)',
                    flexShrink: 0,
                  }}>
                    {React.cloneElement(getNotificationIcon(notification.type), {
                      style: { color: 'var(--brand-pink-500)', width: 20, height: 20 }
                    })}
                  </div>
                  
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <h4 style={{
                        fontFamily: 'var(--font-family)',
                        fontSize: 'var(--typography-meta-size, 16px)',
                        fontWeight: 700,
                        lineHeight: 'var(--typography-meta-line-height, 1.5)',
                        color: 'var(--neutral-900)',
                        margin: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        {notification.title}
                      </h4>
                      {!notification.is_read && (
                        <div 
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: 'var(--status-error-500)',
                            flexShrink: 0,
                            marginLeft: 8,
                          }}
                        />
                      )}
                    </div>
                    
                    <p style={{
                      fontFamily: 'var(--font-family)',
                      fontSize: 'var(--typography-meta-size, 16px)',
                      fontWeight: 'var(--typography-meta-weight, 500)',
                      lineHeight: 'var(--typography-meta-line-height, 1.5)',
                      color: 'var(--neutral-600)',
                      margin: '0 0 var(--spacing-inline, 6px)',
                    }}>
                      {notification.message}
                    </p>
                    
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{
                        whiteSpace: 'nowrap',
                        fontFamily: 'var(--font-family)',
                        fontSize: 'var(--typography-meta-size, 16px)',
                        fontWeight: 'var(--typography-meta-weight, 500)',
                        lineHeight: 'var(--typography-meta-line-height, 1.5)',
                        color: 'var(--neutral-600)',
                      }}>
                        {formatTimeAgo(notification.created_at)}
                      </span>
                      
                      {/* An invite from a share link has no request to answer: tapping opens the person. */}
                      {notification.type === 'friend_request' && (notification.data as any)?.request_id && (
                        // A click here never opens the profile, even while the buttons are disabled.
                        <div style={{ display: 'flex', gap: 8 }} onClick={(e) => e.stopPropagation()}>
                          <button
                            disabled={busyId !== null}
                            onClick={() => void answerFriendRequest(notification, true)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--spacing-inline, 6px)',
                              height: 'var(--size-button-height, 36px)',
                              padding: '0 var(--spacing-small, 12px)',
                              backgroundColor: 'var(--brand-pink-500)',
                              color: 'var(--on-accent)',
                              borderRadius: 'var(--radius-corner, 10px)',
                              border: 'none',
                              fontFamily: 'var(--font-family)',
                              fontSize: 'var(--typography-meta-size, 16px)',
                              fontWeight: 'var(--typography-meta-weight, 500)',
                              cursor: 'pointer',
                            }}
                          >
                            <Check size={14} />
                            Accept
                          </button>
                          <button
                            disabled={busyId !== null}
                            onClick={() => void answerFriendRequest(notification, false)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--spacing-inline, 6px)',
                              height: 'var(--size-button-height, 36px)',
                              padding: '0 var(--spacing-small, 12px)',
                              backgroundColor: 'var(--neutral-50)',
                              color: 'var(--neutral-900)',
                              borderRadius: 'var(--radius-corner, 10px)',
                              border: 'var(--border-default)',
                              fontFamily: 'var(--font-family)',
                              fontSize: 'var(--typography-meta-size, 16px)',
                              fontWeight: 'var(--typography-meta-weight, 500)',
                              cursor: 'pointer',
                            }}
                          >
                            <X size={14} />
                            Decline
                          </button>
                        </div>
                      )}
                      {notification.type === 'friend_accepted' && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              const data = notification.data as any;
                              const friendId = friendIdFromNotification(data, notification.actor_user_id);
                              const friendName = data?.friend_name || notification.actor_name || notification.title?.replace("You're now friends with ", '').replace('!', '') || 'Friend';
                              if (friendId) {
                                window.dispatchEvent(new CustomEvent('open-friend-match', {
                                  detail: { friendId, friendName, notificationId: notification.id },
                                }));
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--spacing-inline, 6px)',
                              height: 'var(--size-button-height, 36px)',
                              padding: '0 var(--spacing-small, 12px)',
                              backgroundColor: 'var(--brand-pink-500)',
                              color: 'var(--on-accent)',
                              borderRadius: 'var(--radius-corner, 10px)',
                              border: 'none',
                              fontFamily: 'var(--font-family)',
                              fontSize: 'var(--typography-meta-size, 16px)',
                              fontWeight: 'var(--typography-meta-weight, 500)',
                              cursor: 'pointer',
                            }}
                          >
                            <Users size={14} />
                            View Match
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              const data = notification.data as any;
                              const friendId = friendIdFromNotification(data, notification.actor_user_id);
                              if (friendId && onNavigateToProfile) {
                                onNavigateToProfile(friendId);
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 'var(--spacing-inline, 6px)',
                              height: 'var(--size-button-height, 36px)',
                              padding: '0 var(--spacing-small, 12px)',
                              backgroundColor: 'var(--neutral-50)',
                              color: 'var(--neutral-900)',
                              borderRadius: 'var(--radius-corner, 10px)',
                              border: 'var(--border-default)',
                              fontFamily: 'var(--font-family)',
                              fontSize: 'var(--typography-meta-size, 16px)',
                              fontWeight: 'var(--typography-meta-weight, 500)',
                              cursor: 'pointer',
                            }}
                          >
                            <UserPlus size={14} />
                            View Profile
                          </button>
                        </div>
                      )}
                    </div>
                    {actionError?.id === notification.id && (
                      <p role="alert" style={{ color: 'var(--status-error-500)', fontSize: 14, margin: '8px 0 0' }}>{actionError.text}</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {notificationsData?.hasOlder && (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                {older === 'failed' && (
                  <p role="alert" style={{ color: 'var(--status-error-500)', fontSize: 14, margin: '0 0 12px' }}>
                    Couldn't load older notifications. Please try again.
                  </p>
                )}
                <Button variant="outline" disabled={older === 'loading'} onClick={() => void showOlder()}>
                  {older === 'loading' ? 'Loading...' : 'Show older'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  </PageShell>
  );
};
