import { test, expect } from '@playwright/test';
import { seedPrivateReview, seedEnv, seedEnvMissing } from './helpers/privateReviewSeed';

// Saving an edit without touching a star must not change any rating.
// Mirror: e2e-mobile/review-edit.spec.ts.

test.skip(seedEnvMissing(), 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

let seed: Awaited<ReturnType<typeof seedPrivateReview>> | undefined;
test.beforeAll(async () => {
  seed = await seedPrivateReview();
});
test.afterAll(async () => {
  await seed?.cleanup();
});

test('editing without touching a star keeps every rating', async ({ page }) => {
  test.setTimeout(180_000);
  const s = seed!;
  const before = await s.read();

  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill(seedEnv.email!);
  await page.getByPlaceholder('Password').fill(seedEnv.password!);
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(email).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Your scene')).toBeVisible({ timeout: 40_000 });

  await page.evaluate(
    (reviewId) => window.dispatchEvent(new CustomEvent('synth-open-review-edit', { detail: { reviewId } })),
    s.reviewId,
  );
  await expect(page.getByText('Artist Performance').first()).toBeVisible({ timeout: 30_000 });
  // Walk to Save without touching a star.
  const save = page.getByRole('button', { name: 'Save changes' });
  for (let i = 0; i < 6 && !(await save.isVisible()); i++) {
    await page.getByRole('button', { name: /^Next/ }).click();
  }
  await save.click();

  await expect.poll(async () => (await s.read()).updated_at, { timeout: 20_000 }).not.toBe(before.updated_at);
  const after = await s.read();
  expect({ ...after, updated_at: null }).toEqual({ ...before, updated_at: null });

  // The artist page shows it to people who may read it, labelled, and leaves it out of the average.
  await page.goto(`/artist/${s.artistId}`);
  await expect(page.getByText(/Friends only/).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/^· \d+ reviews?$/)).toHaveCount(0);

  // Same for a venue link.
  await page.goto(`/venue/${s.venueId}`);
  await expect(page.getByText(/Friends only/).first()).toBeVisible({ timeout: 40_000 });
});
