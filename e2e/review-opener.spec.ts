import { test, expect } from '@playwright/test';
import {
  seedOpenerReview,
  readOpener,
  cleanupOpenerReview,
  openerEnv,
  openerEnvMissing,
  type OpenerSeed,
} from './helpers/reviewOpenerSeed';

// Web side of the review opener (mirror: e2e-mobile/review-opener.spec.ts). Uses the dedicated
// test account and deletes its review afterward.

test.skip(openerEnvMissing(), 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

let seed: OpenerSeed | undefined;
test.beforeAll(async () => {
  seed = await seedOpenerReview();
});
test.afterAll(async () => {
  await cleanupOpenerReview(seed);
});

test('opener shows on the artist page and review, and editing its score saves', async ({ page }, info) => {
  test.setTimeout(180_000);
  const s = seed!;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name: string) =>
    info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });

  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill(openerEnv.email!);
  await page.getByPlaceholder('Password').fill(openerEnv.password!);
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(email).toBeHidden({ timeout: 30_000 });

  // Opener's artist page: the review is listed as an opening set with the opener score.
  // Open the artist card the way in-app taps do (the /artist/:id deep link redirects home first).
  await expect(page.getByText('Your scene')).toBeVisible({ timeout: 40_000 });
  await page.evaluate(
    ({ artistId, artistName }) => window.dispatchEvent(new CustomEvent('open-artist-card', { detail: { artistId, artistName } })),
    { artistId: s.opener.id, artistName: s.opener.name },
  );
  const card = page.getByText(`${s.opener.name} · opened for ${s.headliner.name}`);
  await expect(card).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText('"E2E opener note"')).toBeVisible();
  await shot('artist-page');

  // Review detail: "Opener · Name" row under Artist performance.
  await card.click();
  await expect(page.getByText(`Opener · ${s.opener.name}`)).toBeVisible({ timeout: 20_000 });
  await shot('review-detail');

  // Edit: the Opener page follows Artist performance; change its score and save.
  await page.getByRole('dialog', { name: 'Review' }).getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).or(page.getByRole('button', { name: 'Edit', exact: true })).first().click();
  await expect(page.getByText('Artist Performance').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Next: Opener/ }).click();
  await expect(page.getByText(`How was ${s.opener.name}?`)).toBeVisible();
  await page.getByRole('button', { name: 'Set Opener rating to 3.0 stars' }).click();
  await shot('opener-step');
  for (let i = 0; i < 8; i++) {
    const save = page.getByRole('button', { name: 'Save changes' });
    if (await save.isVisible().catch(() => false)) break;
    await page.getByRole('button', { name: /^Next/ }).click();
  }
  await expect(page.getByText('Opener', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();

  await expect.poll(async () => (await readOpener(s)).opener_rating, { timeout: 20_000 }).toBe(3);
  const saved = await readOpener(s);
  expect(saved.opener_artist_id).toBe(s.opener.id);
  expect(saved.opener_feedback).toBe('E2E opener note');
  expect(Number(saved.rating)).toBe(4); // the opener never moves the review's own score
  expect(errors, errors.join(' | ')).toEqual([]);
});
