import { test, expect } from '@playwright/test';
import { fakeBackend, ME, person, signInWeb, uuid } from './helpers/fakeBackend';

// Finishing signup, against a pretend backend: needs no account and creates none.
const newcomer = { ...person(ME, 'New Person'), username: 'newperson', birthday: null, onboarding_completed: false, tour_completed: false };
const ensure_public_user = [{ user_id: ME, inserted: false, error: null }];

test('a username typed with a period is saved in a form the database accepts', async ({ page }) => {
  const calls = await fakeBackend(page, {
    // The username lookup asks for everyone else; nobody else exists here.
    tables: { users: ({ url }) => (url.searchParams.get('user_id')?.startsWith('neq') ? [] : [newcomer]) },
    rpcs: { ensure_public_user, onboarding_suggested_artists: [{ id: uuid(5), name: 'Test Band', image_url: null }] },
  });
  await signInWeb(page);
  const username = page.getByPlaceholder('username', { exact: true });
  await expect(username).toBeVisible();
  await username.fill('John.Smith');
  await expect(username).toHaveValue('john_smith');
  await page.getByLabel('Birthday month').fill('05');
  await page.getByLabel('Birthday day').fill('01');
  await page.getByLabel('Birthday year').fill('1995');
  await page.getByRole('button', { name: 'Instagram', exact: true }).click();
  await page.screenshot({ path: 'test-results/signup-username-web.png' });
  await page.getByRole('button', { name: 'Complete setup' }).click();
  await expect(page.getByText('Follow your Favorite Artists')).toBeVisible();
  const saves = calls.filter((c) => c.name === 'users' && c.method === 'PATCH' && c.body?.username);
  expect(saves.length).toBeGreaterThan(0);
  for (const save of saves) expect(save.body.username).toBe('john_smith');
});

test('the artist step never traps someone when there is nothing to pick', async ({ page }) => {
  await fakeBackend(page, {
    tables: { users: ({ url }) => (url.searchParams.get('user_id')?.startsWith('neq') ? [] : [{ ...newcomer, birthday: '1995-05-01', acquisition_source: 'Instagram' }]) },
    rpcs: { ensure_public_user },
  });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Complete setup' }).click();
  await expect(page.getByText(/couldn't load artists right now/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Done' })).toBeEnabled();
});

test('someone who chose a username like 2pacfan is not told to pick another', async ({ page }) => {
  await fakeBackend(page, { tables: { users: [{ ...person(ME, 'Pac Fan'), username: '2pacfan' }] } });
  await signInWeb(page);
  await expect(page.getByRole('button', { name: 'Messages', exact: true }).first()).toBeVisible();
  await page.waitForTimeout(1500); // the wall used to appear just after Home did
  await expect(page.getByText('Choose your username')).toBeHidden();
});
