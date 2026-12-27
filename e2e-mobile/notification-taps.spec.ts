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
