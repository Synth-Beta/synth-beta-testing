import { expect, test, type Page } from '@playwright/test';
import { fail, fakeBackend, inDays, signInMobile, uuid } from '../e2e/helpers/fakeBackend';

// Search and Community in the phone app, against the pretend backend.

const artist = { id: uuid(1), name: 'Phish', identifier: null, image_url: null, genres: [], num_upcoming_events: 2, match_score: 90 };
const show = { id: uuid(2), title: 'Old Phish show', event_date: inDays(-400), artist_id: null, venue_id: null, artist_name: 'Phish', venue_name: 'The Garden', venue_city: 'New York', match_score: 90 };

async function openSearch(page: Page) {
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/search?q=phish');
}

test('a search that fails says so, and Try again brings the results back', async ({ page }) => {
  let down = true;
  const all = (rows: unknown[]) => () => (down ? fail() : rows) as any;
  await fakeBackend(page, {
    tables: { artists: all([]), venues: all([]), events: all([]) },
    rpcs: { search_artists_fuzzy: all([artist]), search_venues_fuzzy: all([]), search_users_fuzzy: [], search_events_fuzzy: all([show]) },
  });
  await openSearch(page);
  await expect(page.getByText('Search is not working right now. Check your connection.')).toBeVisible();
  await expect(page.getByText(/No results found/)).toBeHidden();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Old Phish show')).toBeVisible();
  await expect(page.getByText(/Past show, \d{4}/)).toBeVisible();
});

test('results show without waiting for a slow show search', async ({ page }) => {
  let release = () => {};
  const slow = new Promise<void>((done) => { release = done; });
  await fakeBackend(page, { rpcs: { search_artists_fuzzy: [artist], search_events_fuzzy: async () => { await slow; return [show]; } } as any });
  await openSearch(page);
  await expect(page.getByText('Phish', { exact: true })).toBeVisible();
  await expect(page.getByText('Old Phish show')).toBeHidden();
  release();
  await expect(page.getByText('Old Phish show')).toBeVisible();
});

test('Community says when reviews did not load, and Try again works', async ({ page }) => {
  let down = false;
  await fakeBackend(page, { tables: { reviews: () => (down ? fail() : []) } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  down = true;
  await page.goto('/discover');
  await expect(page.getByText('Could not load reviews.')).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No public reviews yet.')).toBeVisible();
});
