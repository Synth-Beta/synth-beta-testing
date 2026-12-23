import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Signs in to the Expo app with the dedicated test account (never a real user) and opens every tab.

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

test('sign-in screen renders and opens the email sheet', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByPlaceholder('Email')).toBeVisible();
  await expect(page.getByPlaceholder('Password')).toBeVisible();
  expect(errors).toEqual([]);
});

async function signIn(page: Page) {
  test.skip(!EMAIL || !PASSWORD || !URL || !ANON || !SERVICE, 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');

  // The web onboarding spec resets these flags on the same account; start from a finished account.
  const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.signInWithPassword({ email: EMAIL!, password: PASSWORD! });
  if (error || !data.user) throw new Error(`test account sign-in failed: ${error?.message}`);
  const admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
  const { error: flagErr } = await admin
    .from('users')
    .update({ onboarding_completed: true, tour_completed: true })
    .eq('user_id', data.user.id);
  if (flagErr) throw new Error(`flag update failed: ${flagErr.message}`);

  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(EMAIL!);
  await page.getByPlaceholder('Password').fill(PASSWORD!);
  await submit.click();
}

test('test account signs in and every tab opens without crashing', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page);

  const shot = async (name: string) =>
    info.attach(name, { body: await page.screenshot({ path: info.outputPath(`${name}.png`) }), contentType: 'image/png' });
  const open = (tab: string) => page.getByRole('button', { name: tab, exact: true }).last().click();

  // Loaded content, not skeletons: a screen that never finishes loading must fail.
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 40_000 });
  await shot('Home');
  // The push primer slides over the tab bar a few seconds after landing; close it whenever it shows.
  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());

  await open('Community');
  await expect(page.getByText('The community', { exact: true })).toBeVisible();
  await expect(page.getByText('Loading reviews…')).toHaveCount(0, { timeout: 20_000 });
  await shot('Community');

  await open('Post');
  await expect(page.getByText('How much time do you have?')).toBeVisible();
  await shot('Post');

  await open('Messages');
  await expect(page.getByText('New Chat +')).toBeVisible();
  await shot('Messages');

  await open('Profile');
  await expect(page.getByText('Edit profile', { exact: true })).toBeVisible({ timeout: 20_000 });
  await shot('Profile');

  expect(errors, errors.join(' | ')).toEqual([]);
});

const feedLocations = (page: Page) => {
  const lats: unknown[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /rpc\/get_\w*feed_v5/.test(r.url())) lats.push(r.postDataJSON().p_city_lat);
  });
  return lats;
};

test('Home with location on only asks for local events', async ({ page }) => {
  const lats = feedLocations(page);
  await signIn(page);
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 40_000 });
  expect(lats.length).toBeGreaterThan(0);
  expect(lats).not.toContain(null);
});

test('Home shows nearby shows when the personalized feed is down', async ({ page }) => {
  await page.route(/rpc\/get_\w*feed_v5/, (route) => route.fulfill({ status: 500, json: { code: 'XX000', message: 'down' } }));
  const backups: string[] = [];
  page.on('request', (r) => {
    if (/\/rest\/v1\/events\?.*event_date=gte/.test(r.url())) backups.push(r.url());
  });
  await signIn(page);
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
  expect(backups[0]).toContain('latitude=gte');
});

test.describe('location denied', () => {
  test.use({ permissions: [], geolocation: undefined });

  test('Home still loads the nationwide feed without a server error', async ({ page }) => {
    const lats = feedLocations(page);
    const failures: string[] = [];
    page.on('response', async (r) => {
      if (/rpc\/get_\w*feed_v5/.test(r.url()) && r.status() >= 400) failures.push(`${r.status()} ${await r.text()}`);
    });
    await signIn(page);
    await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
    expect(lats).toContain(null);
    expect(failures).toEqual([]);
  });
});
