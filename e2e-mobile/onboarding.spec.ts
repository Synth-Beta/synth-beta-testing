import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// The path a new person takes in the Expo app: create account, onboarding, first feed.

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

// Supabase Auth is intercepted: no account is created and no email is sent.
test('email signup asks for a link back into the app and shows the check-email screen', async ({ page }) => {
  let redirectTo: string | null = null;
  await page.route('**/auth/v1/signup*', (route) => {
    redirectTo = new globalThis.URL(route.request().url()).searchParams.get('redirect_to');
    const id = '11111111-1111-4111-8111-111111111111';
    const now = new Date().toISOString();
    return route.fulfill({
      json: {
        id, aud: 'authenticated', role: 'authenticated', email: 'new-fan@gmail.com', confirmation_sent_at: now,
        app_metadata: { provider: 'email' }, user_metadata: {}, created_at: now, updated_at: now,
        identities: [{ id, user_id: id, identity_id: id, provider: 'email', identity_data: { sub: id } }],
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  // A first-time device opens in sign-up mode.
  await page.getByPlaceholder('Your name').fill('New Fan');
  await page.getByPlaceholder('Email').fill('new-fan@gmail.com');
  await page.getByPlaceholder('Password').fill('a-Good-passw0rd');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('new-fan@gmail.com')).toBeVisible();
  await expect(page.getByText(/resend/i).first()).toBeVisible();
  // In a browser createURL gives the page's own origin; on iPhone the same call gives synth:///.
  expect(redirectTo).toBe(new globalThis.URL(page.url()).origin);
});

test('new account finishes onboarding and lands on a loaded feed', async ({ page }) => {
  test.skip(!EMAIL || !PASSWORD || !URL || !ANON || !SERVICE, 'needs E2E_EMAIL, E2E_PASSWORD and Supabase keys in .env.local');
  const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
  const { data, error } = await anon.auth.signInWithPassword({ email: EMAIL!, password: PASSWORD! });
  if (error || !data.user) throw new Error(`test account sign-in failed: ${error?.message}`);
  const admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
  const me = () => admin.from('users').select('birthday, acquisition_source, onboarding_completed').eq('user_id', data.user!.id).single();
  // Make the test account look brand new.
  const { error: resetErr } = await admin
    .from('users')
    .update({ onboarding_completed: false, onboarding_skipped: false, birthday: null, acquisition_source: null })
    .eq('user_id', data.user.id);
  if (resetErr) throw new Error(`reset failed: ${resetErr.message}`);

  // Slow suggestions, as on a cold database: they must not replace search results.
  await page.route('**/rpc/onboarding_suggested_artists', async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill(EMAIL!);
  await page.getByPlaceholder('Password').fill(PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(page.getByText('Tell us about yourself')).toBeVisible({ timeout: 40_000 });
  await page.getByPlaceholder('Your name').fill('E2E Tester');
  await page.getByPlaceholder('username').fill(`e2e_${Date.now().toString(36)}`);
  await page.getByLabel('Birthday month').fill('01');
  await page.getByLabel('Birthday day').fill('01');
  await page.getByLabel('Birthday year').fill('2000');
  await page.getByText('Friends or Family', { exact: true }).click();
  await page.getByText('Continue', { exact: true }).last().click();

  await expect(page.getByText('Connect your music')).toBeVisible({ timeout: 20_000 });
  await page.getByText('Skip for now').click();

  await expect(page.getByText('Follow your favorites')).toBeVisible();
  const suggested = page.waitForResponse('**/rpc/onboarding_suggested_artists');
  const search = page.getByPlaceholder('Search artists...');
  const cards = page.getByText('Artist', { exact: true });
  const phoebe = page.getByText('Phoebe Bridgers', { exact: true }).first();
  await search.fill('Phoebe Bridgers');
  await expect(phoebe).toBeVisible({ timeout: 20_000 });
  await suggested;
  await page.waitForTimeout(500);
  await expect(phoebe).toBeVisible();
  // Clearing the search shows the suggestions, so they did load.
  await search.fill('');
  await expect(phoebe).toBeHidden();
  await expect(cards.nth(3)).toBeVisible({ timeout: 20_000 });
  await search.fill('Phoebe Bridgers');
  await phoebe.click();
  await page.getByText('Follow 1 Artist', { exact: true }).click();

  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());
  await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 60_000 });
  const { data: saved } = await me();
  expect(saved).toEqual({ birthday: '2000-01-01', acquisition_source: 'Friends or Family', onboarding_completed: true });
  expect(errors, errors.join(' | ')).toEqual([]);
});
