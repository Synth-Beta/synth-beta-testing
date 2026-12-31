import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Notifications on web. Sign-in and database are faked: no account, no live data.

// Nothing here uses the shared test account, so these can run side by side.
test.describe.configure({ mode: 'parallel' });

const SAM = uuid(1);
const REVIEW = uuid(20);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
type Row = Record<string, unknown>;

const row = (n: number, type: string, title: string, extra: Row = {}): Row => ({
  id: uuid(100 + n), user_id: ME, type, title, message: `About ${title}`, data: {}, is_read: false,
  created_at: ago(n), review_id: null, comment_id: null, actor_user_id: null, ...extra,
});

const request = row(1, 'friend_request', 'New Friend Request', { data: { sender_id: SAM, request_id: uuid(70) }, actor_user_id: SAM });
const pending = [{ id: uuid(70), user_id: SAM, related_user_id: ME, relationship_type: 'friend', status: 'pending', created_at: ago(1) }];

async function open(page: Page, rows: Row[], { menu = 'Notifications', tables = {}, rpcs = {} }: { menu?: string; tables?: Record<string, Source>; rpcs?: Record<string, Source> } = {}) {
  const calls = await fakeBackend(page, {
    tables: {
      // Clean-up deletes match nothing, as on the live server.
      notifications: ({ request }) => (request.method() === 'DELETE' ? [] : rows),
      notifications_with_details: rows,
      users: [person(ME, 'Me Tester'), person(SAM, 'Sam Friend')],
      ...tables,
    },
    rpcs,
  });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText(menu, { exact: true }).last().click();
  return calls;
}

test('every notification is listed, even when several are about one show', async ({ page }) => {
  const show = { event_id: uuid(50) };
  const titles = ['Sam is interested', 'Event Tomorrow', 'New shows near you', 'Friends summary', 'First stamp', 'Second stamp', 'First comment', 'Second comment'];
  await open(page, [
    row(1, 'event_interest', titles[0], { data: show, actor_user_id: SAM }),
    row(2, 'event_reminder_1_day', titles[1], { data: show }),
    row(3, 'follows_new_events_summary', titles[2]),
    row(4, 'friends_event_interest_summary', titles[3]),
    row(5, 'stamp_unlocked', titles[4]),
    row(6, 'stamp_unlocked', titles[5]),
    row(7, 'review_commented', titles[6], { data: { review_id: REVIEW, comment_id: uuid(31) }, actor_user_id: SAM }),
    row(8, 'review_commented', titles[7], { data: { review_id: REVIEW, comment_id: uuid(32) }, actor_user_id: SAM }),
  ]);
  for (const title of titles) await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-list.png' });
});

test('a notification that arrives after a first look shows on the next visit', async ({ page }) => {
  const rows = [row(5, 'stamp_unlocked', 'Old news')];
  await open(page, rows);
  await expect(page.getByText('Old news', { exact: true })).toBeVisible();
  rows.unshift(row(0, 'event_reminder_1_day', 'Brand new'));
  await page.clock.install({ time: new Date(Date.now() + 45_000) }); // past the list's own 30 s freshness
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Notifications', { exact: true }).last().click();
  await expect(page.getByText('Brand new', { exact: true })).toBeVisible();
});

