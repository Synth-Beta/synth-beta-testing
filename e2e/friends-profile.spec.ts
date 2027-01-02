import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, ME, person, signInWeb, uuid, type Source } from './helpers/fakeBackend';

// Profiles and friends against a pretend backend: needs no account, touches no live data.
const ANA = uuid(1);
const BEN = uuid(2);
const people = [
  person(ME, 'Me Tester'),
  { ...person(ANA, 'Ana Lopez'), username: 'ana.live', is_public_profile: true },
  { ...person(BEN, 'Ben Okafor'), username: 'ben_shows', is_public_profile: true },
];
const pair = (a: string, b: string, status = 'accepted') => [
  { id: uuid(100 + Number(a.slice(-1))), user_id: a, related_user_id: b, relationship_type: 'friend', status, created_at: '2026-01-01T00:00:00Z' },
];
const both = (a: string, b: string) => [...pair(a, b), { ...pair(b, a)[0], id: uuid(150) }];

async function start(page: Page, tables: Record<string, Source>, rpcs: Record<string, Source> = {}) {
  const calls = await fakeBackend(page, { tables: { users: people, ...tables }, rpcs });
  await signInWeb(page);
  return calls;
}
const open = (page: Page, userId?: string) =>
  page.evaluate((id) => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { userId: id } })), userId);
const stat = (page: Page, label: string) => page.locator('.user-info__stat').filter({ hasText: label });

test('your friends list shows real usernames and asks before unfriending', async ({ page }) => {
  let down = true;
  const calls = await start(page, { user_relationships: both(ME, ANA) }, { unfriend_user: () => (down ? fail() : []) });
  await open(page, ME);
  await stat(page, 'Friends').click();
  const list = page.getByRole('dialog');
  await expect(list.getByText('@ana.live')).toBeVisible();

  const sent = () => calls.filter((c) => c.name === 'rpc/unfriend_user').length;
  await list.getByRole('button', { name: 'Unfriend Ana Lopez' }).click();
  await expect(list.getByText('Unfriend Ana Lopez?')).toBeVisible();
  expect((await list.boundingBox())!.width).toBeLessThan(600);
  await page.screenshot({ path: 'test-results/friends-confirm.png' });
  expect(sent()).toBe(0);
  await list.getByRole('button', { name: 'Unfriend', exact: true }).click();
  await expect(list.getByRole('alert')).toHaveText('Could not unfriend Ana Lopez. Try again.');
  down = false;
  await list.getByRole('button', { name: 'Unfriend', exact: true }).click();
  await expect(list.getByRole('alert')).toBeHidden();
  await expect.poll(sent).toBe(2);
});

test("someone else's friends list cannot remove people from yours", async ({ page }) => {
  await start(page, { user_relationships: [...both(ME, ANA), ...both(ANA, BEN)] });
  await open(page, ANA);
  await stat(page, 'Friends').click();
  await expect(page.getByRole('dialog').getByText('@ben_shows')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: /unfriend/i })).toHaveCount(0);
  await expect(page.getByRole('dialog').locator('button.text-red-600')).toHaveCount(0);
});

test('friends that fail to load are not shown as "no friends"', async ({ page }) => {
  let down = true;
  await start(page, { user_relationships: () => (down ? fail() : both(ME, ANA)) });
  await open(page, ME);
  await expect(stat(page, 'Friends')).toContainText('–');
  await stat(page, 'Friends').click();
  const list = page.getByRole('dialog');
  await expect(list.getByText('Could not load this list.')).toBeVisible();
  await expect(list.getByText('No friends yet')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/friends-failed.png' });
  down = false;
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByText('Ana Lopez')).toBeVisible();
});

test('a friend is not offered "Friend" again when the check fails, and actions report errors', async ({ page }) => {
  let down = true;
  await start(page, { user_relationships: () => (down ? fail() : both(ME, ANA)) }, { unfriend_user: () => fail() });
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, ANA);
  await expect(page.getByText('Ana Lopez').first()).toBeVisible();
  const again = page.getByRole('button', { name: /Could not load friend status/ });
  await expect(again).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send friend request' })).toHaveCount(0);
  down = false;
  await again.click();
  await page.getByRole('button', { name: 'Friends', exact: true }).last().click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Could not unfriend. Please try again.')).toBeVisible();
  await expect(stat(page, 'Friends')).toContainText('1');
  await page.screenshot({ path: 'test-results/unfriend-failed-phone.png' });
});

test('a request that was not sent says so', async ({ page }) => {
  await start(page, {}, { create_friend_request: () => fail() });
  await open(page, ANA);
  await page.getByRole('button', { name: 'Send friend request' }).click();
  await expect(page.getByText('Could not send your request.', { exact: false })).toBeVisible();
});

