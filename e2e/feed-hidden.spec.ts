import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInWeb } from './helpers/fakeBackend';
import { artist, fakeFeed, type FeedState } from './helpers/fakeFeed';

// What Home leaves out and how to take it back. Sign-in and the database are faked: no account, no live data.

const state = (over: Partial<FeedState> = {}): FeedState => ({ total: 20, friendShows: [], saved: [], hiddenArtists: [], fail: () => fail(), ...over });

async function open(page: Page, s: FeedState) {
  const calls = await fakeBackend(page, fakeFeed(s));
  await signInWeb(page);
  await expect(card(page, 1)).toBeVisible({ timeout: 20_000 });
  return calls;
}
const card = (page: Page, n: number) => page.getByText(`Show ${n}`, { exact: true });

async function hide(page: Page, n: number) {
  const item = page.locator('.thread-item').filter({ has: card(page, n) });
  await item.getByRole('button', { name: /more/i }).click();
  await page.getByRole('menuitem', { name: /recommend/i }).click();
}

test("a friend's show by an artist you hid stays out of your feed", async ({ page }) => {
  await open(page, state({ friendShows: [150, 151], hiddenArtists: [150] }));
  await expect(card(page, 151)).toBeAttached();
  await expect(card(page, 150)).toHaveCount(0);
});

test('hiding an artist can be undone in place', async ({ page }) => {
  const calls = await open(page, state());
  await hide(page, 2);
  const line = page.getByRole('status').filter({ hasText: 'Artist 2 is hidden from your feed.' });
  await expect(line).toBeVisible();
  await expect(card(page, 2)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/feed-hidden.png' });
  await line.getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 2)).toBeVisible();
  await expect.poll(() => calls.some((c) => c.method === 'DELETE' && c.name === 'user_artist_exclusions' && c.search.includes(artist(2)))).toBe(true);
});

test('hiding that fails says so under the show', async ({ page }) => {
  await open(page, state({ hideDown: true }));
  await hide(page, 2);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not hide Artist 2. Please try again.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/feed-hide-failed.png' });
  await expect(card(page, 2)).toBeVisible();
});

test("Refresh Feed keeps friends' shows", async ({ page }) => {
  await open(page, state({ total: 12, friendShows: [150] }));
  await expect(card(page, 150)).toBeAttached();
  const more = page.getByRole('button', { name: /load more|refresh feed/i });
  if (/load more/i.test(await more.innerText())) await more.click();
  const refresh = page.getByRole('button', { name: 'Refresh Feed' });
  const done = page.waitForResponse((r) => /rpc\/get_(or_refresh|personalized)_feed_v5/.test(r.url()));
  await refresh.click();
  await done;
  await page.waitForTimeout(500);
  await expect(card(page, 150)).toBeAttached();
});
