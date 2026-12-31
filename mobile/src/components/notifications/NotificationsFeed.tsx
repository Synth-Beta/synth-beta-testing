import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  ActivityIndicator,
} from 'react-native';
import { SynthText } from '../SynthText';
import { SynthTokens } from '../../tokens/SynthTokens';
import { isFriendsHubNotificationType, isStoredNotificationId, NOTIFICATIONS_PAGE_SIZE, resolveNotificationExpoPath } from '@synth/shared';
import { NotificationService, Notification } from '../../services/notificationService';
import { supabase } from '../../integrations/supabase/client';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, ChevronLeft, UserPlus, Heart, MessageSquare, Menu, Music2, MapPin, CheckCheck, Award, Stamp, CheckCircle } from 'lucide-react-native';
import { NotificationsSkeleton } from '../skeletons/NotificationsSkeleton';
import { LoadFailed } from '../LoadFailed';
import { showToast } from '../Toast';

const PINK = SynthTokens.colors.brandPink500;

function formatTimeAgo(createdAt: string | null | undefined): string {
  if (!createdAt) return '—';

  const date = new Date(createdAt);
  const time = date.getTime();
  if (Number.isNaN(time)) return '—';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export type NotificationsFeedProps = {
  /** When true, this is the dedicated Friend Requests screen (filtered list + title). */
  friendsOnly: boolean;
};

export function NotificationsFeed({ friendsOnly }: NotificationsFeedProps) {
  const channelSuffix = useRef(Math.random().toString(36).slice(2, 8)).current;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const limitRef = useRef(NOTIFICATIONS_PAGE_SIZE);
  const latestLoad = useRef(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [busyNotificationId, setBusyNotificationId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const title = friendsOnly ? 'Friends' : 'Notifications';

  /** Resolves to false when the list could not be read. */
  const loadNotifications = useCallback(async (userRefresh: boolean): Promise<boolean> => {
    // Only the newest load may write, so a slow short list can't replace a longer one.
    const run = ++latestLoad.current;
    const limit = limitRef.current;
    if (userRefresh) {
      setRefreshing(true);
    }
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      if (!user) {
        setNotifications([]);
        setUnreadCount(0);
        return true;
      }

      setCurrentUserId(user.id);
      // Pill = the app-menu "Notifications" row (requests are counted on the Friends row).
      const [data, unread] = await Promise.all([
        NotificationService.getNotifications(user.id, { limit, friendsOnly }),
        supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', user.id)
          .eq('is_read', false)
          .neq('type', 'friend_request')
          .then(r => (r.error ? null : r.count ?? 0)),
      ]);
      const pruned = await NotificationService.pruneStaleFriendRequestNotifications(user.id, data);
      if (friendsOnly) {
        // The badge counts pending requests, but a request can lack a notification
        // (old rows, or older than the rows loaded). Show every pending request.
        const listed = new Set(
          pruned.filter(n => n.type === 'friend_request').map(n => String(n.data?.request_id ?? ''))
        );
        const { data: pending, error: pendingError } = await supabase
          .from('user_relationships')
          .select('id, user_id, created_at')
          .eq('related_user_id', user.id)
          .eq('relationship_type', 'friend')
          .eq('status', 'pending');
        if (pendingError) throw pendingError;
        const missing = (pending ?? []).filter(r => !listed.has(String(r.id)));
        if (missing.length) {
          const { data: senders } = await supabase
            .from('users')
            .select('user_id, name')
            .in('user_id', missing.map(r => r.user_id));
          const nameOf = (id: string) => senders?.find(s => s.user_id === id)?.name || 'Someone';
          pruned.push(
            ...missing.map(r => ({
              id: `pending-${r.id}`,
              type: 'friend_request',
              title: 'New Friend Request',
              message: `${nameOf(r.user_id)} wants to connect with you!`,
              actor_user_id: r.user_id,
              created_at: r.created_at,
              is_read: true,
              data: { request_id: r.id, sender_id: r.user_id },
            }))
          );
          pruned.sort((a, b) => b.created_at.localeCompare(a.created_at));
        }
      }
      if (run !== latestLoad.current) return true;
      setNotifications(pruned);
      setHasOlder(data.length >= limit);
      if (unread !== null) setUnreadCount(unread); // a failed count keeps the last number
      setFailed(false);
      return true;
    } catch {
      if (run === latestLoad.current) setFailed(true); // rows already on screen stay; only an empty list shows the message
      return false;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [friendsOnly]);

  useEffect(() => {
    void loadNotifications(false);
  }, [loadNotifications]);

  // Realtime: reload when notifications are inserted, updated, or deleted for this user
  useEffect(() => {
    if (!currentUserId) return;
    const channel = supabase
      // Suffix: /notifications and /friend-requests can both be mounted; a shared name
      // makes closing one tear down the other's subscription.
      .channel(`notifications-feed-${currentUserId}-${channelSuffix}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUserId}` },
        () => { void loadNotifications(false); }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [currentUserId, loadNotifications]);

  const retry = useCallback(() => {
    setLoading(true);
    setFailed(false);
    void loadNotifications(false);
  }, [loadNotifications]);

  const showOlder = useCallback(async () => {
    setOlder('loading');
    limitRef.current += NOTIFICATIONS_PAGE_SIZE;
    const ok = await loadNotifications(false);
    if (!ok) limitRef.current -= NOTIFICATIONS_PAGE_SIZE;
    setOlder(ok ? 'idle' : 'failed');
  }, [loadNotifications]);

  const onUserRefresh = useCallback(() => {
    void loadNotifications(true);
  }, [loadNotifications]);

  const handleMarkAllAsRead = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    if (!user) return;

    setBusyNotificationId('ALL');
    try {
      const ok = await NotificationService.markAllAsRead(user.id);
      if (!ok) {
        showToast('Please try again.', { title: 'Could not update' });
        return;
      }
      await loadNotifications(false);
    } finally {
      setBusyNotificationId(null);
    }
  }, [loadNotifications]);

  const listData = friendsOnly
    ? notifications.filter(n => isFriendsHubNotificationType(n.type))
    : notifications;

  const getIcon = (type: string) => {
    switch (type) {
      case 'friend_request':
        return <UserPlus size={20} color={PINK} />;
      case 'friend_accepted':
        return <UserPlus size={20} color={PINK} />;
      case 'review_liked':
        return <Heart size={20} color={SynthTokens.colors.error} />;
      case 'review_commented':
      case 'comment_replied':
        return <MessageSquare size={20} color={PINK} />;
      case 'message':
      case 'chat_message':
        return <MessageSquare size={20} color={PINK} />;
      case 'artist_new_event':
      case 'venue_new_event':
      case 'follows_new_events_summary':
      case 'bucket_list_new_events_summary':
      case 'friends_event_interest_summary':
      case 'week1_nudge':
      case 'reengagement':
        return <Music2 size={20} color={PINK} />;
      case 'event_interest':
      case 'friend_rsvp_going':
      case 'friend_rsvp_changed':
      case 'friend_review_posted':
      case 'friend_attended_same_event':
      case 'event_attendance_reminder':
      case 'event_reminder':
      case 'event_reminder_1_week':
      case 'event_reminder_3_days':
      case 'event_reminder_1_day':
      case 'event_reminder_day_after':
        return <MapPin size={20} color={PINK} />;
      case 'stamp_unlocked':
        return <Stamp size={20} color={PINK} />;
      case 'achievement_unlocked':
        return <Award size={20} color={PINK} />;
      case 'verification_status':
        return <CheckCircle size={20} color={PINK} />;
      default:
        return <Bell size={20} color={SynthTokens.colors.neutral600} />;
    }
  };

  const friendRequestId = (item: Notification): string | null => {
    const rid = item.data?.request_id;
    if (rid == null || rid === '') return null;
    return String(rid);
  };

  const removeFriendRequestFromList = (requestId: string) => {
    setNotifications(prev =>
      prev.filter(n => {
        if (n.type !== 'friend_request') return true;
        const rid = n.data?.request_id;
        return String(rid ?? '') !== String(requestId);
      })
    );
  };

  const handleAcceptFriendRequest = async (item: Notification) => {
    const requestId = friendRequestId(item);
    if (!requestId) {
      showToast('This notification is missing request details.', { title: 'Friend request' });
      return;
    }
    const {
      data: { session: acceptSession },
    } = await supabase.auth.getSession();
    const user = acceptSession?.user ?? null;
    if (!user) return;

    setBusyNotificationId(item.id);
    try {
      const res = await NotificationService.acceptFriendRequest(requestId);
      if (!res.ok) {
        showToast(res.error ?? 'Please try again.', { title: 'Could not accept' });
        return;
      }
      await NotificationService.deleteFriendRequestNotification(user.id, requestId);
      removeFriendRequestFromList(requestId);
    } finally {
      setBusyNotificationId(null);
    }
  };

  const handleDeclineFriendRequest = async (item: Notification) => {
    const requestId = friendRequestId(item);
    if (!requestId) {
      showToast('This notification is missing request details.', { title: 'Friend request' });
      return;
    }
    const {
      data: { session: declineSession },
    } = await supabase.auth.getSession();
    const user = declineSession?.user ?? null;
    if (!user) return;

    setBusyNotificationId(item.id);
    try {
      const res = await NotificationService.declineFriendRequest(requestId);
      if (!res.ok) {
        showToast(res.error ?? 'Please try again.', { title: 'Could not decline' });
        return;
      }
      await NotificationService.deleteFriendRequestNotification(user.id, requestId);
      removeFriendRequestFromList(requestId);
    } finally {
      setBusyNotificationId(null);
    }
  };

  const renderItem = ({ item }: { item: Notification }) => {
    const time = formatTimeAgo(item.created_at);

    const requestId = friendRequestId(item);
    const showFriendActions = item.type === 'friend_request' && requestId;
    const busyHere = busyNotificationId === item.id;

    return (
      <View style={[styles.row, !item.is_read && styles.rowUnread]}>
        <Pressable
          onPress={() => {
            // Open the screen now; saving "read" and recounting the badge takes several requests.
            if (isStoredNotificationId(item.id)) void NotificationService.markAsRead(item.id);
            setNotifications(prev => prev.map(n => (n.id === item.id ? { ...n, is_read: true } : n)));
            if (item.type === 'friend_request') {
              const actorId =
                item.actor_user_id ||
                (item.data?.actor_user_id != null ? String(item.data.actor_user_id) : '');
              if (actorId) {
                router.push(`/user/${actorId}`);
              } else {
                router.push('/friend-requests');
              }
              return;
            }
            if (!item.is_read) setUnreadCount(prev => Math.max(0, prev - 1));

            let dest = resolveNotificationExpoPath(item.type, item.data, {
              actorUserId: item.actor_user_id,
            });
            if (
              !dest &&
              (item.type === 'review_liked' ||
                item.type === 'review_commented' ||
                item.type === 'comment_replied')
            ) {
              const reviewId = item.data?.review_id;
              if (reviewId) dest = { path: `/review/${String(reviewId)}` };
            }
            if (dest?.path) {
              router.push(dest.path as any);
            }
          }}
          style={styles.rowMain}
        >
          <View style={styles.iconCircle}>{getIcon(item.type)}</View>
          <View style={styles.content}>
            <Text style={styles.rowTitle} numberOfLines={2}>
              {item.title || 'Notification'}
            </Text>
            {item.message ? (
              <Text style={styles.rowBody} numberOfLines={3}>
                {item.message}
              </Text>
            ) : null}
            <SynthText variant="meta" color="secondary" style={styles.timeText}>
              {time}
            </SynthText>
          </View>
        </Pressable>
        {showFriendActions ? (
          <View style={styles.friendActions}>
            <Pressable
              style={[styles.actionBtn, styles.acceptBtn]}
              disabled={busyHere}
              onPress={() => void handleAcceptFriendRequest(item)}
            >
              {busyHere ? (
                <ActivityIndicator color={SynthTokens.colors.onAccent} size="small" />
              ) : (
                <Text style={styles.acceptBtnText}>Accept</Text>
              )}
            </Pressable>
            <Pressable
              style={[styles.actionBtn, styles.declineBtn]}
              disabled={busyHere}
              onPress={() => void handleDeclineFriendRequest(item)}
            >
              <Text style={styles.declineBtnText}>Decline</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  };

  const emptyMessage = friendsOnly ? 'No friend activity' : 'No notifications yet.';

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.headerBtn} accessibilityLabel="Back">
          <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{title}</Text>
          {!friendsOnly && unreadCount > 0 ? (
            <View style={styles.unreadPill} accessibilityLabel={`${unreadCount} unread notifications`}>
              <Text style={styles.unreadPillText}>{unreadCount > 99 ? '99+' : String(unreadCount)}</Text>
            </View>
          ) : null}
        </View>
        {!friendsOnly && unreadCount > 0 ? (
          <Pressable
            style={styles.headerAction}
            onPress={() => void handleMarkAllAsRead()}
            accessibilityLabel="Mark all notifications as read"
            disabled={busyNotificationId === 'ALL'}
          >
            {busyNotificationId === 'ALL' ? (
              <ActivityIndicator color={PINK} size="small" />
            ) : (
              <>
                <CheckCheck size={18} color={PINK} />
                <Text style={styles.headerActionText}>Mark all</Text>
              </>
            )}
          </Pressable>
        ) : (
          <Pressable style={styles.headerBtn} onPress={() => router.push('/app-menu' as any)}>
            <Menu size={24} color={SynthTokens.colors.neutral900} />
          </Pressable>
        )}
      </View>

      <FlatList
        data={listData}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onUserRefresh} tintColor={PINK} />
        }
        ListFooterComponent={
          hasOlder ? (
            <View style={styles.older}>
              {older === 'failed' ? (
                <Text style={styles.olderFailed} accessibilityRole="alert">
                  Couldn't load older notifications. Please try again.
                </Text>
              ) : null}
              <Pressable
                onPress={() => void showOlder()}
                disabled={older === 'loading'}
                style={styles.olderBtn}
                accessibilityRole="button"
              >
                <Text style={styles.headerActionText}>{older === 'loading' ? 'Loading...' : 'Show older'}</Text>
              </Pressable>
            </View>
          ) : null
        }
        ListEmptyComponent={
          loading ? (
            <NotificationsSkeleton />
          ) : failed ? (
            <LoadFailed
              message={friendsOnly ? "Couldn't load your friend requests" : "Couldn't load your notifications"}
              onRetry={retry}
            />
          ) : (
            <View style={styles.empty}>
              <SynthText variant="body" color="secondary">
                {emptyMessage}
              </SynthText>
            </View>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SynthTokens.spacing.sm,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  unreadPill: {
    backgroundColor: SynthTokens.colors.error,
    borderRadius: 999,
    paddingHorizontal: 10,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 24,
  },
  unreadPillText: {
    color: '#FFFDFA',
    fontWeight: '700',
    fontSize: 12,
  },
  headerAction: {
    height: 44,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(204, 36, 134, 0.25)',
    backgroundColor: 'rgba(253, 242, 248, 0.9)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  older: {
    alignItems: 'center',
    gap: 12,
    padding: SynthTokens.spacing.md,
  },
  olderFailed: {
    color: SynthTokens.colors.error,
    fontSize: 14,
    textAlign: 'center',
  },
  olderBtn: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: PINK,
  },
  headerActionText: {
    color: PINK,
    fontWeight: '700',
    fontSize: 12,
  },
  listContent: {
    paddingBottom: 32,
  },
  row: {
    paddingVertical: 16,
    paddingHorizontal: SynthTokens.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  friendActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    marginLeft: 62,
  },
  actionBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtn: {
    backgroundColor: PINK,
  },
  acceptBtnText: {
    color: SynthTokens.colors.onAccent,
    fontWeight: '700',
    fontSize: 15,
  },
  declineBtn: {
    backgroundColor: SynthTokens.colors.neutral100,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
  },
  declineBtnText: {
    color: SynthTokens.colors.neutral900,
    fontWeight: '600',
    fontSize: 15,
  },
  rowUnread: {
    backgroundColor: SynthTokens.colors.brandPink050,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: SynthTokens.colors.neutral50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
  },
  content: {
    flex: 1,
    marginLeft: 14,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
    lineHeight: 22,
  },
  rowBody: {
    fontSize: 15,
    fontWeight: '500',
    color: SynthTokens.colors.neutral600,
    lineHeight: 21,
    marginTop: 4,
  },
  timeText: {
    fontSize: 13,
    marginTop: 4,
  },
  empty: {
    padding: SynthTokens.spacing.xl,
    alignItems: 'center',
  },
});