test('a slow answer about one person does not land on the next', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await start(page, {
    users: (async ({ url }: { url: URL }) => {
      if (decodeURIComponent(url.search).includes(`user_id=eq.${ANA}`)) await held;
      return people;
    }) as any,
  });
  await open(page, ANA);
  await page.waitForTimeout(800);
  await open(page, BEN);
  await expect(page.locator('.user-info__name')).toHaveText('Ben Okafor');
  release();
  await page.waitForTimeout(800);
  await expect(page.locator('.user-info__name')).toHaveText('Ben Okafor');
});

test('a profile that fails to load can be tried again', async ({ page }) => {
  let down = true;
  await start(page, {
    users: ({ url }) => (down && url.search.includes(ANA) ? fail() : people),
  });
  await open(page, ANA);
  await expect(page.getByText('Could not load this profile')).toBeVisible();
  await expect(page.getByText('Profile not found')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/profile-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.user-info__name')).toHaveText('Ana Lopez');
});

test("a private person's Interested tab is hidden until you are friends", async ({ page }) => {
  const priv = people.map((p) => (p.user_id === ANA ? { ...p, is_public_profile: false } : p));
  let rows: any[] = [];
  await start(page, { users: priv, user_relationships: () => rows }, {
    create_friend_request: () => { rows = both(ME, ANA); return [uuid(150)] as any; },
  });
  await open(page, ANA);
  await expect(page.locator('.user-info__name')).toHaveText('Ana Lopez');
  await expect(page.getByRole('tab', { name: /interested/i })).toHaveCount(0);
  // They had already asked, so this request makes you friends instead of "sent".
  await page.getByRole('button', { name: 'Send friend request' }).click();
  await expect(page.getByRole('tab', { name: /interested/i })).toBeVisible();
  await expect(page.getByText('Friend Request Sent')).toHaveCount(0);
});

test('a suggestion card does not say "sent" when the request failed', async ({ page }) => {
  let down = true;
  await start(page, {}, { create_friend_request: () => (down ? fail() : ([uuid(150)] as any)) });
  await open(page, ME);
  const card = page.getByRole('link', { name: "Open Ana Lopez's profile" });
  await card.getByRole('button', { name: 'Add Ana Lopez' }).click();
  await expect(card.getByRole('alert')).toHaveText('Not sent. Try again.');
  await card.screenshot({ path: 'test-results/suggestion-failed.png' });
  down = false;
  await card.getByRole('button', { name: 'Add Ana Lopez' }).click();
  await expect(card).toHaveCount(0);
});

// One review of Ana's, or of mine, as the profile reads it.
const review = (id: string, by: string, more = {}) => ({
  id, user_id: by, event_id: uuid(400), artist_id: null, venue_id: null, rating: 4, review_text: 'Loud and lovely',
  was_there: true, is_draft: false, is_public: true, photos: [], videos: [], created_at: '2026-01-02T00:00:00Z', ...more,
});
const show = { id: uuid(400), title: 'Phosphor Live', artist_id: null, venue_id: null, event_date: '2026-01-01T20:00:00Z', artists: { name: 'Phosphor' }, venues: { name: 'Black Cat' } };

test('reviews and saved shows that fail to load say so and can be tried again', async ({ page }) => {
  let down = true;
  await start(page, {
    reviews: () => (down ? fail() : [review(uuid(300), ANA)]),
    user_event_relationships: () => (down ? fail() : [{ id: uuid(500), user_id: ANA, event_id: uuid(401), relationship_type: 'interested', created_at: '2026-01-01T00:00:00Z' }]),
    events: [show, { ...show, id: uuid(401), event_date: '2099-01-01T20:00:00Z' }],
  });
  await open(page, ANA);
  await expect(page.getByText('Could not load these reviews.')).toBeVisible();
  await expect(page.getByText('No reviews yet')).toHaveCount(0);
  await expect(stat(page, 'Events')).toContainText('–');
  await page.screenshot({ path: 'test-results/profile-reviews-failed.png' });
  await page.getByRole('tab', { name: /interested/i }).click();
  await expect(page.getByText('Could not load these shows.')).toBeVisible();
  await expect(page.getByText('No Interested Events Yet')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/profile-shows-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  // Nothing under "Past" on someone else's profile talks about you.
  await page.getByRole('button', { name: 'Past', exact: true }).click();
  await expect(page.getByText(/Ana Lopez has no past saved shows/)).toBeVisible();
  await page.getByRole('tab', { name: /events/i }).first().click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(stat(page, 'Events')).toContainText('1');
});

test('deleting your review asks once and takes it off your profile', async ({ page }) => {
  let rows = [review(uuid(300), ME)];
  const calls = await start(page, {
    events: [show],
    reviews: ({ request }) => {
      if (request.method() !== 'DELETE') return rows;
      const gone = rows;
      rows = [];
      return gone;
    },
  });
  const asked: string[] = [];
  page.on('dialog', (d) => { asked.push(d.message()); void d.accept(); });
  await open(page, ME);
  await page.getByText('Black Cat').first().click();
  const detail = page.getByRole('dialog', { name: 'Review', exact: true });
  await detail.getByRole('button', { name: 'More options' }).click();
  await page.getByText('Delete', { exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByText('No reviews yet')).toBeVisible();
  await expect(stat(page, 'Events')).toContainText('0');
  expect(asked).toEqual([]);
  expect(calls.filter((c) => c.method === 'DELETE' && c.name === 'reviews' && c.search.includes(uuid(300)))).toHaveLength(1);
});

test('someone you blocked can be unblocked from their profile link', async ({ page }) => {
  let blocked = true;
  let down = true;
  const calls = await start(page, { users: () => (blocked ? people.filter((p) => p.user_id !== ANA) : people) }, {
    is_user_blocked: () => blocked as any,
    unblock_user: () => { if (down) return fail(); blocked = false; return null as any; },
  });
  await open(page, ANA);
  await expect(page.getByText('You blocked this person')).toBeVisible();
  await expect(page.getByText(/deleted their account/)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/profile-blocked.png' });
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not unblock' })).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'Unblock' }).click();
  await expect(page.locator('.user-info__name')).toHaveText('Ana Lopez');
  expect(calls.filter((c) => c.name === 'rpc/unblock_user').map((c) => c.body)).toEqual([
    { p_blocked_user_id: ANA }, { p_blocked_user_id: ANA },
  ]);
});

test('accepting a request shows their friends-only reviews, and unfriending takes them away', async ({ page }) => {
  const priv = people.map((p) => (p.user_id === ANA ? { ...p, is_public_profile: false } : p));
  let rows: any[] = pair(ANA, ME, 'pending');
  const friends = () => rows.some((r) => r.status === 'accepted');
  await start(page, {
    users: priv, events: [show],
    user_relationships: () => rows,
    // The database returns a friends-only review to friends alone.
    reviews: () => (friends() ? [review(uuid(300), ANA, { is_public: false })] : []),
  }, {
    accept_friend_request: () => { rows = both(ME, ANA); return null as any; },
    unfriend_user: () => { rows = []; return null as any; },
  });
  await open(page, ANA);
  await expect(page.getByText('No reviews yet')).toBeVisible();
  await page.getByRole('button', { name: 'Accept friend request' }).click();
  await expect(stat(page, 'Events')).toContainText('1');
  await expect(stat(page, 'Friends')).toContainText('1');
  await expect(page.getByText('No reviews yet')).toHaveCount(0);

  await page.getByRole('tab', { name: /interested/i }).click();
  await page.getByRole('button', { name: 'Friends', exact: true }).last().click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByRole('tab', { name: /interested/i })).toHaveCount(0);
  await expect(page.getByText('No reviews yet')).toBeVisible();
});

test('a list that could not refresh after unfriending says it may be out of date', async ({ page }) => {
  let rows: any[] = both(ME, ANA);
  let down = false;
  await start(page, { events: [show], user_relationships: () => rows, reviews: () => (down ? fail() : rows.length ? [review(uuid(300), ANA, { is_public: false })] : []) },
    { unfriend_user: () => { rows = []; down = true; return null as any; } });
  await open(page, ANA);
  await expect(stat(page, 'Events')).toContainText('1');
  await page.getByRole('button', { name: 'Friends', exact: true }).last().click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('Could not refresh. This list may be out of date.')).toBeVisible();
  await page.screenshot({ path: 'test-results/profile-stale.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No reviews yet')).toBeVisible();
});

test('a slow first load does not bring back reviews after unfriending', async ({ page }) => {
  let rows: any[] = both(ME, ANA);
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let first = true;
  await start(page, {
    events: [show], user_relationships: () => rows,
    reviews: (async ({ url }: { url: URL }) => {
      if (!decodeURIComponent(url.search).includes('"Event_date"')) return [];
      const seen = rows.length ? [review(uuid(300), ANA, { is_public: false })] : [];
      if (first) { first = false; await held; }
      return seen;
    }) as any,
  }, { unfriend_user: () => { rows = []; return null as any; } });
  await open(page, ANA);
  await expect(page.getByText('Loading reviews...')).toBeVisible();
  await page.getByRole('button', { name: 'Friends', exact: true }).last().click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('No reviews yet')).toBeVisible();
  release();
  await page.waitForTimeout(1000);
  await expect(page.getByText('No reviews yet')).toBeVisible();
  await expect(stat(page, 'Events')).toContainText('0');
});

test('opening a profile asks for each thing once', async ({ page }) => {
  const calls = await start(page, { user_relationships: both(ME, ANA), reviews: [review(uuid(300), ANA)], events: [show] });
  await page.waitForTimeout(3000);
  const from = calls.length;
  await open(page, ANA);
  await expect(stat(page, 'Events')).toContainText('1');
  await page.waitForTimeout(2000);
  const reads = calls.slice(from).filter((c) => ['GET', 'HEAD'].includes(c.method));
  expect(reads.filter((c) => c.name === 'artist_follows')).toHaveLength(1);
  expect(reads.filter((c) => c.name === 'reviews').length).toBeLessThanOrEqual(2);
  expect(reads.length, reads.map((c) => c.name).join(', ')).toBeLessThanOrEqual(12);
});
