import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInWeb } from './helpers/fakeBackend';
import { cityRpcs, type CityName, type CityState } from './helpers/fakeCities';
import { fakeFeed } from './helpers/fakeFeed';

// Home when you pick another city, save a show, or lose the connection. Everything is faked: no account, no live data.

const state = (over: Partial<CityState> = {}): CityState => ({ total: 20, down: {}, slowMs: {}, fail: () => fail(), ...over });
const shows = (page: Page, city: CityName) => page.locator('.thread-item').filter({ hasText: new RegExp(`${city} Artist \\d+`) });

async function open(page: Page, s: CityState) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('synth_browse_location_v1')) {
      localStorage.setItem('synth_browse_location_v1', JSON.stringify({ coords: { latitude: 38.9, longitude: -77.04 }, label: 'Washington, DC', radiusMiles: 50 }));
    }
  });
  const calls = await fakeBackend(page, { rpcs: cityRpcs(s) });
  await signInWeb(page);
  await expect(shows(page, 'Washington').first()).toBeVisible({ timeout: 20_000 });
  return calls;
}

async function pickCity(page: Page, city: CityName) {
  await page.getByRole('button', { name: /^Location:/ }).click();
  await page.getByPlaceholder('Search a city').fill(city);
  await page.getByRole('button', { name: new RegExp(`^${city}`) }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^Location: ${city}`) })).toBeVisible();
}

test('picking a city shows a loader, not the old city, and asks for the feed once', async ({ page }) => {
  const calls = await open(page, state({ slowMs: { Chicago: 2500 } }));
  const from = calls.length;
  await pickCity(page, 'Chicago');
  await expect(shows(page, 'Washington')).toHaveCount(0, { timeout: 1500 });
  await expect(shows(page, 'Chicago').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(3000);
  expect(calls.slice(from).filter((c) => /feed_v5/.test(c.name) && !/invalidate/.test(c.name))).toHaveLength(1);
});

test('a slow answer for the last city never replaces the city you are on', async ({ page }) => {
  await open(page, state({ slowMs: { Chicago: 4000 } }));
  await pickCity(page, 'Chicago');
  await pickCity(page, 'Seattle');
  await expect(shows(page, 'Seattle').first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(5000);
  await expect(shows(page, 'Seattle').first()).toBeVisible();
  await expect(shows(page, 'Chicago')).toHaveCount(0);
});

test('when the new city cannot load, the old city is not shown under its name', async ({ page }) => {
  const s = state({ down: { Chicago: true } });
  await open(page, s);
  await pickCity(page, 'Chicago');
  await expect(page.getByText('Having trouble loading — retrying…')).toBeVisible({ timeout: 20_000 });
  await expect(shows(page, 'Washington')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/feed-city-down.png' });
  s.down.Chicago = false;
  await expect(shows(page, 'Chicago').first()).toBeVisible({ timeout: 20_000 });
});

test('saving a show keeps your place in a long feed', async ({ page }) => {
  await open(page, state({ total: 60 }));
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect.poll(() => shows(page, 'Washington').count()).toBeGreaterThanOrEqual(38);
  const card = shows(page, 'Washington').nth(30);
  const name = await card.getByText(/^Washington Artist \d+$/).first().innerText();
  await card.getByRole('button', { name: /interested/i }).first().click();
  await expect(page.getByText(name, { exact: true })).toHaveCount(0, { timeout: 5000 });
  await page.waitForTimeout(1500);
  expect(await shows(page, 'Washington').count()).toBeGreaterThanOrEqual(38);
});

test('Load More and Refresh Feed say so when they fail, and work on the next try', async ({ page }) => {
  const s = state({ total: 25, moreDown: true });
  await open(page, s);
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load more shows. Please try again.' })).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: 'test-results/feed-more-failed.png' });
  s.moreDown = false;
  await page.getByRole('button', { name: 'Load More' }).click();
  await expect.poll(() => shows(page, 'Washington').count()).toBe(25);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load more' })).toHaveCount(0);

  s.down.Washington = true;
  await page.getByRole('button', { name: 'Refresh Feed' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not refresh your feed' })).toBeVisible({ timeout: 15_000 });
  expect(await shows(page, 'Washington').count()).toBe(25);
});

test('the last page is not lost when it was fetched ahead of time', async ({ page }) => {
  await open(page, state({ total: 150 }));
  const end = page.getByRole('button', { name: 'Refresh Feed' });
  for (let i = 0; i < 12 && !(await end.isVisible()); i++) {
    await page.getByRole('button', { name: 'Load More' }).click();
    await page.waitForTimeout(400);
  }
  expect(await shows(page, 'Washington').count()).toBe(150);
});

test("friends' shows that do not fit on the first page appear further down", async ({ page }) => {
  const friendShows = [150, 151, 152, 153, 154, 155, 156, 157];
  await fakeBackend(page, fakeFeed({ total: 100, friendShows, saved: [], hiddenArtists: [], fail: () => fail() }));
  await signInWeb(page);
  await expect(page.getByText('Show 1', { exact: true })).toBeVisible({ timeout: 20_000 });
  const end = page.getByRole('button', { name: 'Refresh Feed' });
  for (let i = 0; i < 10 && !(await end.isVisible()); i++) {
    await page.getByRole('button', { name: 'Load More' }).click();
    await page.waitForTimeout(400);
  }
  const titles = await page.locator('.thread-item').getByText(/^Show \d+$/).allInnerTexts();
  for (const n of friendShows) expect(titles.filter((t) => t === `Show ${n}`)).toHaveLength(1);
  expect(new Set(titles).size).toBe(titles.length);
});

test('losing the connection says so instead of showing an empty Home, and it recovers', async ({ page, context }) => {
  const s = state({ slowMs: { Chicago: 1500 }, down: { Chicago: true } });
  await open(page, s);
  await pickCity(page, 'Chicago');
  await context.setOffline(true);
  await expect(page.getByText('You are offline. Shows will load when you reconnect.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Load More' })).toHaveCount(0);
  s.down.Chicago = false;
  await context.setOffline(false);
  await expect(shows(page, 'Chicago').first()).toBeVisible({ timeout: 20_000 });
});

test('a radius you picked before is used for the first load, not 50 miles and then yours', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('synth_browse_location_v1', JSON.stringify({ coords: { latitude: 38.9, longitude: -77.04 }, label: 'Washington, DC', radiusMiles: 25 })));
  const calls = await open(page, state());
  await page.waitForTimeout(2000);
  const radii = calls.filter((c) => /feed_v5/.test(c.name) && !/invalidate/.test(c.name)).map((c) => c.body.p_radius_miles);
  expect([...new Set(radii)]).toEqual([25]);
});

test('an empty answer followed by a failure keeps retrying until shows load', async ({ page }) => {
  test.setTimeout(90_000);
  let step: 'empty' | 'down' | 'up' = 'empty';
  const up = cityRpcs(state()).get_personalized_feed_v5 as (ctx: any) => unknown;
  const feed = (ctx: any) => (step === 'empty' ? [] : step === 'down' ? fail() : up(ctx));
  await fakeBackend(page, { rpcs: { get_or_refresh_feed_v5_cached: feed, get_personalized_feed_v5: feed } });
  await signInWeb(page);
  await expect(page.getByText('No events found')).toBeVisible({ timeout: 20_000 });
  step = 'down';
  await expect(page.getByText('Having trouble loading — retrying…')).toBeVisible({ timeout: 30_000 });
  step = 'up';
  await expect(page.getByText(/Artist 1$/).first()).toBeVisible({ timeout: 25_000 });
});
