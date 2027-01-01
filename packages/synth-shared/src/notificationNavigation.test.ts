/**
 * The day-after "How was the show?" reminder must open the review composer.
 *
 * It used to fall through to the generic `if (eventId) -> /event/:id` tail, so
 * the one notification whose entire purpose is "write a review" dropped the
 * user on the event page instead. It is also the only reminder type gated on
 * relationship_type='going' (see
 * supabase/day-after-going-only-2026-09-06/01_day_after_going_only.REVIEW.sql),
 * so its siblings must keep routing to the event.
 *
 * Run: npx tsx packages/synth-shared/src/notificationNavigation.test.ts
 */

import assert from 'node:assert/strict';
import {
  isStoredNotificationId,
  notificationIdFromPushData,
  isPushForOpenChat,
  resolveNotificationExpoPath,
  reviewInviteFromData,
} from './notificationNavigation.ts';

const EVENT_ID = 'aaaaaaaa-1111-4222-8333-444444444444';
const ARTIST_ID = 'bbbbbbbb-1111-4222-8333-444444444444';
const VENUE_ID = 'cccccccc-1111-4222-8333-444444444444';

const dayAfterData = {
  event_id: EVENT_ID,
  event_title: 'Big Thief',
  event_venue: 'Brooklyn Steel',
  event_date: '2026-09-04T23:00:00+00:00',
  artist_id: ARTIST_ID,
  venue_id: VENUE_ID,
  reminder_type: 'event_reminder_day_after',
};

// 1. Day-after goes to the review composer, seeded with the event.
assert.deepEqual(
  resolveNotificationExpoPath('event_reminder_day_after', dayAfterData),
  { path: `/review-compose?eventId=${EVENT_ID}` }
);

// 2. No event_id (shouldn't happen, but the jsonb is untyped): fall back to the
//    artist/venue/date prefill the composer also accepts.
const { event_id: _omit, ...noEvent } = dayAfterData;
assert.deepEqual(resolveNotificationExpoPath('event_reminder_day_after', noEvent), {
  path:
    `/review-compose?prefillArtistId=${ARTIST_ID}` +
    `&prefillVenueId=${VENUE_ID}` +
    `&prefillDate=${encodeURIComponent(dayAfterData.event_date)}`,
});

// 3. Nothing usable at all still lands on the composer, not a dead tap.
assert.deepEqual(resolveNotificationExpoPath('event_reminder_day_after', {}), {
  path: '/review-compose',
});

// 4. The upcoming siblings still go to the event page.
for (const type of ['event_reminder_1_week', 'event_reminder_3_days', 'event_reminder_1_day']) {
  assert.deepEqual(
    resolveNotificationExpoPath(type, { event_id: EVENT_ID }),
    { path: `/event/${EVENT_ID}` },
    `${type} should route to the event`
  );
}

// 5. Week-1 / re-engagement nudges open the show when there is one, else Home.
for (const type of ['week1_nudge', 'reengagement']) {
  assert.deepEqual(resolveNotificationExpoPath(type, { event_id: EVENT_ID, step: 2 }), { path: `/event/${EVENT_ID}` });
  assert.deepEqual(resolveNotificationExpoPath(type, { step: 3 }), { path: '/(tabs)' });
}

assert.deepEqual(resolveNotificationExpoPath('friend_request', { request_id: 'r1' }), { path: '/friend-requests' });

console.log('notificationNavigation: day-after review routing OK');

// Merged friend-interest rows (supabase/migrations/20261026150000) drop event_id: open the friend.
assert.deepEqual(
  resolveNotificationExpoPath('event_interest', { event_count: 3 }, { actorUserId: 'friend-1' }),
  { path: '/user/friend-1' }
);
assert.deepEqual(
  resolveNotificationExpoPath('event_interest', { event_id: 'ev-1' }, { actorUserId: 'friend-1' }),
  { path: '/event/ev-1' }
);

const REVIEW_ID = 'dddddddd-1111-4222-8333-444444444444';
const COMMENT_ID = 'eeeeeeee-1111-4222-8333-444444444444';
assert.deepEqual(
  resolveNotificationExpoPath('comment_replied', {
    review_id: REVIEW_ID,
    comment_id: COMMENT_ID,
  }),
  { path: `/review/${REVIEW_ID}?commentId=${COMMENT_ID}` }
);
assert.deepEqual(
  resolveNotificationExpoPath('review_liked', { review_id: REVIEW_ID }),
  { path: `/review/${REVIEW_ID}` }
);

// Verification status opens the verification settings screen.
assert.deepEqual(
  resolveNotificationExpoPath('verification_status', { verified: true }),
  { path: '/settings/verification' }
);

// Stamp / achievement unlocks open the user's passport (profile tab).
assert.deepEqual(
  resolveNotificationExpoPath('stamp_unlocked', {
    entity_name: 'Brooklyn Steel',
    stamp_type: 'venue',
    is_first: true,
    passport_section: 'stamps',
  }),
  { path: '/(tabs)/profile' }
);
assert.deepEqual(
  resolveNotificationExpoPath('achievement_unlocked', {
    achievement_name: 'Venue Hopper',
    tier: 'bronze',
    passport_section: 'achievements',
  }),
  { path: '/(tabs)/profile' }
);

// Review tags: the database writes `Event_date`. Web read only `event_date`, so the tap did nothing.
const tagged = {
  review_id: REVIEW_ID, artist_id: ARTIST_ID, artist_name: 'Big Thief', venue_id: VENUE_ID, venue_name: 'Brooklyn Steel',
  Event_date: '2026-09-04T00:00:00+00:00',
};
assert.deepEqual(reviewInviteFromData(tagged), {
  reviewId: REVIEW_ID, artistId: ARTIST_ID, artistName: 'Big Thief', venueId: VENUE_ID, venueName: 'Brooklyn Steel', date: '2026-09-04',
});
assert.equal(reviewInviteFromData({ event_date: '2026-09-04' }).date, '2026-09-04');
assert.equal(reviewInviteFromData(null).date, undefined);
assert.deepEqual(resolveNotificationExpoPath('friend_tagged_in_review', tagged), {
  path: `/review-compose?prefillArtistId=${ARTIST_ID}&prefillVenueId=${VENUE_ID}&prefillDate=2026-09-04`,
});

assert.equal(notificationIdFromPushData({ type: 'review_liked' }), null);
assert.equal(isStoredNotificationId('pending-abc'), false);
assert.equal(isStoredNotificationId(REVIEW_ID), true);

// A push for the chat on screen stays quiet; any other push shows.
const chatPush = { type: 'chat_message', chat_id: 'c1' };
assert.equal(isPushForOpenChat(chatPush, '/chat/c1'), true);
assert.equal(isPushForOpenChat(chatPush, '/chat/c2'), false);
assert.equal(isPushForOpenChat(chatPush, '/chat'), false);
assert.equal(isPushForOpenChat(chatPush, null), false);
assert.equal(isPushForOpenChat({ type: 'review_liked', review_id: 'c1' }, '/chat/c1'), false);
assert.equal(isPushForOpenChat(null, '/chat/c1'), false);
