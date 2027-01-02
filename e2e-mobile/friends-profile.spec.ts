import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, person, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Profiles and friends against a pretend backend: needs no account, touches no live data.
const ANA = uuid(1);
const people = [person(ME, 'Me Tester'), { ...person(ANA, 'Ana Lopez'), username: 'ana.live', is_public_profile: true }];
const both = [
  { id: uuid(101), user_id: ME, related_user_id: ANA, relationship_type: 'friend', status: 'accepted', created_at: '2026-01-01T00:00:00Z' },
  { id: uuid(102), user_id: ANA, related_user_id: ME, relationship_type: 'friend', status: 'accepted', created_at: '2026-01-01T00:00:00Z' },
];

async function openAt(page: Page, path: string, tables: Record<string, Source>, rpcs: Record<string, Source> = {}) {
  await fakeBackend(page, { tables: { users: people, ...tables }, rpcs });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 40_000 });
  await page.goto(path);
}

test('one friend counts as one, on your profile and theirs', async ({ page }) => {
  await openAt(page, `/user/${ANA}`, { user_relationships: both });
  const friends = page.getByText('Friends', { exact: true }).first().locator('..');
  await expect(friends).toHaveText('1Friends', { timeout: 40_000 });
  await page.goto('/discover');
  await page.getByRole('button', { name: 'Profile', exact: true }).last().click({ timeout: 40_000 });
  await expect(page.getByRole('button').filter({ hasText: /^\d+Friends$/ })).toHaveText('1Friends', { timeout: 40_000 });
});

test('friends that fail to load are not shown as "no friends"', async ({ page }) => {
  let down = true;
  await openAt(page, '/profile-friends', { user_relationships: () => (down ? fail() : both) });
  await expect(page.getByText('Could not load your friends.')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/No friends yet/)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friends-failed-mobile.png' });
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('Ana Lopez')).toBeVisible();
});

test('a profile that fails to load can be tried again', async ({ page }) => {
  let down = true;
  await openAt(page, `/user/${ANA}`, { users: ({ url }) => (down && url.search.includes(ANA) ? fail() : people) });
  await expect(page.getByText('Could not load this profile.', { exact: false })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('This profile is not available.')).toHaveCount(0);
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('@ana.live')).toBeVisible();
});

test('a friend is not offered "Add friend" when the check fails', async ({ page }) => {
  let down = true;
  await openAt(page, `/user/${ANA}`, { user_relationships: () => (down ? fail() : both) });
  await expect(page.getByText('@ana.live')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('Add friend', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friend-status-mobile.png' });
  down = false;
  await page.getByText(/Could not load friend status/).click();
  await expect(page.getByLabel('Friends', { exact: true })).toBeVisible();
});

test('reviews and saved shows that fail to load can be tried again', async ({ page }) => {
  let down = true;
  await openAt(page, `/user/${ANA}`, {
    reviews: () => (down ? fail() : []),
    user_event_relationships: ({ url }) => (down && url.search.includes(ANA) ? fail() : []),
  });
  await expect(page.getByText('Could not load these reviews.')).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: 'test-results/profile-reviews-failed-mobile.png' });
  await page.getByText('Interested', { exact: true }).click();
  await expect(page.getByText('Could not load these shows.')).toBeVisible();
  await expect(page.getByText('No interested events yet.')).toHaveCount(0);
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('No interested events yet.')).toBeVisible();
  await page.getByText('Events', { exact: true }).last().click();
  await expect(page.getByText('This user has not published any reviews yet.')).toBeVisible();
});

test('someone you blocked can be unblocked from their profile link', async ({ page }) => {
  let blocked = true;
  await openAt(page, `/user/${ANA}`, { users: () => (blocked ? people.filter((p) => p.user_id !== ANA) : people) }, {
    is_user_blocked: () => blocked as any,
    unblock_user: () => { blocked = false; return null as any; },
  });
  await expect(page.getByText(/You blocked this person/)).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: 'test-results/profile-blocked-mobile.png' });
  await page.getByText('Unblock', { exact: true }).click();
  await expect(page.getByText('@ana.live')).toBeVisible();
});

test("the counts on someone else's profile open their lists, not yours", async ({ page }) => {
  const BEN = uuid(2);
  const everyone = [...people, { ...person(BEN, 'Ben Okafor'), username: 'ben_shows' }];
  const anaBen = { id: uuid(103), user_id: ANA, related_user_id: BEN, relationship_type: 'friend', status: 'accepted', created_at: '2026-01-01T00:00:00Z' };
  await openAt(page, `/user/${ANA}`, {
    users: everyone,
    user_relationships: ({ url }) => (decodeURIComponent(url.search).includes(`(user_id.eq.${ANA},related_user_id.eq.${ANA})`) ? [anaBen] : []),
    artist_follows: ({ url }) => (url.search.includes(ANA) ? [{ id: uuid(600), user_id: ANA, artist_id: uuid(700), created_at: '2026-01-01T00:00:00Z' }] : []),
    artists: [{ id: uuid(700), name: 'Phosphor', image_url: null }],
  });
  await page.getByRole('button').filter({ hasText: /^1Friends$/ }).click({ timeout: 40_000 });
  await expect(page.getByText('Ben Okafor')).toBeVisible();
  await page.screenshot({ path: 'test-results/their-friends-mobile.png' });
  await page.goBack();
  await page.getByRole('button').filter({ hasText: /^1Following$/ }).click();
  await expect(page.getByText('Phosphor')).toBeVisible();
});

