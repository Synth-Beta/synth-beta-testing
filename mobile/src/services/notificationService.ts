import {
    FRIENDS_HUB_NOTIFICATION_TYPES,
    shareInFlight,
    acceptFriendRequest as acceptFriendRequestShared,
    declineFriendRequest as declineFriendRequestShared,
    deleteExpiredFriendAcceptedNotifications as deleteExpiredFriendAcceptedShared,
    deleteFriendRequestNotificationsByRequestId,
    pruneStaleFriendRequestNotifications as pruneStaleFriendRequestsShared,
} from '@synth/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '../integrations/supabase/client';

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(s: string | undefined | null): s is string {
    return typeof s === 'string' && UUID_RE.test(s);
}

export interface Notification {
    id: string;
    type: string;
    actor_name?: string;
    actor_avatar?: string;
    /** Populated when actor_name was missing / was a raw id */
    actor_user_id?: string | null;
    event_title?: string;
    title?: string;
    message?: string;
    created_at: string;
    is_read: boolean;
    data: any;
}

export class NotificationService {
    /**
     * Keep iOS app icon badge in sync with current unread count.
     * This is required because the mobile service marks rows as read in the DB,
     * but does not automatically clear the system badge.
     */
    static async syncExpoBadgeToUnread(userId: string): Promise<void> {
        if (Platform.OS === 'web') return;

        try {
            // Runs right after a change, so never reuse a count that may predate it.
            const unread = await NotificationService.fetchUnreadCount(userId);
            await Notifications.setBadgeCountAsync(unread);
        } catch (err) {
            // Badge updates are best-effort; don't block notification actions.
            console.warn('[notifications] badge sync failed', err);
        }
    }

    static async deleteExpiredFriendAcceptedNotifications(userId: string): Promise<void> {
        await deleteExpiredFriendAcceptedShared(supabase, userId);
    }

    /**
     * Badge count = pending friend requests + unread notifications other than friend_request.
     * Same formula as the app-menu rows, web menu badge and push webhook, so every badge agrees.
     */
    static getUnreadCount(userId: string): Promise<number> {
        return shareInFlight(`unread:${userId}`, () => NotificationService.fetchUnreadCount(userId));
    }

