import { test, expect, type Page } from '@playwright/test';
import { seedEnv, seedEnvMissing } from './helpers/privateReviewSeed';

// Backing out of a new review and reopening it brings the artist and venue back.
// Local storage only: nothing is written to the database.

test.skip(seedEnvMissing(), 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

async function openNewReview(page: Page) {
  // Same prefill GlobalModals gives the nav "review" button.
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent('open-review-modal', { detail: { event: { id: 'new-review' } } })),
  );
  await page.getByRole('dialog').getByRole('button', { name: /A star rating and a few words/ }).click();
}

test('a new review draft survives closing the form', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill(seedEnv.email!);
  await page.getByPlaceholder('Password').fill(seedEnv.password!);
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(email).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Your scene')).toBeVisible({ timeout: 40_000 });

  await openNewReview(page);
  const artist = page.getByPlaceholder('Search for an artist or band...');
  const venue = page.getByPlaceholder('Search for a venue...');
  await artist.fill('Phish');
  await page.getByRole('dialog').getByText('Phish', { exact: true }).first().click();
  await venue.fill('Madison Square Garden');
  await page.getByRole('dialog').getByText('Madison Square Garden', { exact: true }).first().click();
  await page.waitForTimeout(3_000); // autosave debounce is 2 s

  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await openNewReview(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Phish', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByText('Madison Square Garden', { exact: true })).toBeVisible();
});
