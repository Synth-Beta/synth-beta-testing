import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInMobile, uuid } from '../e2e/helpers/fakeBackend';

// Artist and venue pages against a pretend backend: needs no account, touches no live data.
const rows = {
  artists: [{ id: uuid(11), name: 'Test Band', genres: [], image_url: null }],
  venues: [{ id: uuid(1), name: 'Test Hall', city: 'Austin', image_url: null }],
};

/** The session is saved once the sign-in form is gone, so opening a link keeps it. */
const signedIn = (page: Page) => expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 40_000 });

for (const kind of ['artist', 'venue'] as const) {
  test(`${kind} page: a failed load offers a retry instead of "no shows"`, async ({ page }) => {
    let down = true;
    await fakeBackend(page, { tables: { ...rows, events: () => (down ? fail() : []) } });
    await signInMobile(page);
    await signedIn(page);
    await page.goto(`/${kind}/${kind === 'artist' ? uuid(11) : uuid(1)}`);
    await expect(page.getByText(`Could not load this ${kind}`, { exact: false })).toBeVisible({ timeout: 40_000 });
    await expect(page.getByText(/No upcoming shows/)).toHaveCount(0);
    await page.screenshot({ path: `test-results/${kind}-failed-mobile.png` });
    down = false;
    await page.getByText('Try again', { exact: true }).click();
    await expect(page.getByText(/No upcoming shows/)).toBeVisible();
  });
}

test('a venue is scored on its venue rating, the same number web shows', async ({ page }) => {
  await fakeBackend(page, { tables: { ...rows, reviews: [
    { id: uuid(21), user_id: uuid(90), venue_id: uuid(1), rating: 5, venue_rating: 2, is_public: true, is_draft: false, created_at: '2026-01-02T00:00:00Z' },
  ] } });
  await signInMobile(page);
  await signedIn(page);
  await page.goto(`/venue/${uuid(1)}`);
  await expect(page.getByText('2.0 avg rating')).toBeVisible({ timeout: 40_000 });
});
