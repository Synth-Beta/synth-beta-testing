import { test, expect, type Page, type Route } from '@playwright/test';

// Email signup and confirmation states. Supabase Auth is intercepted, so no account is
// created and no email is sent; needs no credentials.

const NEW_EMAIL = 'new-fan@gmail.com';
const USER_ID = '11111111-1111-4111-8111-111111111111';

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const authError = (route: Route, status: number, code: string, msg: string) =>
  json(route, status, { code: status, error_code: code, msg });

const fakeUser = (email: string, identities: unknown[]) => ({
  id: USER_ID,
  aud: 'authenticated',
  role: 'authenticated',
  email,
  email_confirmed_at: null,
  confirmation_sent_at: new Date().toISOString(),
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

const emailIdentity = (email: string) => ({
  identity_id: '22222222-2222-4222-8222-222222222222',
  id: USER_ID,
  user_id: USER_ID,
  identity_data: { email, email_verified: false, sub: USER_ID },
  provider: 'email',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

async function openSignUp(page: Page) {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Sign up' }).click();
  await page.getByPlaceholder('Your name').fill('New Fan');
  await page.locator('#signup-email').fill(NEW_EMAIL);
  await page.locator('#signup-password').fill('a-good-password');
}

async function submitSignUp(page: Page) {
  await page.getByRole('button', { name: 'Create account' }).click();
}

async function expectVerifyState(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: "You're almost in!" })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByText(/verify your email to continue/i)).toBeVisible();
  // Success must never look like an error.
  await expect(page.getByText(/account created/i)).toHaveCount(0);
  await expect(page.locator('.text-red-600')).toHaveCount(0);
}

test('new email shows the branded verification state, not an error', async ({ page }) => {
  let redirectTo = '';
  await page.route('**/auth/v1/signup*', (route) => {
    redirectTo = new URL(route.request().url()).searchParams.get('redirect_to') ?? '';
    return json(route, 200, fakeUser(NEW_EMAIL, [emailIdentity(NEW_EMAIL)]));
  });
  await openSignUp(page);
  await submitSignUp(page);

  await expectVerifyState(page, NEW_EMAIL);
  await expect(page.getByRole('link', { name: 'Open Gmail' })).toHaveAttribute('href', /mail\.google\.com/);
  await expect(page.getByRole('button', { name: /Resend confirmation email in \d:\d\d/ })).toBeDisabled();
  // No fragment: Supabase appends #access_token=… and a second fragment broke the session.
  expect(redirectTo).not.toContain('#');
});

test('already-confirmed email gets the same state (no enumeration)', async ({ page }) => {
  await page.route('**/auth/v1/signup*', (route) => json(route, 200, fakeUser(NEW_EMAIL, [])));
  await openSignUp(page);
  await submitSignUp(page);

  await expectVerifyState(page, NEW_EMAIL);
  await expect(page.getByText(/already exists/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('data-state', 'active');
  await expect(page.locator('#signin-email')).toHaveValue(NEW_EMAIL);
});

test('explicit duplicate error is shown with a sign-in action', async ({ page }) => {
  await page.route('**/auth/v1/signup*', (route) => authError(route, 422, 'user_already_exists', 'User already registered'));
  await openSignUp(page);
  await submitSignUp(page);

  await expect(page.getByText('An account with this email already exists.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in instead' }).click();
  await expect(page.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('data-state', 'active');
});

test('a just-sent rate limit shows the verification state with its cooldown', async ({ page }) => {
  await page.route('**/auth/v1/signup*', (route) =>
    authError(route, 429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 37 seconds.'),
  );
  await openSignUp(page);
  await submitSignUp(page);

  await expectVerifyState(page, NEW_EMAIL);
  await expect(page.getByRole('button', { name: /Resend confirmation email in 0:3\d/ })).toBeDisabled();
});

test('email delivery failure is an error and stays on the form', async ({ page }) => {
  await page.route('**/auth/v1/signup*', (route) => authError(route, 500, 'unexpected_failure', 'Error sending confirmation email'));
  await openSignUp(page);
  await submitSignUp(page);

  await expect(page.getByText(/couldn't send your confirmation email/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: "You're almost in!" })).toHaveCount(0);
});

test('password rules are shown up front', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Sign up' }).click();
  await expect(page.getByText("At least 6 characters. Common or leaked passwords aren't allowed.")).toBeVisible();
});

test('email without a TLD is caught before Supabase sends to it', async ({ page }) => {
  let calls = 0;
  await page.route('**/auth/v1/signup*', (route) => {
    calls += 1;
    return json(route, 200, fakeUser(NEW_EMAIL, [emailIdentity(NEW_EMAIL)]));
  });
  await openSignUp(page);
  await page.locator('#signup-email').fill('new-fan@gmail');
  await submitSignUp(page);

  await expect(page.getByRole('alert')).toHaveText("That email address doesn't look right. Check it and try again.");
  expect(calls).toBe(0);
});

test('leaked password is rejected with a clear reason', async ({ page }) => {
  await page.route('**/auth/v1/signup*', (route) =>
    json(route, 422, {
      code: 422,
      error_code: 'weak_password',
      msg: 'Password is known to be weak and easy to guess, please choose a different one.',
      weak_password: { reasons: ['pwned'] },
    }),
  );
  await openSignUp(page);
  await submitSignUp(page);

  await expect(page.getByText(/too common and shows up in known data leaks/)).toBeVisible();
  await expect(page.getByRole('heading', { name: "You're almost in!" })).toHaveCount(0);
});

test('unconfirmed sign-in offers resend, cooldown, and changing the email', async ({ page }) => {
  await page.route('**/auth/v1/token*', (route) => authError(route, 400, 'email_not_confirmed', 'Email not confirmed'));
  let resends = 0;
  await page.route('**/auth/v1/resend*', (route) => {
    resends += 1;
    return resends === 1
      ? json(route, 200, {})
      : authError(route, 429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 12 seconds.');
  });

  await page.goto('/');
  await page.locator('#signin-email').fill('someone@getsynth.app');
  await page.locator('#signin-password').fill('a-good-password');
  await page.getByRole('button', { name: /^sign in$/i }).last().click();

  await expectVerifyState(page, 'someone@getsynth.app');
  await expect(page.getByText('Confirm your email to finish signing in.')).toBeVisible();
  // Custom domain: no inbox shortcut on web.
  await expect(page.getByRole('link', { name: /^Open / })).toHaveCount(0);

  const resend = page.getByRole('button', { name: /^Resend confirmation email/ });
  await expect(resend).toBeEnabled();
  await resend.click();
  await expect(page.getByText('Sent. Check your inbox for the new link.')).toBeVisible();
  await expect(resend).toBeDisabled();
  expect(resends).toBe(1);

  await page.getByRole('button', { name: 'Wrong email? Change it' }).click();
  await expect(page.getByRole('tab', { name: 'Sign up' })).toHaveAttribute('data-state', 'active');
  await expect(page.locator('#signup-email')).toBeFocused();
  await expect(page.locator('#signup-email')).toHaveValue('someone@getsynth.app');
});

test('expired confirmation link explains what to do', async ({ page }) => {
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.getByText('That link has expired')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('data-state', 'active');
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('');
});

test('invalid confirmation link explains what to do', async ({ page }) => {
  await page.goto('/#error=server_error&error_code=bad_code_verifier&error_description=Invalid+link');
  await expect(page.getByText("That link didn't work")).toBeVisible();
});

test('confirmation link signs them in and opens onboarding', async ({ page }) => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({
    sub: USER_ID,
    email: NEW_EMAIL,
    aud: 'authenticated',
    role: 'authenticated',
    exp,
    session_id: '33333333-3333-4333-8333-333333333333',
  })}.sig`;

  await page.route('**/auth/v1/user*', (route) =>
    json(route, 200, { ...fakeUser(NEW_EMAIL, [emailIdentity(NEW_EMAIL)]), email_confirmed_at: new Date().toISOString() }),
  );
  await page.route('**/auth/v1/token*', (route) => authError(route, 400, 'refresh_token_not_found', 'Invalid Refresh Token'));
  // A brand-new account has no profile row yet.
  await page.route('**/rest/v1/users*', (route) =>
    route.request().method() === 'GET' ? json(route, 200, []) : json(route, 201, []),
  );

  await page.goto(
    `/#access_token=${jwt}&expires_at=${exp}&expires_in=3600&refresh_token=fake-refresh&token_type=bearer&type=signup`,
  );

  await expect(page.getByRole('heading', { name: 'Complete your profile' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByPlaceholder('Password')).toHaveCount(0);
});
