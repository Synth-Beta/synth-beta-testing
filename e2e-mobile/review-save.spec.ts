import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Expo side of e2e/review-save.spec.ts, against the same pretend backend.
test.use({ timezoneId: 'America/Los_Angeles' });

const BAND = uuid(11);
const HALL = uuid(21);
const MINE = uuid(31);
const artists = [{ id: BAND, name: 'Echo', identifier: 'jambase:11', image_url: null }];
const venues = [{ id: HALL, name: 'The Hall', city: 'Oakland', state: 'CA', identifier: 'jambase:21' }];
const mine = {
  id: MINE, user_id: ME, artist_id: BAND, venue_id: HALL, event_id: null, Event_date: '2026-05-01', is_public: true, is_draft: false,
  rating: 4, review_text: 'First night was great', review_type: 'event', created_at: '2026-05-02T00:00:00Z',
  artist_performance_rating: 4, production_rating: 4, venue_rating: 4, location_rating: 4, value_rating: 4, venue_feedback: 'Old venue note',
  photos: [], videos: [], attendees: [], likes_count: 0, comments_count: 0,
};
const start = async (page: Page, reviews: Source, path: string) => {
  const calls = await fakeBackend(page, { tables: { artists, venues, reviews } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 40_000 });
  await page.goto(path);
  return calls;
};
async function submitQuickReview(page: Page) {
  await page.getByRole('button', { name: /1 minute/ }).click({ timeout: 40_000 });
  for (let i = 0; i < 6; i++) {
    const five = page.getByRole('button', { name: '5 stars', exact: true });
    if (await five.isVisible()) await five.click();
    const words = page.locator('textarea').first();
    if (await words.isVisible()) await words.fill('Second night was even better');
    const post = page.getByText(/^(Post review|Submit review|Submit)$/i).last();
    if (await post.isVisible()) return post.click();
    await page.getByText('Continue', { exact: true }).click();
    await page.waitForTimeout(400);
  }
}
const compose = `/review-compose?prefillArtistId=${BAND}&prefillVenueId=${HALL}&prefillDate=2026-05-02`;

test('a review of another night is saved on its own', async ({ page }) => {
  const calls = await start(page, [mine], compose);
  await submitQuickReview(page);
  await expect.poll(() => calls.filter((c) => c.name === 'reviews' && c.method === 'POST').length).toBe(1);
  expect(calls.find((c) => c.name === 'reviews' && c.method === 'POST')!.body).toMatchObject({ artist_id: BAND, Event_date: '2026-05-02' });
  expect(calls.filter((c) => c.name === 'reviews' && c.method === 'PATCH')).toEqual([]);
});

test('if the database refuses a second night, the first review survives and the app says why', async ({ page }) => {
  const calls = await start(page, ({ request }) => (request.method() === 'POST' ? fail(409, { code: '23505', message: 'duplicate key value' }) : [mine]), compose);
  await submitQuickReview(page);
  await expect(page.getByText(/You already reviewed this artist at this venue from May 1, 2026/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('other-night.png') });
  expect(calls.filter((c) => c.name === 'reviews' && c.method === 'PATCH')).toEqual([]);
});

test('a review page retries a failed load and shows the right day', async ({ page }) => {
  let down = true;
  await start(page, ({ url }) => (down && url.searchParams.get('id') ? fail() : [mine]), `/artist/${BAND}`);
  // Tapped, not loaded: opening the browser straight on a review route leaves this web build blank.
  await page.getByText('First night was great').first().click({ timeout: 40_000 });
  await expect(page.getByText('Could not load this review')).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: test.info().outputPath('load-failed.png') });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/May 1, 2026/).last()).toBeVisible();
});