test('accepting a request shows their friends-only reviews straight away', async ({ page }) => {
  let friends = false;
  const asked = [{ ...both[1], status: 'pending' }];
  await openAt(page, `/user/${ANA}`, {
    user_relationships: () => (friends ? both : asked),
    reviews: ({ url }) => (friends && url.search.includes(ANA)
      ? [{ id: uuid(300), user_id: ANA, event_id: uuid(400), rating: 4, review_text: 'Loud', was_there: true, is_draft: false, is_public: false, created_at: '2026-01-02T00:00:00Z' }]
      : []),
    events: [{ id: uuid(400), title: 'Phosphor Live', event_date: '2026-01-01T20:00:00Z', artist_id: null, venue_id: null }],
  }, { accept_friend_request: () => { friends = true; return null as any; } });
  await expect(page.getByText('This user has not published any reviews yet.')).toBeVisible({ timeout: 40_000 });
  await page.getByLabel('Accept friend request').click();
  await expect(page.getByText('4 Star Reviews', { exact: false })).toBeVisible();
});

test('saved shows that only partly load are not shown as the whole list', async ({ page }) => {
  const ids = Array.from({ length: 100 }, (_, i) => uuid(1000 + i));
  let down = true;
  await openAt(page, `/user/${ANA}`, {
    user_event_relationships: ({ url }) => (url.search.includes(ANA)
      ? ids.map((event_id, i) => ({ id: uuid(5000 + i), user_id: ANA, event_id, relationship_type: 'interested', created_at: '2026-01-01T00:00:00Z' })) : []),
    // Shows are read 80 at a time; the second batch fails.
    events: ({ url }) => (down && url.search.includes(ids[99]) ? fail() : ids.map((id, i) => ({ id, title: `Show ${i}`, event_date: '2099-01-01T20:00:00Z', artist_id: null, venue_id: null }))),
  });
  await page.getByText('Interested', { exact: true }).first().click({ timeout: 40_000 });
  await expect(page.getByText('Could not load these shows.')).toBeVisible();
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('Show 99', { exact: true })).toBeVisible();
});

test('reviews that could not refresh after accepting a request say so', async ({ page }) => {
  let down = false;
  const pub = { id: uuid(300), user_id: ANA, event_id: null, rating: 4, review_text: 'Loud', was_there: true, is_draft: false, is_public: true, created_at: '2026-01-02T00:00:00Z' };
  await openAt(page, `/user/${ANA}`, {
    user_relationships: () => (down ? both : [{ ...both[1], status: 'pending' }]),
    reviews: ({ url }) => (down ? fail() : url.search.includes(ANA) ? [pub] : []),
  }, { accept_friend_request: () => { down = true; return null as any; } });
  await expect(page.getByText('4 Star Reviews', { exact: false })).toBeVisible({ timeout: 40_000 });
  await page.getByLabel('Accept friend request').click();
  await expect(page.getByText('Could not refresh. This list may be out of date.')).toBeVisible();
  await page.screenshot({ path: 'test-results/profile-stale-mobile.png' });
});

test('a failed refresh of your saved shows says so even when they are all past', async ({ page }) => {
  let down = false;
  await openAt(page, '/discover', {
    user_event_relationships: () => (down ? fail() : [{ id: uuid(500), user_id: ME, event_id: uuid(400), relationship_type: 'interested', created_at: '2026-01-01T00:00:00Z' }]),
    events: [{ id: uuid(400), title: 'Old show', event_date: '2020-01-01T20:00:00Z', artist_id: null, venue_id: null }],
  });
  const profileTab = page.getByRole('button', { name: 'Profile', exact: true }).last();
  await profileTab.click({ timeout: 40_000 });
  await page.getByText('Interested', { exact: true }).last().click({ timeout: 40_000 });
  await expect(page.getByText('No upcoming events')).toBeVisible();
  down = true;
  await profileTab.click(); // tapping the tab again refreshes
  await expect(page.getByText('Could not refresh. This list may be out of date.')).toBeVisible();
  down = false;
  await page.getByText('Try again', { exact: true }).click();
  await expect(page.getByText('Could not refresh. This list may be out of date.')).toHaveCount(0);
});