    private static async fetchUnreadCount(userId: string): Promise<number> {
        try {
            const [pending, other] = await Promise.all([
                supabase
                    .from('user_relationships')
                    .select('id', { count: 'exact', head: true })
                    .eq('related_user_id', userId)
                    .eq('relationship_type', 'friend')
                    .eq('status', 'pending'),
                supabase
                    .from('notifications')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId)
                    .eq('is_read', false)
                    .neq('type', 'friend_request'),
            ]);
            if (pending.error) throw pending.error;
            if (other.error) throw other.error;
            return (pending.count || 0) + (other.count || 0);
        } catch (error) {
            console.error('Error fetching unread notification count:', error);
            // Offline: keep the number already on the app icon rather than clearing it.
            return Notifications.getBadgeCountAsync().catch(() => 0);
        }
    }

    /** Throws when the list cannot be read, so a screen never shows a failure as "no notifications". */
    static async getNotifications(
        userId: string,
        { limit, friendsOnly }: { limit: number; friendsOnly: boolean }
    ): Promise<{ notifications: Notification[]; hasMore: boolean }> {
        try {
            await NotificationService.deleteExpiredFriendAcceptedNotifications(userId);

            let query = supabase
                .from('notifications')
                .select('*')
                .eq('user_id', userId)
                .order('created_at', { ascending: false });
            if (friendsOnly) query = query.in('type', [...FRIENDS_HUB_NOTIFICATION_TYPES]);
            // One extra row says whether there are older ones.
            const { data: found, error } = await query.limit(limit + 1);

            if (error) throw error;
            const hasMore = (found?.length ?? 0) > limit;
            const data = found?.slice(0, limit);

            const base = (data || []).map((n: any) => {
                const fromRow = n.actor_user_id as string | undefined;
                const fromData = n.data?.actor_user_id as string | undefined;
                const actorUserId = fromRow || fromData || null;
                let actorName = (n.data?.actor_name as string | undefined) || undefined;
                if (actorName && isUuid(actorName)) actorName = undefined;
                return {
                    id: n.id,
                    type: n.type,
                    actor_name: actorName,
                    actor_user_id: actorUserId,
                    actor_avatar: n.data?.actor_avatar,
                    event_title: n.data?.event_title,
                    title: n.title ?? undefined,
                    message: n.message ?? undefined,
                    created_at: n.created_at,
                    is_read: n.is_read,
                    data: n.data,
                } as Notification;
            });

            const needNames = new Set<string>();
            for (const row of base) {
                if (!row.actor_name || row.actor_name === 'Someone') {
                    if (row.actor_user_id && isUuid(row.actor_user_id)) needNames.add(row.actor_user_id);
                }
            }

            if (needNames.size > 0) {
                const { data: users } = await supabase
                    .from('users')
                    .select('user_id, name, avatar_url')
                    .in('user_id', Array.from(needNames));
                const byId = new Map<string, { name: string | null; avatar_url: string | null }>();
                users?.forEach((u: any) => byId.set(u.user_id, { name: u.name, avatar_url: u.avatar_url }));
                const notifications = base.map(row => {
                    if (row.actor_name && row.actor_name !== 'Someone') return row;
                    const uid = row.actor_user_id;
                    if (!uid || !isUuid(uid)) return row;
                    const u = byId.get(uid);
                    if (!u?.name) return row;
                    return {
                        ...row,
                        actor_name: u.name,
                        actor_avatar: row.actor_avatar || u.avatar_url || undefined,
                    };
                });
                return { notifications, hasMore };
            }

            return { notifications: base, hasMore };
        } catch (error) {
            console.error('Error fetching notifications:', error);
            throw error;
        }
    }

    static async markAsRead(notificationId: string): Promise<boolean> {
        try {
            const { error } = await supabase
                .from('notifications')
                .update({ is_read: true })
                .eq('id', notificationId);

            const ok = !error;
            if (ok) {
                const {
                    data: { user },
                } = await supabase.auth.getUser();
                if (user) await NotificationService.syncExpoBadgeToUnread(user.id);
            }

            return ok;
        } catch (error) {
            console.error('Error marking notification as read:', error);
            return false;
        }
    }

    static async markAllAsRead(userId: string): Promise<boolean> {
        try {
            const { error } = await supabase
                .from('notifications')
                .update({ is_read: true })
                .eq('user_id', userId)
                .eq('is_read', false);

            const ok = !error;
            if (ok) {
                await NotificationService.syncExpoBadgeToUnread(userId);
            }

            return ok;
        } catch (error) {
            console.error('Error marking all notifications as read:', error);
            return false;
        }
    }

    static async deleteFriendRequestNotification(userId: string, requestId: string): Promise<void> {
        const { ok, error } = await deleteFriendRequestNotificationsByRequestId(
            supabase,
            userId,
            requestId
        );
        if (!ok && error) {
            console.error('deleteFriendRequestNotification:', error);
        }
    }

    /** Answering a request lowers the unread count, so the app icon must follow. */
    private static async thenSyncBadge<T extends { ok: boolean }>(result: T): Promise<T> {
        if (result.ok) {
            const { data } = await supabase.auth.getSession();
            if (data.session) void NotificationService.syncExpoBadgeToUnread(data.session.user.id);
        }
        return result;
    }

    static async acceptFriendRequest(requestId: string): Promise<{ ok: boolean; error?: string }> {
        return NotificationService.thenSyncBadge(await acceptFriendRequestShared(supabase, requestId));
    }

    static async declineFriendRequest(requestId: string): Promise<{ ok: boolean; error?: string }> {
        return NotificationService.thenSyncBadge(await declineFriendRequestShared(supabase, requestId));
    }

    static async pruneStaleFriendRequestNotifications(
        userId: string,
        notifications: Notification[]
    ): Promise<Notification[]> {
        return pruneStaleFriendRequestsShared(supabase, userId, notifications);
    }
}
