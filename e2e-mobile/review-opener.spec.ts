import { test, expect } from '@playwright/test';
import {
  seedOpenerReview,
  readOpener,
  cleanupOpenerReview,
  openerEnv,
  openerEnvMissing,
  type OpenerSeed,
} from '../e2e/helpers/reviewOpenerSeed';

// Expo side of the review opener (mirror: e2e/review-opener.spec.ts). Uses the dedicated test
// account and deletes its review afterward.

test.skip(openerEnvMissing(), 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

let seed: OpenerSeed | undefined;
test.beforeAll(async () => {
  seed = await seedOpenerReview();
});
test.afterAll(async () => {
  await cleanupOpenerReview(seed);
});

test('opener shows on the artist page and review, and editing its score saves', async ({ page }, info) => {
  const s = seed!;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name: string) =>
    info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });

  // Native has no navigator.locks, so supabase-js takes no auth lock there; match that here, or reloads
  // in this browser run hit "Lock broken by another request with the steal option".
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(openerEnv.email!);
  await page.getByPlaceholder('Password').fill(openerEnv.password!);
  await submit.click();
  await expect(page.getByPlaceholder('Email')).toBeHidden({ timeout: 40_000 });
  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
  // Reload only once requests settle: reloading mid-request trips supabase-js's browser auth lock ("Lock broken ... steal").
  const go = async (path: string) => {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.goto(path);
  };

  // Opener's artist page: the review is listed as an opening set.
  await go(`/artist/${s.opener.id}`);
  const card = page.getByText(`${s.opener.name} · opened for ${s.headliner.name}`).first();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await shot('artist-page');

  // Review detail: "Opener · Name" row.
  // Tap through like a user from here: reloading straight into a review route leaves react-native-web blank.
  await card.click();
  await expect(page.getByText(`Opener · ${s.opener.name}`)).toBeVisible({ timeout: 60_000 });
  await shot('review-detail');

  // Edit: the Opener page follows Artist performance; change its score and save.
  await page.getByRole('button', { name: 'Edit review' }).click();
  await expect(page.getByText(`How did ${s.headliner.name} deliver live?`)).toBeVisible({ timeout: 60_000 });
  await page.getByText('Continue', { exact: true }).click();
  await expect(page.getByText(`How was ${s.opener.name}?`)).toBeVisible();
  await page.getByRole('button', { name: '3 stars', exact: true }).click();
  await shot('opener-step');
  for (let i = 0; i < 8; i++) {
    if (await page.getByText('Save changes', { exact: true }).isVisible().catch(() => false)) break;
    await page.getByText('Continue', { exact: true }).click();
  }
  await page.getByText('Save changes', { exact: true }).click();

  await expect.poll(async () => (await readOpener(s)).opener_rating, { timeout: 30_000 }).toBe(3);
  const saved = await readOpener(s);
  expect(saved.opener_artist_id).toBe(s.opener.id);
  expect(saved.opener_feedback).toBe('E2E opener note');
  expect(Number(saved.rating)).toBe(4); // the opener never moves the review's own score
  expect(errors, errors.join(' | ')).toEqual([]);
});
