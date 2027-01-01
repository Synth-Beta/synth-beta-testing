import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Long notification lists, coming back to the app, and notification settings on mobile. All faked.

const SAM = uuid(1);
const row = (n: number, over: Record<string, unknown> = {}) => ({
  id: uuid(100 + n), user_id: ME, type: 'stamp_unlocked', title: `Stamp number ${n}`, message: 'A stamp', data: {}, is_read: true,
  created_at: new Date(Date.now() - n * 60_000).toISOString(), actor_user_id: null, ...over,
});
const settings = { id: uuid(90), user_id: ME, enable_push_notifications: false, enable_chat_notifications: true, enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true };

async function open(page: Page, path: string, tables: Record<string, Source>) {
  await fakeBackend(page, { tables: { users: [person(ME, 'Me Tester'), person(SAM, 'Sam Friend')], ...tables } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto(path);
}
const list = (rows: () => unknown): Source => ({ request }) => (['GET', 'HEAD'].includes(request.method()) ? (rows() as never) : []);

test('scrolling down loads notifications older than the first 50', async ({ page }) => {
  const rows = Array.from({ length: 60 }, (_, i) => row(i + 1));
  let down = false;
  await open(page, '/notifications', { notifications: list(() => (down ? fail() : rows)) });
  await expect(page.getByText('Stamp number 1', { exact: true })).toBeVisible();
  down = true;
  await expect(async () => {
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 4000);
    await expect(page.getByText("Couldn't load more")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/m-notifications-more-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(async () => {
    await page.mouse.wheel(0, 4000);
    await expect(page.getByText('Stamp number 60', { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
});

test('Friends lists a new friendship even after 50 newer notifications', async ({ page }) => {
  const rows = [
    ...Array.from({ length: 80 }, (_, i) => row(i + 1)),
    row(90, { type: 'friend_accepted', title: "You're now friends with Sam", data: { friend_id: SAM }, actor_user_id: SAM }),
  ];
  await open(page, '/friend-requests', { notifications: list(() => rows) });
  await expect(page.getByText("You're now friends with Sam", { exact: true })).toBeVisible();
});

test('returning to the app shows what arrived meanwhile', async ({ page }) => {
  const rows = [row(5)];
  await open(page, '/notifications', { notifications: list(() => rows) });
  await expect(page.getByText('Stamp number 5', { exact: true })).toBeVisible();
  rows.unshift(row(0, { title: 'Just arrived' }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Just arrived', { exact: true })).toBeVisible();
});

test('notification settings say when they cannot load or save', async ({ page }) => {
  let down = true;
  await open(page, '/settings', {
    user_settings_preferences: ({ request }) => (down || request.method() === 'PATCH' ? fail() : [settings]),
  });
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Push notifications', { exact: true })).toBeHidden();
  await page.screenshot({ path: 'test-results/m-settings-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Push notifications', { exact: true })).toBeVisible();
  await page.getByRole('switch').nth(2).click(); // public profile, push, messages
  await expect(page.getByText('Your message notification choice was not saved. Please try again.')).toBeVisible();
  await page.screenshot({ path: 'test-results/m-settings-not-saved.png' });
});
