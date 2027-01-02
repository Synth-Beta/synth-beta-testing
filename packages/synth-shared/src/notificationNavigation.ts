/**
 * Maps notification rows (type + JSON data) to Expo paths — same intent as web NotificationsPage handlers.
 */

export type NotificationNavResult = { path: string } | null;

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v);
  return s.length ? s : undefined;
}

export type NotificationNavContext = {
  /** Row-level actor (notifications.actor_user_id), merged with data.actor_user_id */
  actorUserId?: string | null;
};

export type ReviewInvite = {
  reviewId?: string;
  artistId?: string;
  artistName?: string;
  venueId?: string;
  venueName?: string;
  /** The night of the show, YYYY-MM-DD. */
  date?: string;
};

/** A "you were tagged in a review" row. The database writes the date as `Event_date`. */
export function reviewInviteFromData(data: Record<string, unknown> | null | undefined): ReviewInvite {
  const d = data ?? {};
  return {
    reviewId: str(d.review_id),
    artistId: str(d.artist_id),
    artistName: str(d.artist_name),
    venueId: str(d.venue_id),
    venueName: str(d.venue_name),
    // Review dates are stored as midnight UTC: take the date itself, or US time zones show the day before.
    date: (str(d.Event_date) ?? str(d.event_date))?.split('T')[0],
  };
}

/** Which notification a tapped push belongs to. Pushes sent before this was added have none. */
export function notificationIdFromPushData(data: Record<string, unknown> | null | undefined): string | null {
  return str(data?.notification_id) ?? null;
}

/**
 * A pending request with no notification is listed as `pending-<request id>`.
 * Those rows are not in the database, so there is nothing to mark as read.
 */
export function isStoredNotificationId(id: string): boolean {
  return !id.startsWith('pending-');
}

/** Lists open with this many, and "Show older" adds this many more. */
export const NOTIFICATIONS_PAGE_SIZE = 50;

/** The yearly Rewind announcement is sent as a `reengagement` row, so its data tells it apart. */
export function isRewindNotification(data: Record<string, unknown> | null | undefined): boolean {
  return data?.synth_rewind === true || (str(data?.path)?.startsWith('/rewind') ?? false);
}

/**
 * The person a friend notification is about. "Your invite worked!" rows name them only as the actor,
 * so a button that read just friend_id did nothing.
 */
export function friendIdFromNotification(
  data: Record<string, unknown> | null | undefined,
  actorUserId?: string | null
): string | undefined {
  return str(data?.friend_id) ?? str(data?.sender_id) ?? str(actorUserId) ?? str(data?.actor_user_id);
}

/**
 * Where a type with no rule of its own leads (bucket_list_new_event, for one): its show, else its
 * person. Web and mobile share this so a new type is never a dead tap on one of them.
 */
export function fallbackNotificationTarget(
  data: Record<string, unknown> | null | undefined,
  actorUserId?: string | null
): { eventId?: string; userId?: string } | null {
  const eventId = str(data?.event_id);
  if (eventId) return { eventId };
  const userId = str(actorUserId) ?? str(data?.actor_user_id);
  return userId ? { userId } : null;
}

const EVENT_SUMMARY_TYPES = new Set([
  'event_interest',
  'event_attendance_reminder',
  'event_reminder',
  'event_reminder_1_week',
  'event_reminder_3_days',
  'event_reminder_1_day',
  'friend_rsvp_going',
  'friend_rsvp_changed',
  'friend_review_posted',
  'friend_attended_same_event',
  'follows_new_events_summary',
  'friends_event_interest_summary',
  'bucket_list_new_events_summary',
  'week1_nudge',
  'reengagement',
]);

/**
 * Returns an Expo Router path when the notification should deep-link; otherwise null (stay on list).
 * friend_request: used by push taps. The in-app list handles its own friend-request taps first.
 */