test('tapping a comment on your review opens that review', async ({ page }) => {
  await open(page, [
    row(1, 'review_commented', 'New comment', { data: { review_id: REVIEW, comment_id: uuid(31) }, review_id: REVIEW, actor_user_id: SAM }),
  ], { tables: { reviews: [{ id: REVIEW, user_id: ME, rating: 5, review_text: 'Best night of the year', is_public: true, is_draft: false, created_at: ago(60), Event_date: '2026-09-04T00:00:00+00:00' }] } });
  await page.getByText('New comment', { exact: true }).click();
  await expect(page.getByText('Best night of the year').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-review.png' });
});

test('tapping "tagged in a review" opens the review form for that night', async ({ page }) => {
  // Same keys notify_review_tags() writes, including its capital-E Event_date.
  await open(page, [
    row(1, 'friend_tagged_in_review', 'You were tagged in a review', {
      is_read: true, actor_user_id: SAM,
      data: { review_id: REVIEW, artist_id: uuid(60), artist_name: 'Big Thief', venue_id: uuid(61), venue_name: 'Brooklyn Steel', Event_date: '2026-09-04T00:00:00+00:00' },
    }),
  ]);
  await page.getByText('You were tagged in a review', { exact: true }).click();
  const form = page.getByRole('dialog');
  await form.getByText('Quick', { exact: true }).click();
  await expect(form.getByText('Big Thief').first()).toBeVisible();
  await expect(form.getByText('Brooklyn Steel').first()).toBeVisible();
  await expect(form.getByText(/Sep(tember)? 4, 2026/).or(form.locator('input[value="2026-09-04"]')).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-tagged.png' });
});

test.describe('in a US time zone', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('the tagged-in-a-review pop-up shows the right night and does not come back once answered', async ({ page }) => {
    const tagged = row(1, 'friend_tagged_in_review', 'You were tagged in a review', {
      actor_user_id: SAM,
      data: { review_id: REVIEW, artist_id: uuid(60), artist_name: 'Big Thief', venue_id: uuid(61), venue_name: 'Brooklyn Steel', Event_date: '2026-09-04T00:00:00+00:00' },
    });
    const calls = await fakeBackend(page, { tables: { notifications: [tagged], notifications_with_details: [tagged] } });
    await signInWeb(page);
    await expect(page.getByText('Sep 4, 2026')).toBeVisible();
    await page.getByRole('button', { name: 'Write your review' }).click();
    await expect.poll(() => calls.some((c) => c.name === 'rpc/mark_notification_read' && c.body.notification_id === tagged.id)).toBe(true);
  });
});

test('tapping a friend request opens the person who sent it', async ({ page }) => {
  await open(page, [request], { menu: 'Friend Requests', tables: { user_relationships: pending } });
  await page.getByText('New Friend Request', { exact: true }).click();
  await expect(page.getByText('Sam Friend').first()).toBeVisible();
});

test('a list that cannot load says so and can be retried', async ({ page }) => {
  let down = true;
  const rows = [row(1, 'stamp_unlocked', 'Passport stamp')];
  const source = () => (down ? fail() : rows);
  await open(page, rows, { tables: { notifications: source, notifications_with_details: source } });
  await expect(page.getByText("Couldn't load your notifications")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('No notifications yet')).toBeHidden();
  await page.screenshot({ path: 'test-results/notifications-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Passport stamp', { exact: true })).toBeVisible();
});

test('a friend request that cannot be accepted says so', async ({ page }) => {
  await open(page, [request], { menu: 'Friend Requests', tables: { user_relationships: pending }, rpcs: { accept_friend_request: () => fail() } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText("Couldn't accept this request. Please try again.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/notifications-accept-failed-phone.png' });
});

test('"Mark all read" on Friends leaves other notifications unread', async ({ page }) => {
  const calls = await open(page, [
    row(1, 'friend_accepted', "You're now friends!", { data: { friend_id: SAM }, actor_user_id: SAM }),
    row(2, 'review_liked', 'Your Review Got a Like!'),
  ], { menu: 'Friend Requests' });
  await page.getByRole('button', { name: 'Mark all read' }).click();
  const writes = () => calls.filter((c) => c.name === 'rpc/mark_all_notifications_read' || (c.method === 'PATCH' && c.name === 'notifications'));
  await expect.poll(() => writes().length).toBe(1);
  expect(writes()[0].search).toContain('type=in.(friend_request,friend_accepted)');
});

const SHOW = uuid(50);
const show = { id: SHOW, title: 'Big Thief at Brooklyn Steel', event_date: '2027-03-04T01:00:00+00:00', artist_id: uuid(60), venue_id: uuid(61), artists: { id: uuid(60), name: 'Big Thief' }, venues: { id: uuid(61), name: 'Brooklyn Steel' } };
const bucket = row(1, 'bucket_list_new_event', 'Bucket list show', { data: { event_id: SHOW } });

test('older notifications can be reached, and a failed load keeps the ones on screen', async ({ page }) => {
  let down = false;
  const rows = Array.from({ length: 90 }, (_, i) => row(i, 'stamp_unlocked', `Stamp number ${i}`));
  const source = ({ request }: { request: { method(): string } }) => (request.method() === 'DELETE' ? [] : down ? fail() : rows);
  await open(page, rows, { tables: { notifications: source, notifications_with_details: source } });
  await expect(page.getByText('Stamp number 49', { exact: true })).toBeVisible();
  await expect(page.getByText('Stamp number 50', { exact: true })).toBeHidden();
  down = true;
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(page.getByText("Couldn't load older notifications. Please try again.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Stamp number 49', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-older-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(page.getByText('Stamp number 89', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show older' })).toBeHidden();
});

test('a new friend is listed on Friends however many other notifications came after', async ({ page }) => {
  const rows = Array.from({ length: 90 }, (_, i) => row(i, 'stamp_unlocked', `Stamp number ${i}`));
  rows.push(row(95, 'friend_accepted', "You're now friends!", { data: { friend_id: SAM }, actor_user_id: SAM }));
  await open(page, rows, { menu: 'Friend Requests' });
  await expect(page.getByText("You're now friends!", { exact: true })).toBeVisible();
});

test('tapping a bucket list notification opens the show', async ({ page }) => {
  await open(page, [bucket], { tables: { events: [show] } });
  await page.getByText('Bucket list show', { exact: true }).click();
  await expect(page.getByText('Brooklyn Steel').first()).toBeVisible();
});

test('a show that is gone, or cannot load, says so on its notification', async ({ page }) => {
  let down = true;
  await open(page, [bucket, row(2, 'event_reminder_1_day', 'Event Tomorrow', { data: { event_id: SHOW } })], {
    tables: { events: () => (down ? fail() : []) },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText('Event Tomorrow', { exact: true }).click();
  await expect(page.getByText("Couldn't open this show. Please try again.")).toBeVisible();
  down = false;
  await page.getByText('Event Tomorrow', { exact: true }).click();
  await expect(page.getByText('This show is no longer on Synth.')).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-show-gone-phone.png' });
});

test('a notification about a deleted review says the review is gone', async ({ page }) => {
  await open(page, [row(1, 'review_liked', 'Your Review Got a Like!', { data: { review_id: REVIEW } })]);
  await page.getByText('Your Review Got a Like!', { exact: true }).click();
  await expect(page.getByText('Review not found')).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-review-gone.png' });
});

test('"View Match" works when a friend joined from your invite', async ({ page }) => {
  // Same data redeem_invite() writes: the friend is only the actor.
  const calls = await open(page, [
    row(1, 'friend_accepted', 'Your invite worked!', { data: { actor_user_id: SAM, invite_code: 'ABC123', event_id: null }, actor_user_id: SAM }),
  ], { menu: 'Friend Requests' });
  await page.getByRole('button', { name: 'View Match' }).click();
  await expect.poll(() => calls.find((c) => c.name === 'rpc/get_new_friend_celebration_data')?.body.p_friend_id).toBe(SAM);
});
