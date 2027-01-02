import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Long notification lists and live updates on web. Everything is faked.
test.describe.configure({ mode: 'parallel' });

const SAM = uuid(1);
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: uuid(100 + n), user_id: ME, type: 'stamp_unlocked', title: `Stamp number ${n}`, message: 'A stamp', data: {}, is_read: true,
  created_at: new Date(Date.now() - n * 60_000).toISOString(), review_id: null, comment_id: null, actor_user_id: null, ...over,
});

async function open(page: Page, menu: string, tables: Record<string, Source>) {
  const calls = await fakeBackend(page, { tables: { users: [person(ME, 'Me Tester'), person(SAM, 'Sam Friend')], ...tables } });
  await signInWeb(page);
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
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(page.getByText("Couldn't load older notifications. Please try again.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Stamp number 50', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/notifications-more-failed.png' });

  down = false;
  await page.getByRole('button', { name: 'Show older' }).click();
  await expect(page.getByText('Oldest and unread', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show older' })).toBeHidden();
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
