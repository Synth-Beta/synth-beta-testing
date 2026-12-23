import { test, expect } from '@playwright/test';

// Settings → Blocked users. Both RPCs are faked: nobody is blocked or unblocked.
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

test.skip(!EMAIL || !PASSWORD, 'set E2E_EMAIL and E2E_PASSWORD to run signed-in tests');

test('blocked user can be unblocked; a failed unblock keeps the row', async ({ page }) => {
  let attempts = 0;
  const sent: unknown[] = [];
  await page.route('**/rest/v1/rpc/get_blocked_users', (route) =>
    route.fulfill({ json: [{ block_id: 'b1', blocked_user_id: 'u1', blocked_user_name: 'E2E Blocked' }] }),
  );
  await page.route('**/rest/v1/rpc/unblock_user', (route) => {
    sent.push(route.request().postDataJSON());
    return attempts++ ? route.fulfill({ status: 204 }) : route.fulfill({ status: 500, json: { message: 'nope' } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill(EMAIL!);
  await page.getByPlaceholder('Password').fill(PASSWORD!);
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(email).toBeHidden({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Settings', { exact: true }).click();
  await page.getByRole('button', { name: /blocked users/i }).click();

  const unblock = page.getByRole('button', { name: 'Unblock' });
  await unblock.click();
  await expect(page.getByText('Could not unblock user').first()).toBeVisible();
  await expect(page.getByText('E2E Blocked')).toBeVisible();
  await unblock.click();
  await expect(page.getByText('You have not blocked anyone.')).toBeVisible();
  expect(sent).toEqual([{ p_blocked_user_id: 'u1' }, { p_blocked_user_id: 'u1' }]);
});
