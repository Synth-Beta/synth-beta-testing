import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInMobile } from '../e2e/helpers/fakeBackend';
import { fakeFeed, type FeedState } from '../e2e/helpers/fakeFeed';

// What Home shows, leaves out, and loads next. Sign-in and the database are faked: no account, no live data.

const state = (over: Partial<FeedState> = {}): FeedState => ({ total: 12, friendShows: [], saved: [], hiddenArtists: [], fail: () => fail(), ...over });
const card = (page: Page, n: number) => page.getByText(`Show ${n}`, { exact: true });

async function open(page: Page, s: FeedState) {
  const calls = await fakeBackend(page, fakeFeed(s));
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText(/^Show \d+$/).first()).toBeVisible({ timeout: 20_000 });
  // The notifications sheet covers the feed a moment after it loads.
  const later = page.getByText('Not now', { exact: true });
  await later.waitFor({ timeout: 10_000 }).then(() => later.click(), () => {});
  await expect(later).toBeHidden();
  return calls;
}

/** Scrolls the feed to the end and returns every show seen on the way (off-screen cards are not drawn). */
async function scrollThrough(page: Page, until = 0) {
  const seen = new Set<string>();
  let still = 0;
  await page.mouse.move(200, 500);
  for (let i = 0; i < 200 && still < 12 && !seen.has(`Show ${until}`); i++) {
    const before = seen.size;
    for (const t of await page.getByText(/^Show \d+$/).allInnerTexts()) seen.add(t);
    still = seen.size === before ? still + 1 : 0;
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(80);
  }
  return seen;
}

test('saved shows and hidden artists do not come back', async ({ page }) => {
  // The ranked list is an older copy that still has shows 2 and 3; friends and the bucket list add 150 and 151.
  await open(page, state({ total: 40, saved: [2, 150], hiddenArtists: [3, 151], friendShows: [150, 151, 152], bucketArtists: [151] }));
  const seen = await scrollThrough(page);
  expect(seen).toContain('Show 1');
  expect(seen).toContain('Show 152');
  for (const gone of ['Show 2', 'Show 3', 'Show 150', 'Show 151']) expect(seen).not.toContain(gone);
});

test('the feed goes on after the first 50 shows', async ({ page }) => {
  const calls = await open(page, state({ total: 70 }));
  const seen = await scrollThrough(page, 70);
  expect(seen).toContain('Show 70');
  const offsets = calls.filter((c) => c.name === 'rpc/get_or_refresh_feed_v5_cached').map((c) => c.body.p_offset);
  expect(offsets.filter((o) => o === 50)).toHaveLength(1);
});

test('a feed that fits on one page is not asked for again', async ({ page }) => {
  const calls = await open(page, state({ total: 12 }));
  expect(await scrollThrough(page)).toContain('Show 12');
  expect(calls.filter((c) => c.name.includes('feed_v5') && c.body.p_offset > 0)).toHaveLength(0);
});

test('when more shows cannot load, there is a way to try again', async ({ page }) => {
  const s = state({ total: 70, moreDown: true });
  await open(page, s);
  const retry = page.getByRole('button', { name: 'Could not load more shows. Try again' });
  await scrollThrough(page);
  await expect(retry).toBeVisible();
  await page.screenshot({ path: 'test-results/m-feed-more.png' });
  s.moreDown = false;
  await retry.click();
  expect(await scrollThrough(page, 70)).toContain('Show 70');
});

test('bucket-list shows have their picture', async ({ page }) => {
  await page.route('https://img.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }));
  const wanted = page.waitForRequest('https://img.example/160.jpg', { timeout: 40_000 });
  await open(page, state({ bucketArtists: [160] }));
  await scrollThrough(page, 160);
  await wanted;
});
