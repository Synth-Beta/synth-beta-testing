import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, person, signInMobile, ME, uuid } from '../e2e/helpers/fakeBackend';
import { cityRpcs, type CityName, type CityState } from '../e2e/helpers/fakeCities';
import { fakeFeed } from '../e2e/helpers/fakeFeed';

// Home when you pick another city or lose the connection. Everything is faked: no account, no live data.

const state = (over: Partial<CityState> = {}): CityState => ({ total: 20, down: {}, slowMs: {}, fail: () => fail(), ...over });
const shows = (page: Page, city: CityName) => page.getByText(new RegExp(`^${city} Artist \\d+$`));

async function open(page: Page, s: CityState) {
  const calls = await fakeBackend(page, { rpcs: cityRpcs(s), tables: { events: () => (s.down.Washington ? fail() : []), events_with_artist_venue: () => (s.down.Washington ? fail() : []) } });
  await signInMobile(page);
  await expect(shows(page, 'Washington').first()).toBeVisible({ timeout: 40_000 });
  const later = page.getByText('Not now', { exact: true });
  await later.waitFor({ timeout: 10_000 }).then(() => later.click(), () => {});
  await expect(later).toBeHidden();
  return calls;
}

test('picking a city shows a loader, not the old city', async ({ page }) => {
  await open(page, state({ slowMs: { Chicago: 4000 } }));
  await page.getByRole('button', { name: /^Location:/ }).click();
  await page.getByPlaceholder('e.g., New York or Los Angeles').fill('Chicago');
  await page.getByText(/^Chicago, IL/).first().click();
  await expect(page.getByRole('progressbar', { name: 'Loading feed' })).toBeVisible({ timeout: 2500 });
  await expect(shows(page, 'Washington')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Location: Chicago/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/m-feed-city.png' });
  await expect(shows(page, 'Chicago').first()).toBeVisible({ timeout: 20_000 });
});

test('a refresh with no connection keeps your shows and says it failed', async ({ page }) => {
  const s = state();
  await open(page, s);
  s.down.Washington = true;
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Could not refresh your feed. Try again' });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await expect(shows(page, 'Washington').first()).toBeVisible();
  await expect(page.getByText('No events yet. Pull to refresh.')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/m-feed-refresh-failed.png' });
  s.down.Washington = false;
  await retry.click();
  await expect(retry).toHaveCount(0, { timeout: 20_000 });
});

test('opening with no connection says it is having trouble, not that there are no events', async ({ page }) => {
  const down = () => fail();
  await fakeBackend(page, {
    rpcs: { get_or_refresh_feed_v5_cached: down, get_personalized_feed_v5: down },
    tables: { events: down, events_with_artist_venue: down },
  });
  await signInMobile(page);
  await expect(page.getByText('Having trouble loading. Retrying…')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('No events yet. Pull to refresh.')).toHaveCount(0);
});

test("friends' shows that do not fit on the first page appear further down", async ({ page }) => {
  const friendShows = Array.from({ length: 16 }, (_, i) => 150 + i);
  await fakeBackend(page, fakeFeed({ total: 100, friendShows, saved: [], hiddenArtists: [], fail: () => fail() }));
  await signInMobile(page);
  await expect(page.getByText(/^Show \d+$/).first()).toBeVisible({ timeout: 40_000 });
  const later = page.getByText('Not now', { exact: true });
  await later.waitFor({ timeout: 10_000 }).then(() => later.click(), () => {});
  const seen = new Set<string>();
  await page.mouse.move(200, 500);
  for (let i = 0, still = 0; i < 300 && still < 15; i++) {
    const before = seen.size;
    for (const t of await page.getByText(/^Show \d+$/).allInnerTexts()) seen.add(t);
    still = seen.size === before ? still + 1 : 0;
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(80);
  }
  for (const n of friendShows) expect(seen).toContain(`Show ${n}`);
});

test('a review of a typed-in show names its artist and venue on Home', async ({ page }) => {
  const PAL = uuid(71);
  await fakeBackend(page, {
    rpcs: cityRpcs(state()),
    tables: {
      users: [person(ME, 'Me Tester'), person(PAL, 'Pat Peer')],
      user_created_artists: [{ id: uuid(41), name: 'Garage Band' }],
      user_created_venues: [{ id: uuid(42), name: 'The Basement' }],
      reviews: [{ id: uuid(31), user_id: PAL, artist_id: null, venue_id: null, user_created_artist_id: uuid(41), user_created_venue_id: uuid(42), event_id: null, events: null,
        Event_date: '2026-05-01', rating: 5, review_text: 'Loud and brilliant', photos: [], is_public: true, is_draft: false, created_at: new Date().toISOString() }],
    },
  });
  await signInMobile(page);
  await expect(page.getByText(/Washington Artist 1$/).first()).toBeVisible({ timeout: 40_000 });
  const later = page.getByText('Not now', { exact: true });
  await later.waitFor({ timeout: 10_000 }).then(() => later.click(), () => {});
  await page.mouse.move(200, 500);
  const name = page.getByText(/Garage Band/).first();
  for (let i = 0; i < 40 && !(await name.isVisible()); i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
  }
  await expect(name).toBeVisible();
  await expect(page.getByText(/The Basement/).first()).toBeVisible();
});
