import { test, expect } from '@playwright/test';
import { fakeBackend, ME, person, signInMobile } from '../e2e/helpers/fakeBackend';

// Finishing signup, against a pretend backend: needs no account and creates none.
const newcomer = { ...person(ME, 'New Person'), username: 'newperson', birthday: null, onboarding_completed: false, tour_completed: false };

test('a username typed with a period is saved in a form the database accepts', async ({ page }) => {
  const calls = await fakeBackend(page, {
    tables: { users: ({ url }) => (url.searchParams.get('user_id')?.startsWith('neq') ? [] : [newcomer]) },
    rpcs: { ensure_public_user: [{ user_id: ME, inserted: false, error: null }] },
  });
  await signInMobile(page);
  const username = page.getByPlaceholder('username');
  await expect(username).toHaveValue('newperson', { timeout: 40_000 });
  await username.fill('John.Smith');
  await expect(username).toHaveValue('john_smith');
  await expect(page.getByText('Username available')).toBeVisible();
  await page.getByLabel('Birthday month').fill('05');
  await page.getByLabel('Birthday day').fill('01');
  await page.getByLabel('Birthday year').fill('1995');
  await page.getByText('Instagram', { exact: true }).click();
  await page.screenshot({ path: 'test-results/signup-username-mobile.png' });
  await page.getByText('Continue', { exact: true }).click();
  await expect.poll(() => calls.find((c) => c.name === 'users' && c.method === 'PATCH' && c.body?.username)?.body.username).toBe('john_smith');
});
