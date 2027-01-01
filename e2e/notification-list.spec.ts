import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Long notification lists, live updates and notification settings on web. Everything is faked.
test.describe.configure({ mode: 'parallel' });

const SAM = uuid(1);
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: uuid(100 + n), user_id: ME, type: 'stamp_unlocked', title: `Stamp number ${n}`, message: 'A stamp', data: {}, is_read: true,
  created_at: new Date(Date.now() - n * 60_000).toISOString(), review_id: null, comment_id: null, actor_user_id: null, ...over,
});
const settings = { id: uuid(90), user_id: ME, enable_push_notifications: false, enable_chat_notifications: true, enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true };

async function open(page: Page, menu: string, tables: Record<string, Source>, phone = false) {
  const calls = await fakeBackend(page, { tables: { users: [person(ME, 'Me Tester'), person(SAM, 'Sam Friend')], ...tables } });
  await signInWeb(page);
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText(menu, { exact: true }).last().click();
  return calls;
}

const lists = (source: () => unknown): Record<string, Source> => ({
  notifications: ({ request }) => (request.method() === 'GET' || request.method() === 'HEAD' ? (source() as never) : []),
  notifications_with_details: source as Source,
});

test('an unread notification older than the first 50 can be reached and cleared', async ({ page }) => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i + 1));
  rows[59] = row(60, { is_read: false, title: 'Oldest and unread' });
  let down = false;
  await open(page, 'Notifications', lists(() => (down ? fail() : rows)));
  await expect(page.getByText('Stamp number 50', { exact: true })).toBeVisible();
  await expect(page.getByText('Oldest and unread', { exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Mark all read' })).toBeVisible();

  down = true;
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect(page.getByText("Couldn't load more. Please try again.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Stamp number 50', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-more-failed.png' });

  down = false;
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect(page.getByText('Oldest and unread', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load More' })).toBeHidden();
});

test('Friends lists a new friendship even after 50 newer notifications', async ({ page }) => {
  await open(page, 'Friend Requests', lists(() => [
    ...Array.from({ length: 80 }, (_, i) => row(i + 1)),
    row(90, { type: 'friend_accepted', title: "You're now friends with Sam", data: { friend_id: SAM }, actor_user_id: SAM }),
  ]));
  await expect(page.getByText("You're now friends with Sam", { exact: true })).toBeVisible();
});

test('an open list shows a notification that arrives while you are looking', async ({ page }) => {
  const rows = [row(5)];
  await page.clock.install();
  await open(page, 'Notifications', lists(() => rows));
  await expect(page.getByText('Stamp number 5', { exact: true })).toBeVisible();
  rows.unshift(row(0, { title: 'Just arrived', is_read: false }));
  await page.clock.runFor(61_000);
  await expect(page.getByText('Just arrived', { exact: true })).toBeVisible();
});

test('settings that cannot load say so instead of showing the defaults', async ({ page }) => {
  let down = true;
  await open(page, 'Settings', { user_settings_preferences: () => (down ? fail() : [settings]) });
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Push Notifications' })).toBeHidden();
  await page.screenshot({ path: 'test-results/settings-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('switch', { name: 'Push Notifications' })).not.toBeChecked();
});

test('a notification setting that does not save says so and stays as it was', async ({ page }) => {
  await open(page, 'Settings', { user_settings_preferences: ({ request }) => (request.method() === 'PATCH' ? fail() : [settings]) }, true);
  const chats = page.getByRole('switch', { name: 'Message Notifications', exact: true });
  await expect(chats).toBeEnabled();
  await chats.click();
  await expect(page.getByText("Couldn't save. Please try again.")).toBeVisible();
  await expect(chats).toBeChecked();
  await page.screenshot({ path: 'test-results/settings-not-saved-phone.png' });
});
