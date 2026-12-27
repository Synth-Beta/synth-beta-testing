import { test, expect } from '@playwright/test';
import { fail, fakeBackend, inDays, signInMobile, uuid } from '../e2e/helpers/fakeBackend';

// Home against a pretend backend: needs no account. tabs.spec.ts covers the real one.
const show = (n: number, date = inDays(n)) => ({
  section: 'trending', id: uuid(n), score: 1, context: { event_type: 'trending', total_interest_count: 0 },
  payload: { id: uuid(n), title: `Show ${n}`, artist_name: `Artist ${n}`, artist_id: uuid(1000 + n), venue_name: 'The Anthem', venue_id: uuid(2000), venue_city: 'Washington', venue_state: 'DC', event_date: date },
});

test('shows upcoming events only, and past ones never appear', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeBackend(page, { rpcs: { get_or_refresh_feed_v5_cached: [show(1), show(2, inDays(-3)), show(3)] } });
  await signInMobile(page);
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('Artist 2', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a failing personalized feed falls back to nearby shows', async ({ page }) => {
  await fakeBackend(page, {
    rpcs: { get_or_refresh_feed_v5_cached: () => fail(), get_personalized_feed_v5: () => fail() },
    tables: {
      events: [{ id: uuid(7), title: 'Backup Show', artist_id: uuid(1007), venue_id: uuid(2000), venue_city: 'Washington', venue_state: 'DC', event_date: inDays(4), images: null, ticket_urls: [] }],
      artists: [{ id: uuid(1007), name: 'Backup Artist', image_url: null }],
      venues: [{ id: uuid(2000), name: 'The Anthem', city: 'Washington', state: 'DC' }],
    },
  });
  await signInMobile(page);
  await expect(page.getByText('Backup Artist', { exact: true }).first()).toBeVisible({ timeout: 40_000 });
});
