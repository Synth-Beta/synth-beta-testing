import { test, expect } from '@playwright/test';

test('signed-out /rewind/2026 prompts sign-in', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto('/rewind/2026');
  await expect(page.getByRole('heading', { name: /Synth Rewind 2026/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('signed-out /rewind also prompts sign-in', async ({ page }) => {
  await page.goto('/rewind');
  await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible();
});
