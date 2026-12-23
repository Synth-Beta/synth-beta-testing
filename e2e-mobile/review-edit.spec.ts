import { test, expect } from '@playwright/test';
import { seedPrivateReview, seedEnv, seedEnvMissing } from '../e2e/helpers/privateReviewSeed';

// Expo mirror of e2e/review-edit.spec.ts.

test.skip(seedEnvMissing(), 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

let seed: Awaited<ReturnType<typeof seedPrivateReview>> | undefined;
test.beforeAll(async () => {
  seed = await seedPrivateReview();
});
test.afterAll(async () => {
  await seed?.cleanup();
});

test('editing without touching a star keeps every rating', async ({ page }) => {
  const s = seed!;
  const before = await s.read();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(seedEnv.email!);
  await page.getByPlaceholder('Password').fill(seedEnv.password!);
  await submit.click();
  await expect(page.getByPlaceholder('Email')).toBeHidden({ timeout: 40_000 });
  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState('networkidle').catch(() => {});

  await page.goto(`/review-compose?reviewId=${s.reviewId}`);
  await expect(page.getByText(`How did ${s.artistName} deliver live?`)).toBeVisible({ timeout: 90_000 });
  // Walk to Save without touching a star.
  const save = page.getByText('Save changes', { exact: true });
  for (let i = 0; i < 6 && !(await save.isVisible()); i++) {
    await page.getByText('Continue', { exact: true }).click();
  }
  await save.click();

  await expect.poll(async () => (await s.read()).updated_at, { timeout: 30_000 }).not.toBe(before.updated_at);
  const after = await s.read();
  expect({ ...after, updated_at: null }).toEqual({ ...before, updated_at: null });

  // The artist page shows it to people who may read it, labelled, and leaves it out of the average.
  await page.goto(`/artist/${s.artistId}`);
  await expect(page.getByText(/Friends only/).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(/avg rating/)).toHaveCount(0);
});
