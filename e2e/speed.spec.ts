import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, inDays, ME, signInWeb, uuid } from './helpers/fakeBackend';

// How much work the site asks for, against a pretend backend: needs no account.
const show = (n: number) => ({
  section: 'trending', id: uuid(n), score: 1, context: { event_type: 'trending', total_interest_count: 0 },
  payload: { id: uuid(n), title: `Show ${n}`, artist_name: `Artist ${n}`, artist_id: uuid(1000 + n), venue_name: 'The Anthem', venue_id: uuid(2000 + n), venue_city: 'Washington', venue_state: 'DC', event_date: inDays(1 + n) },
});
const rows = Array.from({ length: 20 }, (_, i) => show(i + 1));
const setUp = (page: Page) =>
  fakeBackend(page, {
    rpcs: {
      get_personalized_feed_v5: rows,
      ensure_public_user: [{ user_id: ME, inserted: false, error: null }],
      refresh_user_preference_signals: { success: true },
    },
  });

test('opening the site sets the account up once, not once per component', async ({ page }) => {
  const calls = await setUp(page);
  await signInWeb(page);
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible();
  const from = calls.length;
  await page.reload();
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible();
  for (let last = -1; last !== calls.length; await page.waitForTimeout(1500)) last = calls.length;
  const opened = calls.slice(from);
  console.log(`requests on open: ${opened.length}`);
  const count = (name: string, search = '') => opened.filter((c) => c.name === name && c.search.includes(search)).length;
  expect(count('rpc/ensure_public_user')).toBe(1);
  expect(count('rpc/refresh_user_preference_signals')).toBeLessThanOrEqual(1);
  expect(count('users_complete')).toBe(1);
  expect(count('users', 'onboarding_completed')).toBe(1);
  expect(count('user_relationships', 'status=eq.accepted')).toBe(1);
});

test('every main tab still opens now that each downloads separately', async ({ page }) => {
  await setUp(page);
  await signInWeb(page);
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible();
  const tab = (name: string) => page.getByRole('button', { name, exact: true }).first();
  await tab('Messages').click();
  await expect(page.getByText('Communities').first()).toBeVisible();
  await tab('Community').click();
  await expect(page.locator('#web-content-scroll')).not.toBeEmpty();
  await tab('Profile').click();
  await expect(page.getByText('Edit Profile', { exact: false }).first()).toBeVisible();
  await tab('Home').click();
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible();
});
