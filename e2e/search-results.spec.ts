import { expect, test, type Page } from '@playwright/test';
import { fail, fakeBackend, inDays, signInWeb, uuid } from './helpers/fakeBackend';

// Search and Community on web, against the pretend backend.

const artist = (n: number, name = `Phish ${n}`) => ({ id: uuid(n), name, identifier: null, image_url: null, genres: [], num_upcoming_events: 2, match_score: 90 });
const venue = (n: number, name: string) => ({ id: uuid(n), name, identifier: null, image_url: null, city: 'New York', state: 'NY', num_upcoming_events: 3, match_score: 90 });
const show = (n: number, title: string, days: number) => ({ id: uuid(n), title, event_date: inDays(days), artist_id: null, venue_id: null, artist_name: 'Phish', venue_name: 'The Garden', venue_city: 'New York', match_score: 90 });

async function search(page: Page, text: string) {
  const box = page.getByPlaceholder('Try "Radiohead"').first();
  await box.click();
  await box.fill(text);
}

test('a search that fails says so, and Try again brings the results back', async ({ page }) => {
  let down = true;
  const artists = () => (down ? fail() : [artist(1)]);
  await fakeBackend(page, { tables: { artists }, rpcs: { search_artists_fuzzy: artists } });
  await signInWeb(page);
  await search(page, 'phish');
  await expect(page.getByText('Search is not working right now')).toBeVisible();
  await expect(page.getByText(/No artists found/)).toBeHidden();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Phish 1' })).toBeVisible();
});

test('a search that only matches a venue opens on the venue, not on "No artists found"', async ({ page }) => {
  await fakeBackend(page, { rpcs: { search_venues_fuzzy: [venue(2, 'Madison Square Garden')], search_events_fuzzy: [show(3, 'Old Phish show', -400)] } });
  await signInWeb(page);
  await search(page, 'madison');
  await expect(page.getByRole('heading', { name: 'Madison Square Garden' })).toBeVisible();
  await expect(page.getByText('New York, NY')).toBeVisible();
  await page.getByRole('tab', { name: /Events/ }).click();
  await expect(page.getByText(/Past show/)).toBeVisible();
});

test('artists show without waiting for a slow show search, and Load More keeps the list', async ({ page }) => {
  let release = () => {};
  const slow = new Promise<void>((done) => { release = done; });
  const calls = await fakeBackend(page, {
    rpcs: {
      search_artists_fuzzy: ({ body }) => Array.from({ length: Math.min(body.p_limit, 45) }, (_, i) => artist(i + 1)),
      search_events_fuzzy: async () => { await slow; return []; },
    } as any,
  });
  await signInWeb(page);
  await search(page, 'phish');
  await expect(page.getByRole('heading', { name: 'Phish 1', exact: true })).toBeVisible();
  release();
  const before = calls.filter((c) => /search_(venues|users|events)_fuzzy/.test(c.name)).length;
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect(page.getByRole('heading', { name: 'Phish 40', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Phish 1', exact: true })).toBeVisible();
  expect(calls.filter((c) => /search_(venues|users|events)_fuzzy/.test(c.name)).length, 'Load More on artists re-ran the other searches').toBe(before);
});

test('Community says when reviews did not load, and Try again works', async ({ page }) => {
  let down = false;
  await fakeBackend(page, { tables: { reviews: () => (down ? fail() : []) } });
  await signInWeb(page);
  down = true;
  await page.getByRole('button', { name: /^Community$/ }).first().click();
  await expect(page.getByText('Could not load reviews.')).toBeVisible();
  await expect(page.getByText('No public reviews yet.')).toBeHidden();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No public reviews yet.')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true });
  test('scrolling with a finger on a result does not open it; a tap does', async ({ page }) => {
    await fakeBackend(page, { rpcs: { search_artists_fuzzy: Array.from({ length: 12 }, (_, i) => artist(i + 1)) } });
    await signInWeb(page);
    await search(page, 'phish');
    const row = page.getByRole('heading', { name: 'Phish 3', exact: true });
    await expect(row).toBeVisible();
    const at = (await row.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x + 20, y }] } as any);
    await touch('touchStart', at.y);
    for (let i = 1; i <= 8; i++) await touch('touchMove', at.y - i * 15);
    await touch('touchEnd', 0);
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await row.tap();
    await expect(page.getByRole('dialog').first()).toBeVisible();
  });
});
