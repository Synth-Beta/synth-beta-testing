import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Expo side of e2e/review-show.spec.ts, against the same pretend backend.
const BAND = uuid(11);
const EAST = uuid(22);
const MINE = uuid(31);
const EVENT = uuid(51);
const MY_VENUE = uuid(42);
const artists = [{ id: BAND, name: 'Echo', identifier: 'jambase:11', image_url: null }];
const mine = {
  id: MINE, user_id: ME, artist_id: BAND, venue_id: null, user_created_artist_id: null, user_created_venue_id: MY_VENUE, event_id: null,
  Event_date: '2026-05-01', is_public: true, is_draft: false, rating: 4, review_text: 'Garage show was great', review_type: 'event', created_at: '2026-05-02T00:00:00Z',
  artist_performance_rating: 4, production_rating: 4, venue_rating: 4, location_rating: 4, value_rating: 4, photos: [], videos: [], attendees: [], likes_count: 0, comments_count: 0,
};
const user_created_venues = [{ id: MY_VENUE, user_id: ME, name: 'The Basement' }];
async function start(page: Page, tables: Record<string, Source>, path: string) {
  const calls = await fakeBackend(page, { tables: { artists, venues: [], user_created_venues, ...tables } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 40_000 });
  await page.goto(path);
  return (name: string, method: string) => calls.filter((c) => c.name === name && c.method === method);
}
async function saveEdit(page: Page) {
  await expect(page.getByText('How did Echo deliver live?')).toBeVisible({ timeout: 40_000 });
  const save = page.getByText('Save changes', { exact: true });
  for (let i = 0; i < 8 && !(await save.isVisible()); i++) {
    await page.getByText('Continue', { exact: true }).click();
    await page.waitForTimeout(300);
  }
  await save.click();
}

test('a show at a venue that is not in the catalogue lands on no other venue', async ({ page }) => {
  const writes = await start(page, {
    // An event whose venue is only a name; a "name contains" search would find The Basement East.
    events: [{ id: EVENT, title: 'Echo', event_date: '2026-05-02T02:00:00Z', artist_id: BAND, venue_id: null, venue_name: 'The Basement' }],
    venues: ({ url }) => (url.searchParams.get('name')?.includes('%') ? [{ id: EAST, name: 'The Basement East' }] : []),
    reviews: ({ request, body }) => (request.method() === 'POST' ? [{ ...body, id: MINE }] : []),
  }, `/review-compose?eventId=${EVENT}`);
  await page.getByRole('button', { name: /1 minute/ }).click({ timeout: 40_000 });
  await expect(page.getByText('The Basement', { exact: true })).toBeVisible();
  await page.getByText('Continue', { exact: true }).click();
  await page.getByRole('button', { name: '5 stars', exact: true }).click();
  await page.locator('textarea').first().fill('Loud and brilliant');
  await page.getByText('Continue', { exact: true }).click();
  await page.getByText(/^(Post review|Submit review|Submit)$/i).last().click();
  await expect.poll(() => writes('reviews', 'POST').length).toBe(1);
  expect(writes('reviews', 'POST')[0].body).toMatchObject({ artist_id: BAND, user_created_venue_id: MY_VENUE });
  expect(writes('reviews', 'POST')[0].body.venue_id).toBeUndefined();
  expect(writes('user_created_venues', 'POST')).toEqual([]); // the one typed in earlier is reused
});

test('moving a review onto a night already reviewed says so', async ({ page }) => {
  const writes = await start(page, {
    reviews: ({ request }) => (request.method() === 'PATCH' ? fail(409, { code: '23505', message: 'duplicate key value' }) : [mine]),
  }, `/review-compose?reviewId=${MINE}`);
  await saveEdit(page);
  await expect(page.getByText(/You already have a review of this artist at this venue on that date/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('same-night.png') });
  // Exactly one of the two columns, or the database refuses the save.
  expect(writes('reviews', 'PATCH')[0].body).toMatchObject({ artist_id: BAND, user_created_artist_id: null, venue_id: null, user_created_venue_id: MY_VENUE });
});

test('a review page names a typed-in venue', async ({ page }) => {
  await start(page, { reviews: [mine] }, `/artist/${BAND}`);
  await page.getByText('Garage show was great').first().click({ timeout: 40_000 });
  await expect(page.getByText(/The Basement/).last()).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: test.info().outputPath('typed-page.png') });
});
