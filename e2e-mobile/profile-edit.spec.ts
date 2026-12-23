import { test, expect } from '@playwright/test';

// A reserved or too-short username is refused before anything is written (same rules as web).

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
test.skip(!email || !password, 'needs E2E_EMAIL and E2E_PASSWORD in .env.local');

test('profile edit refuses a reserved username without saving', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(email!);
  await page.getByPlaceholder('Password').fill(password!);
  await submit.click();
  await expect(page.getByPlaceholder('Email')).toBeHidden({ timeout: 40_000 });
  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState('networkidle').catch(() => {});

  // Block the write anyway: a regression must not rename the shared test account.
  const writes: string[] = [];
  await page.route('**/rest/v1/users*', (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    writes.push(route.request().postData() ?? '');
    return route.abort();
  });

  await page.goto('/profile-edit');
  const username = page.getByPlaceholder('username');
  await expect(username).not.toHaveValue('', { timeout: 90_000 });
  await username.fill('admin');
  await page.getByText(/^Save/).last().click();
  await expect(page.getByText('This username is reserved and cannot be used')).toBeVisible();
  expect(writes).toEqual([]);
});
