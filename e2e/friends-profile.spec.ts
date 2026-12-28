import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Profiles and friends against a pretend backend: needs no account, touches no live data.
const ANA = uuid(1);
const BEN = uuid(2);
const people = [
  person(ME, 'Me Tester'),
  { ...person(ANA, 'Ana Lopez'), username: 'ana.live', is_public_profile: true },
  { ...person(BEN, 'Ben Okafor'), username: 'ben_shows', is_public_profile: true },
];
const pair = (a: string, b: string, status = 'accepted') => [
  { id: uuid(100 + Number(a.slice(-1))), user_id: a, related_user_id: b, relationship_type: 'friend', status, created_at: '2026-01-01T00:00:00Z' },
];
const both = (a: string, b: string) => [...pair(a, b), { ...pair(b, a)[0], id: uuid(150) }];

async function start(page: Page, tables: Record<string, Source>, rpcs: Record<string, Source> = {}) {
  const calls = await fakeBackend(page, { tables: { users: people, ...tables }, rpcs });
  await signInWeb(page);
  return calls;
}
const open = (page: Page, userId?: string) =>
  page.evaluate((id) => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { userId: id } })), userId);
const stat = (page: Page, label: string) => page.locator('.user-info__stat').filter({ hasText: label });

test('your friends list shows real usernames and asks before unfriending', async ({ page }) => {
  let down = true;
  const calls = await start(page, { user_relationships: both(ME, ANA) }, { unfriend_user: () => (down ? fail() : []) });
  await open(page, ME);
  await stat(page, 'Friends').click();
  const list = page.getByRole('dialog');
  await expect(list.getByText('@ana.live')).toBeVisible();

  const sent = () => calls.filter((c) => c.name === 'rpc/unfriend_user').length;
  await list.getByRole('button', { name: 'Unfriend Ana Lopez' }).click();
  await expect(list.getByText('Unfriend Ana Lopez?')).toBeVisible();
  expect((await list.boundingBox())!.width).toBeLessThan(600);
  await page.screenshot({ path: 'test-results/friends-confirm.png' });
  expect(sent()).toBe(0);
  await list.getByRole('button', { name: 'Unfriend', exact: true }).click();
  await expect(list.getByRole('alert')).toHaveText('Could not unfriend Ana Lopez. Try again.');
  down = false;
  await list.getByRole('button', { name: 'Unfriend', exact: true }).click();
  await expect(list.getByRole('alert')).toBeHidden();
  await expect.poll(sent).toBe(2);
});

test("someone else's friends list cannot remove people from yours", async ({ page }) => {
  await start(page, { user_relationships: [...both(ME, ANA), ...both(ANA, BEN)] });
  await open(page, ANA);
  await stat(page, 'Friends').click();
  await expect(page.getByRole('dialog').getByText('@ben_shows')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /unfriend/i })).toHaveCount(0);
  await expect(page.getByRole('dialog').locator('button.text-red-600')).toHaveCount(0);
});

test('friends that fail to load are not shown as "no friends"', async ({ page }) => {
  let down = true;
  await start(page, { user_relationships: () => (down ? fail() : both(ME, ANA)) });
  await open(page, ME);
  await expect(stat(page, 'Friends')).toContainText('–');
  await stat(page, 'Friends').click();
  const list = page.getByRole('dialog');
  await expect(list.getByText('Could not load this list.')).toBeVisible();
  await expect(list.getByText('No friends yet')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friends-failed.png' });
  down = false;
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByText('Ana Lopez')).toBeVisible();
});

test('a friend is not offered "Friend" again when the check fails, and actions report errors', async ({ page }) => {
  let down = true;
  await start(page, { user_relationships: () => (down ? fail() : both(ME, ANA)) }, { unfriend_user: () => fail() });
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, ANA);
  await expect(page.getByText('Ana Lopez').first()).toBeVisible();
  const again = page.getByRole('button', { name: /Could not load friend status/ });
  await expect(again).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send friend request' })).toHaveCount(0);
  down = false;
  await again.click();
  await page.getByRole('button', { name: 'Friends', exact: true }).last().click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Could not unfriend. Please try again.')).toBeVisible();
  await expect(stat(page, 'Friends')).toContainText('1');
  await page.screenshot({ path: 'test-results/unfriend-failed-phone.png' });
});

test('a request that was not sent says so', async ({ page }) => {
  await start(page, {}, { create_friend_request: () => fail() });
  await open(page, ANA);
  await page.getByRole('button', { name: 'Send friend request' }).click();
  await expect(page.getByText('Could not send your request.', { exact: false })).toBeVisible();
});

test('a slow answer about one person does not land on the next', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await start(page, {
    users: (async ({ url }: { url: URL }) => {
      if (decodeURIComponent(url.search).includes(`user_id=eq.${ANA}`)) await held;
      return people;
    }) as any,
  });
  await open(page, ANA);
  await page.waitForTimeout(800);
  await open(page, BEN);
  await expect(page.locator('.user-info__name')).toHaveText('Ben Okafor');
  release();
  await page.waitForTimeout(800);
  await expect(page.locator('.user-info__name')).toHaveText('Ben Okafor');
});

test('a profile that fails to load can be tried again', async ({ page }) => {
  let down = true;
  await start(page, {
    users: ({ url }) => (down && url.search.includes(ANA) ? fail() : people),
  });
  await open(page, ANA);
  await expect(page.getByText('Could not load this profile')).toBeVisible();
  await expect(page.getByText('Profile not found')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/profile-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.user-info__name')).toHaveText('Ana Lopez');
});

test("a private person's Interested tab is hidden until you are friends", async ({ page }) => {
  const priv = people.map((p) => (p.user_id === ANA ? { ...p, is_public_profile: false } : p));
  let rows: any[] = [];
  await start(page, { users: priv, user_relationships: () => rows }, {
    create_friend_request: () => { rows = both(ME, ANA); return [uuid(150)] as any; },
  });
  await open(page, ANA);
  await expect(page.locator('.user-info__name')).toHaveText('Ana Lopez');
  await expect(page.getByRole('tab', { name: /interested/i })).toHaveCount(0);
  // They had already asked, so this request makes you friends instead of "sent".
  await page.getByRole('button', { name: 'Send friend request' }).click();
  await expect(page.getByRole('tab', { name: /interested/i })).toBeVisible();
  await expect(page.getByText('Friend Request Sent')).toHaveCount(0);
});

test('a suggestion card does not say "sent" when the request failed', async ({ page }) => {
  let down = true;
  await start(page, {}, { create_friend_request: () => (down ? fail() : ([uuid(150)] as any)) });
  await open(page, ME);
  const card = page.getByRole('link', { name: "Open Ana Lopez's profile" });
  await card.getByRole('button', { name: 'Add Ana Lopez' }).click();
  await expect(card.getByRole('alert')).toHaveText('Not sent. Try again.');
  await card.screenshot({ path: 'test-results/suggestion-failed.png' });
  down = false;
  await card.getByRole('button', { name: 'Add Ana Lopez' }).click();
  await expect(card).toHaveCount(0);
});
