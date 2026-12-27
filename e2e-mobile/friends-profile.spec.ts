import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, person, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Profiles and friends against a pretend backend: needs no account, touches no live data.
const ANA = uuid(1);
const people = [person(ME, 'Me Tester'), { ...person(ANA, 'Ana Lopez'), username: 'ana.live', is_public_profile: true }];
const both = [
  { id: uuid(101), user_id: ME, related_user_id: ANA, relationship_type: 'friend', status: 'accepted', created_at: '2026-01-01T00:00:00Z' },
  { id: uuid(102), user_id: ANA, related_user_id: ME, relationship_type: 'friend', status: 'accepted', created_at: '2026-01-01T00:00:00Z' },
];

async function openAt(page: Page, path: string, tables: Record<string, Source>, rpcs: Record<string, Source> = {}) {
  await fakeBackend(page, { tables: { users: people, ...tables }, rpcs });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 40_000 });
  await page.goto(path);
}

test('one friend counts as one, on your profile and theirs', async ({ page }) => {
  await openAt(page, `/user/${ANA}`, { user_relationships: both });
  const friends = page.getByText('Friends', { exact: true }).first().locator('..');
  await expect(friends).toHaveText('1Friends', { timeout: 40_000 });
  await page.goto('/discover');
  await page.getByRole('button', { name: 'Profile', exact: true }).last().click({ timeout: 40_000 });
  await expect(page.getByRole('button').filter({ hasText: /^\d+Friends$/ })).toHaveText('1Friends', { timeout: 40_000 });
});

test('friends that fail to load are not shown as "no friends"', async ({ page }) => {
  let down = true;
  await openAt(page, '/profile-friends', { user_relationships: () => (down ? fail() : both) });
  await expect(page.getByText('Could not load your friends.')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/No friends yet/)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friends-failed-mobile.png' });
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('Ana Lopez')).toBeVisible();
});

test('a profile that fails to load can be tried again', async ({ page }) => {
  let down = true;
  await openAt(page, `/user/${ANA}`, { users: ({ url }) => (down && url.search.includes(ANA) ? fail() : people) });
  await expect(page.getByText('Could not load this profile.', { exact: false })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('This profile is not available.')).toHaveCount(0);
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('@ana.live')).toBeVisible();
});

test('a friend is not offered "Add friend" when the check fails', async ({ page }) => {
  let down = true;
  await openAt(page, `/user/${ANA}`, { user_relationships: () => (down ? fail() : both) });
  await expect(page.getByText('@ana.live')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('Add friend', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friend-status-mobile.png' });
  down = false;
  await page.getByText(/Could not load friend status/).click();
  await expect(page.getByLabel('Friends', { exact: true })).toBeVisible();
});
