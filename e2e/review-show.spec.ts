import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Typed-in shows, drafts, photos and edit conflicts against a pretend backend. Touches no live data.
const BAND = uuid(11);
const HALL = uuid(21);
const EAST = uuid(22);
const MINE = uuid(31);
const MY_BAND = uuid(41);
const MY_VENUE = uuid(42);
const PHOTO = 'https://x.test/storage/v1/object/public/review-photos/me/a.jpg';
const artists = [{ id: BAND, name: 'Echo', identifier: 'jambase:11', image_url: null }];
const venues = [{ id: HALL, name: 'The Hall', city: 'Oakland', state: 'CA', identifier: 'jambase:21' }];
const mine = {
  id: MINE, user_id: ME, artist_id: BAND, venue_id: HALL, user_created_artist_id: null, user_created_venue_id: null, event_id: null, events: null,
  Event_date: '2026-05-01', is_public: true, is_draft: false, rating: 4, review_text: 'First night was great', review_type: 'event', created_at: '2026-05-02T00:00:00Z',
  artist_performance_rating: 4, production_rating: 4, venue_rating: 4, location_rating: 4, value_rating: 4, photos: [PHOTO], videos: [], attendees: [], likes_count: 0, comments_count: 0,
};
const typedIn = { ...mine, artist_id: null, venue_id: null, user_created_artist_id: MY_BAND, user_created_venue_id: MY_VENUE };
const typedTables = {
  user_created_artists: [{ id: MY_BAND, user_id: ME, name: 'Garage Band' }],
  user_created_venues: [{ id: MY_VENUE, user_id: ME, name: 'The Basement' }],
};
const send = (page: Page, event: string, detail: object) =>
  page.evaluate(([e, d]) => { window.dispatchEvent(new CustomEvent(e as string, { detail: d })); }, [event, detail] as const);

async function start(page: Page, tables: Record<string, Source>) {
  const calls = await fakeBackend(page, { tables: { artists, venues, reviews: [], ...tables } });
  const files: { method: string; url: string; body: string | null }[] = [];
  let uploads = 0;
  await page.route('**/storage/v1/**', (route) => {
    const r = route.request();
    if (r.method() === 'GET') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' });
    files.push({ method: r.method(), url: r.url(), body: r.method() === 'DELETE' ? r.postData() : null });
    if (r.method() === 'POST' && ++uploads === 2) return route.fulfill({ status: 500, json: { message: 'down' } });
    return route.fulfill({ json: { Key: 'k', path: 'me/new.jpg' } });
  });
  await signInWeb(page);
  return { calls, files, writes: (name: string, method: string) => calls.filter((c) => c.name === name && c.method === method) };
}
async function openNew(page: Page, event: object = {}) {
  await send(page, 'open-review-modal', { event: { id: 'new-review', ...event } });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /A star rating and a few words/ }).click();
  return dialog;
}
async function rateAndSubmit(page: Page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Next/ }).click();
  await dialog.getByRole('button', { name: 'Rate 5 stars' }).click();
  await dialog.locator('textarea').first().fill('Loud and brilliant');
  await dialog.getByRole('button', { name: /^Next/ }).click();
  await dialog.getByRole('button', { name: 'Submit Review' }).click();
}
async function openEdit(page: Page) {
  await send(page, 'synth-open-review-edit', { reviewId: MINE });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit review' })).toBeVisible({ timeout: 20_000 });
  return dialog;
}
async function saveEdit(page: Page) {
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Save changes' });
  for (let i = 0; i < 10 && !(await save.isVisible()); i++) {
    const label = await dialog.getByText(/^Step \d+ of/).textContent();
    await dialog.getByRole('button', { name: /^Next/ }).click();
    await expect(dialog.getByText(/^Step \d+ of/)).not.toHaveText(label!);
  }
  await save.click();
}

