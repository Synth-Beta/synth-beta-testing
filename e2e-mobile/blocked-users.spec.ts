import { test, expect } from '@playwright/test';

// Settings → Blocked users. Both RPCs are faked: nobody is blocked or unblocked.
// Needs the test account to be onboarded already.
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

test.skip(!EMAIL || !PASSWORD, 'set E2E_EMAIL and E2E_PASSWORD to run signed-in tests');

test('blocked user can be unblocked', async ({ page }) => {
  const sent: unknown[] = [];
  await page.route('**/rest/v1/rpc/get_blocked_users', (route) =>
    route.fulfill({ json: [{ block_id: 'b1', blocked_user_id: 'u1', blocked_user_name: 'E2E Blocked' }] }),
  );
  await page.route('**/rest/v1/rpc/unblock_user', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(EMAIL!);
  await page.getByPlaceholder('Password').fill(PASSWORD!);
  await submit.click();
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 60_000 });

  await page.goto('/settings/blocked');
  await page.getByRole('button', { name: 'Unblock E2E Blocked' }).click();
  await expect(page.getByText('You have not blocked anyone.')).toBeVisible();
  expect(sent).toEqual([{ p_blocked_user_id: 'u1' }]);
});
