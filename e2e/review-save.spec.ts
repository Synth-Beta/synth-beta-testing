import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Saving and reading reviews against a pretend backend: needs no account, touches no live data.
test.use({ timezoneId: 'America/Los_Angeles' });

const BAND = uuid(11);
const OTHER_BAND = uuid(12); // same name, listed first, so a name search finds this one
const HALL = uuid(21);
const MINE = uuid(31);
const artists = [
  { id: OTHER_BAND, name: 'Echo', identifier: 'jambase:12', image_url: null },
  { id: BAND, name: 'Echo', identifier: 'jambase:11', image_url: null },
];
const venues = [{ id: HALL, name: 'The Hall', city: 'Oakland', state: 'CA', identifier: 'jambase:21' }];
const mine = {
  id: MINE, user_id: ME, artist_id: BAND, venue_id: HALL, event_id: null, events: null, Event_date: '2026-05-01', is_public: true, is_draft: false,
  rating: 4, review_text: 'First night was great', review_type: 'event', created_at: '2026-05-02T00:00:00Z',
  artist_performance_rating: 4, production_rating: 4, venue_rating: 4, location_rating: 4, value_rating: 4,
  venue_feedback: 'Old venue note', photos: ['data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>'], videos: [], attendees: [], likes_count: 0, comments_count: 0,
  custom_setlist: [{ id: 'a', title: 'Main set', isAutoTitle: false, songs: [{ song_name: 'The Cutter', position: 1 }] }],
};
const backend = (page: Page, tables: Record<string, Source> = {}) =>
  fakeBackend(page, { tables: { artists, venues, reviews: [mine], ...tables } });
const send = (page: Page, event: string, detail: object) =>
  page.evaluate(([e, d]) => { window.dispatchEvent(new CustomEvent(e as string, { detail: d })); }, [event, detail] as const);

/** A quick review of Echo at The Hall on `day`, ready to submit. */
async function quickReview(page: Page, day: string) {
  await send(page, 'open-review-modal', {
    event: { id: 'new-review', artist_name: 'Echo', artist_id: BAND, venue_name: 'The Hall', venue_id: HALL, event_date: day },
  });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /A star rating and a few words/ }).click();
  await dialog.getByRole('button', { name: /^Next/ }).click();
  await dialog.getByRole('button', { name: 'Rate 5 stars' }).click();
  await dialog.locator('textarea').first().fill('Second night was even better');
  await dialog.getByRole('button', { name: /^Next/ }).click();
  return dialog;
}

test('a review of another night is saved on its own, for the artist that was picked', async ({ page }) => {
  const calls = await backend(page);
  await signInWeb(page);
  const dialog = await quickReview(page, '2026-05-02');
  await dialog.getByRole('button', { name: 'Submit Review' }).click();
  await expect.poll(() => calls.filter((c) => c.name === 'reviews' && c.method === 'POST').length).toBe(1);
  const saved = calls.find((c) => c.name === 'reviews' && c.method === 'POST')!.body;
  expect(saved).toMatchObject({ artist_id: BAND, venue_id: HALL, Event_date: '2026-05-02', review_text: 'Second night was even better' });
  expect(calls.filter((c) => c.name === 'reviews' && c.method === 'PATCH')).toEqual([]);
});

test('if the database refuses a second night, the first review survives and the form says why', async ({ page }) => {
  const calls = await backend(page, {
    reviews: ({ request }) => (request.method() === 'POST' ? fail(409, { code: '23505', message: 'duplicate key value violates unique constraint' }) : [mine]),
  });
  await signInWeb(page);
  const dialog = await quickReview(page, '2026-05-02');
  await dialog.getByRole('button', { name: 'Submit Review' }).click();
  await expect(dialog.getByRole('alert')).toContainText('You already reviewed this artist at this venue from May 1, 2026');
  await expect(dialog.getByRole('alert')).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('other-night.png') });
  expect(calls.filter((c) => c.name === 'reviews' && c.method === 'PATCH')).toEqual([]);
});

test('a review that cannot be saved says so and keeps what was written', async ({ page }) => {
  await backend(page, { reviews: ({ request }) => (request.method() === 'POST' ? fail() : []) });
  await signInWeb(page);
  const dialog = await quickReview(page, '2026-05-02');
  await dialog.getByRole('button', { name: 'Submit Review' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Your review was not saved');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.locator('textarea').first()).toHaveValue('Second night was even better');
});

test('emptying a note and removing a photo while editing clears them', async ({ page }) => {
  const calls = await backend(page);
  await signInWeb(page);
  await send(page, 'synth-open-review-edit', { reviewId: MINE });
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Edit review' })).toBeVisible({ timeout: 20_000 });
  const save = dialog.getByRole('button', { name: 'Save changes' });
  let removed = false;
  for (let i = 0; i < 10 && !(await save.isVisible()); i++) {
    for (const note of await dialog.locator('textarea').all()) {
      if ((await note.inputValue()) === 'Old venue note') await note.fill('');
    }
    const photo = dialog.getByLabel(/^(Thumbnail p|P)hoto$/).first();
    if (await dialog.getByText('Your story', { exact: true }).isVisible()) {
      await photo.click();
      await page.getByRole('button', { name: 'Remove Photo' }).click();
      const sure = page.getByRole('alertdialog').getByRole('button', { name: /remove/i });
      if (await sure.isVisible().catch(() => false)) await sure.click();
      await expect(photo).toBeHidden();
      removed = true;
    }
    const label = await dialog.getByText(/^Step \d+ of/).textContent();
    await dialog.getByRole('button', { name: /^Next/ }).click();
    await expect(dialog.getByText(/^Step \d+ of/)).not.toHaveText(label!);
  }
  expect(removed).toBe(true);
  await save.click();
  await expect.poll(() => calls.filter((c) => c.name === 'reviews' && c.method === 'PATCH').length).toBeGreaterThan(0);
  const saved = calls.find((c) => c.name === 'reviews' && c.method === 'PATCH')!.body;
  expect(saved.venue_feedback).toBeNull();
  expect(saved.photos).toEqual([]);
  expect(saved.artist_id).toBe(BAND);
  expect(saved.custom_setlist).toEqual(mine.custom_setlist); // typed setlists used to be dropped on web
});

test('a review page shows the right day, retries a failed load, and says when a delete fails', async ({ page }) => {
  let down = true;
  await backend(page, {
    users: [person(ME, 'Me Tester')],
    reviews: ({ request, url }) => {
      if (request.method() === 'DELETE' || request.method() === 'PATCH') return fail();
      // Only the review page itself asks for this column.
      if (down && url.searchParams.get('select')?.includes('opener_feedback')) return fail();
      return [mine];
    },
  });
  await signInWeb(page);
  await send(page, 'open-review-by-id', { reviewId: MINE });
  await expect(page.getByText('Could not load this review')).toBeVisible({ timeout: 20_000 });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/May 1, 2026/).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('review-page.png') });
  await page.getByRole('dialog', { name: 'Review' }).getByRole('button', { name: 'More options' }).click();
  await page.getByText('Delete', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not delete this post' }).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('delete-failed.png') });
});