test('a show that is not in the catalogue can be reviewed, and lands on no other venue', async ({ page }) => {
  const { writes } = await start(page, {
    artists: [],
    // What a "name contains" search would find.
    venues: ({ url }) => (url.searchParams.get('name')?.includes('%') ? [{ id: EAST, name: 'The Basement East' }] : []),
    reviews: ({ request, body }) => (request.method() === 'POST' ? [{ ...body, id: MINE }] : []),
    user_created_artists: ({ request }) => (request.method() === 'POST' ? [{ id: MY_BAND }] : []),
    user_created_venues: ({ request }) => (request.method() === 'POST' ? [{ id: MY_VENUE }] : []),
  });
  const dialog = await openNew(page);
  await dialog.getByPlaceholder('Search for an artist or band...').fill('Garage Band');
  await dialog.getByRole('button', { name: /Use "Garage Band" as artist/ }).click({ timeout: 20_000 });
  await dialog.getByPlaceholder('Search for a venue...').fill('The Basement');
  await dialog.getByRole('button', { name: /Use "The Basement" as venue/ }).click({ timeout: 20_000 });
  await dialog.locator('#eventDate').fill('2026-05-02');
  await rateAndSubmit(page);
  await expect.poll(() => writes('reviews', 'POST').length).toBe(1);
  expect(writes('reviews', 'POST')[0].body).toMatchObject({ user_created_artist_id: MY_BAND, user_created_venue_id: MY_VENUE });
  expect(writes('reviews', 'POST')[0].body.venue_id).toBeUndefined();
  expect(writes('venues', 'POST')).toEqual([]);
});

test('a posted review does not come back as a draft', async ({ page }) => {
  const { writes } = await start(page, { reviews: ({ request, body }) => (request.method() === 'POST' ? [{ ...body, id: MINE }] : []) });
  const show = { artist_name: 'Echo', artist_id: BAND, venue_name: 'The Hall', event_date: '2026-05-02' };
  await openNew(page, show);
  await page.waitForTimeout(2_500); // auto-save waits 2 s
  await rateAndSubmit(page);
  await expect.poll(() => writes('reviews', 'POST').length).toBe(1);
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 15_000 });
  await page.waitForTimeout(2_500);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('review_draft_')))).toEqual([]);
});

test('editing a review of a typed-in show keeps that show', async ({ page }) => {
  const { writes } = await start(page, { ...typedTables, reviews: [typedIn] });
  const dialog = await openEdit(page);
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByText('Garage Band', { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText('The Basement', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('typed-edit.png') });
  await saveEdit(page);
  await expect.poll(() => writes('reviews', 'PATCH').length).toBeGreaterThan(0);
  expect(writes('reviews', 'PATCH')[0].body).toMatchObject({ artist_id: null, user_created_artist_id: MY_BAND, venue_id: null, user_created_venue_id: MY_VENUE });
});

test('a review page names a typed-in artist and venue', async ({ page }) => {
  await start(page, { ...typedTables, reviews: [typedIn] });
  await send(page, 'open-review-by-id', { reviewId: MINE });
  const review = page.getByRole('dialog', { name: 'Review' });
  await expect(review.getByText(/Garage Band/).first()).toBeVisible({ timeout: 20_000 });
  await expect(review.getByText(/The Basement/).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('typed-page.png') });
});

