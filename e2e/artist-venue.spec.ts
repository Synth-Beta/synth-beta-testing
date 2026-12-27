import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, person, signInWeb, uuid } from './helpers/fakeBackend';

// Artist and venue pages against a pretend backend: needs no account, touches no live data.
const FILLMORE = uuid(1);
const SILVER_SPRING = uuid(2);
const venues = [
  // Listed first on purpose: a name search for "The Fillmore" finds this one too.
  { id: SILVER_SPRING, name: 'The Fillmore Silver Spring', city: 'Silver Spring', state: 'MD' },
  { id: FILLMORE, name: 'The Fillmore', city: 'San Francisco', state: 'CA' },
];
const artists = [
  { id: uuid(11), name: 'First Band', identifier: 'jambase:11', image_url: 'https://example.com/first.jpg' },
  { id: uuid(12), name: 'Second Band', identifier: 'jambase:12', image_url: null },
];
const review = (over: object) => ({
  user_id: uuid(90), is_public: true, is_draft: false, created_at: '2026-01-02T00:00:00Z', Event_date: '2026-01-01',
  venue_id: null, artist_id: null, opener_artist_id: null, rating: 5, ...over,
});
const open = (page: Page, event: string, detail: object) =>
  page.evaluate(([e, d]) => { window.dispatchEvent(new CustomEvent(e as string, { detail: d })); }, [event, detail] as const);

test('following a venue follows that venue, not one with a similar name', async ({ page }) => {
  const calls = await fakeBackend(page, { tables: { venues } });
  await signInWeb(page);
  await open(page, 'open-venue-card', { venueId: FILLMORE, venueName: 'The Fillmore' });
  await page.getByTestId('venue-follow-button').click();
  await expect(page.getByTestId('venue-follow-button')).toHaveText('Following');
  const saves = calls.filter((c) => c.name === 'user_venue_relationships' && c.method === 'POST');
  expect(saves.map((c) => c.body.venue_id)).toEqual([FILLMORE]);
  await expect.poll(() => calls.filter((c) => c.name === 'rpc/get_or_create_verified_chat').map((c) => c.body.p_entity_id)).toEqual([FILLMORE]);
});

test('a follow that fails to save says so', async ({ page }) => {
  await fakeBackend(page, { tables: { venues, user_venue_relationships: ({ request }) => (request.method() === 'POST' ? fail() : []) } });
  await signInWeb(page);
  await open(page, 'open-venue-card', { venueId: FILLMORE, venueName: 'The Fillmore' });
  await page.getByTestId('venue-follow-button').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save' })).toBeVisible();
  await expect(page.getByTestId('venue-follow-button')).toHaveText('Follow');
});

test('one artist never shows another artist\'s photo or rating', async ({ page }) => {
  await fakeBackend(page, { tables: { artists, reviews: [review({ id: uuid(21), artist_id: uuid(11) })], users: [person(uuid(90), 'Fan')].concat(person('11111111-1111-4111-8111-111111111111', 'Me')) } });
  await signInWeb(page);
  await open(page, 'open-artist-card', { artistId: uuid(11), artistName: 'First Band' });
  const card = page.getByRole('dialog', { name: /Artist details/ });
  await expect(card.getByText('1 review', { exact: false }).first()).toBeVisible();
  await open(page, 'open-artist-card', { artistId: uuid(12), artistName: 'Second Band' });
  await expect(card.getByText('No reviews yet for Second Band')).toBeVisible();
  await expect(card.getByText('1 review', { exact: false })).toHaveCount(0);
  await expect(card.locator('img[alt="Second Band"]')).toHaveCount(0);
});

test.describe('in Eastern time, like the saved show times', () => {
test.use({ timezoneId: 'America/New_York' });
test('a show that started earlier today is still listed as upcoming', async ({ page }) => {
  // 12:01 AM today in New York, whatever zone the tests run in.
  const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/New_York' }).split(':').map(Number);
  const earlier = new Date(Date.now() - (h * 60 + m - 1) * 60_000);
  await fakeBackend(page, { tables: { artists, events: ({ url }) =>
    // Only the upcoming query asks for "from today on".
    (url.searchParams.getAll('event_date').some((v) => v.startsWith('gte')) ? [{ id: uuid(31), artist_id: uuid(12), event_date: earlier.toISOString(), venue_name: 'Tonight Hall' }] : []) } });
  await signInWeb(page);
  await open(page, 'open-artist-card', { artistId: uuid(12), artistName: 'Second Band' });
  const card = page.getByRole('dialog', { name: /Artist details/ });
  await expect(card.getByText('Tonight Hall')).toBeVisible();
  await expect(card.getByRole('heading', { name: /Upcoming shows/ })).toBeVisible();
  await expect(card.getByRole('heading', { name: /Past shows/ })).toHaveCount(0);
});
});

for (const kind of ['artist', 'venue'] as const) {
  test(`${kind} page: a failed load offers a retry instead of "no shows"`, async ({ page }) => {
    let down = true;
    await fakeBackend(page, { tables: { artists, venues, events: () => (down ? fail() : []) } });
    await signInWeb(page);
    await open(page, `open-${kind}-card`, kind === 'artist' ? { artistId: uuid(12), artistName: 'Second Band' } : { venueId: FILLMORE, venueName: 'The Fillmore' });
    const card = page.getByRole('dialog', { name: /details/ });
    await expect(card.getByText(`Could not load this ${kind}`, { exact: false })).toBeVisible();
    await expect(card.getByText(/No shows listed/)).toHaveCount(0);
    // Desktop used to draw a second title bar over the left menu.
    await expect(page.locator('.mobile-header')).toHaveCount(0);
    await page.screenshot({ path: `test-results/${kind}-failed-web.png` });
    down = false;
    await card.getByRole('button', { name: 'Try again' }).click();
    await expect(card.getByText(/No shows listed/)).toBeVisible();
  });

  test(`a link to ${kind === "artist" ? "an artist" : "a venue"} that no longer exists says so instead of staying blank`, async ({ page }) => {
    await fakeBackend(page, {});
    await signInWeb(page);
    await page.goto(`/${kind}/${uuid(77)}`);
    await expect(page).toHaveURL(/not-found/);
  });
}
