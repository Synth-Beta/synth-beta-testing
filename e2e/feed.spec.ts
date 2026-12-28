import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, inDays, signInWeb, uuid } from './helpers/fakeBackend';

// Home feed against a pretend backend: needs no account.
const show = (n: number, over: Record<string, unknown> = {}) => ({
  section: 'trending', id: uuid(n), score: 1, context: { event_type: 'trending', total_interest_count: 0 },
  payload: {
    id: uuid(n), title: `Show ${n}`, artist_name: `Artist ${n}`, artist_id: uuid(1000 + n), venue_name: 'The Anthem', venue_id: uuid(2000),
    venue_city: 'Washington', venue_state: 'DC', event_date: inDays(1 + (n % 60)), ...over,
  },
});
const cards = (page: Page) => page.locator('.thread-item').filter({ hasText: /Artist \d+/ });

test('shows upcoming events only, and past ones never appear', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const rows = [show(1), show(2, { event_date: inDays(-3) }), show(3)];
  await fakeBackend(page, { rpcs: { get_or_refresh_feed_v5_cached: rows, get_personalized_feed_v5: rows } });
  await signInWeb(page);
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Artist 3', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Artist 2', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Load More reaches every show, even when bucket-list shows were mixed into page one', async ({ page }) => {
  const all = Array.from({ length: 60 }, (_, i) => show(i + 1));
  const feed = ({ body }: { body: any }) => all.slice(body.p_offset, body.p_offset + body.p_limit);
  const bucket = [501, 502, 503, 504].map((n) => ({ id: uuid(n), user_id: ME, entity_id: uuid(1000 + n), entity_name: `Artist ${n}`, added_at: inDays(-9), rank_order: n, metadata: null }));
  await fakeBackend(page, {
    rpcs: { get_or_refresh_feed_v5_cached: feed, get_personalized_feed_v5: feed },
    tables: {
      bucket_list: bucket,
      entities: bucket.map((b) => ({ id: b.entity_id, entity_type: 'artist', entity_uuid: b.entity_id })),
      events: bucket.map((b) => ({ id: b.id, title: `Bucket ${b.entity_name}`, artist_id: b.entity_id, event_date: inDays(5), artists: { name: b.entity_name }, venues: { name: 'Black Cat', city: 'Washington', state: 'DC' } })),
    },
  });
  await signInWeb(page);
  await expect(page.getByText('Artist 501', { exact: true }).first()).toBeVisible();
  // The button reads "Refresh Feed" once there is nothing further to load.
  const end = page.getByRole('button', { name: 'Refresh Feed' });
  while (!(await end.isVisible())) {
    const before = await cards(page).count();
    await page.getByRole('button', { name: 'Load More' }).click();
    await expect.poll(async () => (await cards(page).count()) > before || (await end.isVisible())).toBe(true);
  }
  const text = (await cards(page).allInnerTexts()).join('\n');
  const missing = all.map((r) => r.payload.artist_name).filter((name) => !new RegExp(`${name}\\b`).test(text));
  expect(missing).toEqual([]);
});

test('a failing feed says it is retrying, then recovers on its own', async ({ page }) => {
  test.setTimeout(90_000);
  let down = true;
  const feed = () => (down ? fail() : [show(1)]);
  await fakeBackend(page, { rpcs: { get_or_refresh_feed_v5_cached: feed, get_personalized_feed_v5: feed } });
  await signInWeb(page);
  await expect(page.getByText('Having trouble loading — retrying…')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No events found')).toHaveCount(0);
  down = false;
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
});