test('a removed photo is only deleted once the edit is saved', async ({ page }) => {
  const { files, writes } = await start(page, { reviews: [mine] });
  const dialog = await openEdit(page);
  while (!(await dialog.getByText('Your story', { exact: true }).isVisible())) {
    const label = await dialog.getByText(/^Step \d+ of/).textContent();
    await dialog.getByRole('button', { name: /^Next/ }).click();
    await expect(dialog.getByText(/^Step \d+ of/)).not.toHaveText(label!);
  }
  await dialog.getByLabel('Thumbnail photo').click();
  await page.getByRole('button', { name: 'Remove Photo' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('0 / 5 photos')).toBeVisible(); // removed on the form; the old code had deleted the file by now
  expect(files.filter((f) => f.method === 'DELETE')).toEqual([]);
  await saveEdit(page);
  await expect.poll(() => writes('reviews', 'PATCH').length).toBeGreaterThan(0);
  await expect.poll(() => files.filter((f) => f.method === 'DELETE').map((f) => f.body).join()).toContain('me/a.jpg');
});

test('photos that are left out are explained, and the rest are kept', async ({ page }) => {
  await start(page, {});
  const dialog = await openNew(page, { artist_name: 'Echo', artist_id: BAND, venue_name: 'The Hall', venue_id: HALL, event_date: '2026-05-02' });
  await dialog.getByRole('button', { name: /^Next/ }).click();
  const image = (n: number) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: Buffer.from('x') });
  await dialog.locator('input[type=file][accept*="image/heic"]').setInputFiles([
    { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) },
    ...[1, 2, 3, 4, 5, 6].map(image),
  ]);
  const notice = page.getByText(/1 photo was left out: a review holds up to 5\. 1 photo is over the 5 MB limit\. 1 photo did not upload/);
  await expect(notice).toBeVisible();
  await page.keyboard.press('Escape'); // the crop window opens over the form for a first photo
  await expect(page.getByText('4 / 5 photos')).toBeVisible();
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('photos-left-out.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await notice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('photos-left-out-phone.png') });
});

test('moving a review onto a night already reviewed says so', async ({ page }) => {
  await start(page, { reviews: ({ request }) => (request.method() === 'PATCH' ? fail(409, { code: '23505', message: 'duplicate key value' }) : [mine]) });
  const dialog = await openEdit(page);
  await dialog.getByRole('button', { name: 'Back' }).click();
  await dialog.locator('#eventDate').fill('2026-05-02');
  await saveEdit(page);
  await expect(dialog.getByRole('alert')).toContainText('You already have a review of this artist at this venue on that date');
  await page.screenshot({ path: test.info().outputPath('same-night.png') });
});

test('an edit that cannot load offers a retry, never a blank form', async ({ page }) => {
  let down = false;
  await start(page, { reviews: ({ url }) => (down && url.searchParams.get('select') === '*' ? fail() : [mine]) });
  down = true;
  await send(page, 'synth-open-review-edit', { reviewId: MINE });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Could not open the review form')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: test.info().outputPath('edit-load-failed.png') });
  down = false;
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('heading', { name: 'Edit review' })).toBeVisible();
});

test('a photo added and then removed before posting is deleted from storage', async ({ page }) => {
  const { files } = await start(page, {});
  const dialog = await openNew(page, { artist_name: 'Echo', artist_id: BAND, venue_name: 'The Hall', venue_id: HALL, event_date: '2026-05-02' });
  await dialog.getByRole('button', { name: /^Next/ }).click();
  await dialog.locator('input[type=file][accept*="image/heic"]').setInputFiles([{ name: '1.png', mimeType: 'image/png', buffer: Buffer.from('x') }]);
  await expect(page.getByText('1 / 5 photos')).toBeVisible();
  await page.keyboard.press('Escape');
  await dialog.getByLabel('Thumbnail photo').click();
  await page.getByRole('button', { name: 'Remove Photo' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('0 / 5 photos')).toBeVisible();
  await expect.poll(() => files.filter((f) => f.method === 'DELETE').length).toBe(1);
});

test('a slow load does not overwrite a saved draft', async ({ page }) => {
  const key = `review_draft_${ME}_artist_${BAND}_venue_${HALL}`;
  const draft = { reviewType: 'event', reviewText: 'My unfinished words' };
  await page.addInitScript(([k, d]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ data: JSON.parse(d), timestamp: Date.now(), eventId: null })); }, [key, JSON.stringify(draft)] as const);
  let slow = false;
  await start(page, { reviews: async () => { if (slow) await new Promise((r) => setTimeout(r, 5000)); return []; } });
  slow = true;
  await send(page, 'open-review-modal', { event: { id: uuid(77), artist_name: 'Echo', artist_id: BAND, venue_name: 'The Hall', venue_id: HALL, event_date: '2026-05-02' } });
  await page.waitForTimeout(4000);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toContain('My unfinished words');
});
