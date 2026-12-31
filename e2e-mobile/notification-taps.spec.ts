import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// Notifications on mobile. Sign-in and database are faked: no account, no live data.

const SAM = uuid(1);
const liked = {
  id: uuid(101), user_id: ME, type: 'review_liked', title: 'Your Review Got a Like!', message: 'Sam liked your review',
  data: { review_id: uuid(20) }, is_read: false, created_at: new Date().toISOString(), actor_user_id: SAM,
};

async function open(page: Page, path: string, tables: Record<string, Source>) {
  const calls = await fakeBackend(page, { tables: { users: [person(ME, 'Me Tester'), person(SAM, 'Sam Friend')], ...tables } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto(path);
  return calls;
}

for (const [path, message, empty] of [
  ['/notifications', "Couldn't load your notifications", 'No notifications yet.'],
  ['/friend-requests', "Couldn't load your friend requests", 'No friend activity'],
]) {
  test(`${path}: a list that cannot load says so and can be retried`, async ({ page }) => {
    let down = true;
    await open(page, path, { notifications: ({ request }) => (request.method() === 'DELETE' ? [] : down ? fail() : [liked]) });
    await expect(page.getByText(message)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(empty)).toBeHidden();
    await page.screenshot({ path: `test-results/m${path.replace('/', '-')}-failed.png` });
    down = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText(path === '/notifications' ? liked.title : empty)).toBeVisible();
  });
}

test('tapping a notification opens it without waiting for "read" to save', async ({ page }) => {
  let finishSave = () => {};
  const save = new Promise<void>((resolve) => { finishSave = resolve; });
  const calls = await open(page, '/notifications', {
    notifications: async ({ request }) => {
      if (request.method() === 'PATCH') await save;
      return request.method() === 'DELETE' ? [] : [liked];
    },
  });
  await page.getByText(liked.title).click();
  await expect(page).toHaveURL(new RegExp(`/review/${uuid(20)}`), { timeout: 5_000 });
  await expect.poll(() => calls.filter((c) => c.method === 'PATCH' && c.name === 'notifications').length).toBe(1);
  finishSave();
});

const REVIEW = uuid(20);
const note = (n: number, type: string, title: string, data: Record<string, unknown>) => ({
  ...liked, id: uuid(200 + n), type, title, message: `About ${title}`, data, created_at: new Date(Date.now() - n * 60_000).toISOString(),
});

for (const [name, type, data, url] of [
  // Same data api/_lib/rewindSession.ts writes.
  ['the Rewind announcement opens Rewind', 'reengagement', { synth_rewind: true, year: 2026, path: '/rewind/2026' }, /\/rewind\?year=2026/],
  ['a tag with no listed artist or venue opens that review', 'friend_tagged_in_review', { review_id: REVIEW }, new RegExp(`/review/${REVIEW}`)],
] as const) {
  test(name, async ({ page }) => {
    await page.context().route(/getsynth\.app/, (route) => route.abort());
    const visited: string[] = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) visited.push(f.url()); });
    await open(page, '/notifications', { notifications: ({ request }) => (request.method() === 'DELETE' ? [] : [note(1, type, 'Tap me', data)]) });
    await page.getByText('Tap me', { exact: true }).click();
    // Rewind hands over to the browser and steps back, so check that it was visited.
    await expect.poll(() => visited.some((u) => url.test(u)), { timeout: 15_000 }).toBe(true);
  });
}

test('older notifications can be reached, and a failed load keeps the ones on screen', async ({ page }) => {
  let down = false;
  const rows = Array.from({ length: 90 }, (_, i) => note(i, 'stamp_unlocked', `Stamp number ${i}`, {}));
  await open(page, '/notifications', { notifications: ({ request }) => (request.method() === 'DELETE' ? [] : down ? fail() : rows) });
  await expect(page.getByText('Stamp number 0', { exact: true })).toBeVisible();
  // The list draws rows as they scroll into view.
  const older = page.getByRole('button', { name: 'Show older' });
  const toEnd = async (target: typeof older) => {
    await expect(async () => {
      await page.getByText(/^Stamp number/).last().scrollIntoViewIfNeeded();
      await expect(target).toBeVisible({ timeout: 300 });
    }).toPass({ timeout: 30_000 });
  };
  await toEnd(older);
  down = true;
  await older.click();
  await expect(page.getByText("Couldn't load older notifications. Please try again.")).toBeVisible();
  await expect(page.getByText('Stamp number 49', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/m-notifications-older-failed.png' });
  down = false;
  await older.click();
  await toEnd(page.getByText('Stamp number 89', { exact: true }));
});