export function resolveNotificationExpoPath(
  type: string,
  data: Record<string, unknown> | null | undefined,
  ctx?: NotificationNavContext
): NotificationNavResult {
  const d = data && typeof data === 'object' ? data : {};
  const actorFromRow = str(ctx?.actorUserId);
  const actorFromData = str(d.actor_user_id);
  const actor = actorFromRow || actorFromData;

  if (isRewindNotification(d)) {
    const year = str(d.year);
    return { path: year ? `/rewind?year=${encodeURIComponent(year)}` : '/rewind' };
  }

  if (type === 'friend_request') {
    return { path: '/friend-requests' };
  }

  if (type === 'message' || type === 'chat_message') {
    const chatId = str(d.chat_id);
    if (chatId) return { path: `/chat/${chatId}` };
    return null;
  }

  if (type === 'friend_tagged_in_review') {
    const { reviewId, artistId, venueId, date } = reviewInviteFromData(d);
    // A typed-in show has nothing to fill the form with: open the review they were tagged in, as on web.
    if (reviewId && !(artistId && venueId)) return { path: `/review/${reviewId}` };
    const q: string[] = [];
    if (artistId) q.push(`prefillArtistId=${encodeURIComponent(artistId)}`);
    if (venueId) q.push(`prefillVenueId=${encodeURIComponent(venueId)}`);
    if (date) q.push(`prefillDate=${encodeURIComponent(date)}`);
    return { path: q.length ? `/review-compose?${q.join('&')}` : '/review-compose' };
  }

  const eventId = str(d.event_id);

  // "How was the show?" (going) / "Did you catch it?" (interested). The point is a
  // review, so open the composer, not the event page.
  if (type === 'event_reminder_day_after') {
    if (eventId) return { path: `/review-compose?eventId=${encodeURIComponent(eventId)}` };
    const artist = str(d.artist_id);
    const venue = str(d.venue_id);
    const q: string[] = [];
    if (artist) q.push(`prefillArtistId=${encodeURIComponent(artist)}`);
    if (venue) q.push(`prefillVenueId=${encodeURIComponent(venue)}`);
    const eventDate = str(d.event_date);
    if (eventDate) q.push(`prefillDate=${encodeURIComponent(eventDate)}`);
    return { path: q.length ? `/review-compose?${q.join('&')}` : '/review-compose' };
  }

  if (type === 'artist_new_event') {
    if (eventId) return { path: `/event/${eventId}` };
    const artistId = str(d.artist_id);
    if (artistId) return { path: `/artist/${artistId}` };
    return null;
  }

  if (type === 'venue_new_event') {
    if (eventId) return { path: `/event/${eventId}` };
    const venueId = str(d.venue_id);
    if (venueId) return { path: `/venue/${venueId}` };
    return null;
  }

  if (EVENT_SUMMARY_TYPES.has(type)) {
    if (eventId) return { path: `/event/${eventId}` };
    // Merged "Sam is interested in 3 shows" drops event_id: show the friend, not one event.
    if (type === 'event_interest' && actor) return { path: `/user/${actor}` };
    // No single show: Home, where nearby shows live now that Community replaced Discover.
    return { path: '/(tabs)' };
  }

  if (type === 'friend_accepted') {
    const uid = friendIdFromNotification(d, actor);
    if (uid) return { path: `/user/${uid}` };
    return null;
  }

  if (type === 'verification_status') {
    return { path: '/settings/verification' };
  }

  if (type === 'review_liked' || type === 'review_commented' || type === 'comment_replied') {
    const reviewId = str(d.review_id);
    if (reviewId) {
      const commentId = str(d.comment_id);
      if (
        commentId &&
        (type === 'review_commented' || type === 'comment_replied')
      ) {
        return {
          path: `/review/${reviewId}?commentId=${encodeURIComponent(commentId)}`,
        };
      }
      return { path: `/review/${reviewId}` };
    }
    if (eventId) return { path: `/event/${eventId}` };
    return null;
  }

  if (type === 'stamp_unlocked' || type === 'achievement_unlocked') {
    // Own passport lives on the profile tab; section hint is in notification data.
    return { path: '/(tabs)/profile' };
  }

  const target = fallbackNotificationTarget(d, actor);
  if (!target) return null;
  return { path: target.eventId ? `/event/${target.eventId}` : `/user/${target.userId}` };
}
