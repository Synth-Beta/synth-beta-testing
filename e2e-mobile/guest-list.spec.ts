import { test, expect, type Page } from '@playwright/test';
import { EVENT, ME, SAMPLE_GUESTS, fakeGuestListBackend, id, type FakeGuest } from '../e2e/helpers/fakeGuestListBackend';

// Event page guest list (same checks as web). The backend is faked, so this needs no account and changes nothing real.

async function openEvent(page: Page, guests: FakeGuest[], failFirst = false, hold = false) {
  const backend = await fakeGuestListBackend(page, guests);
  backend.failGuests = failFirst;
  if (hold) backend.holdGuests();
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill('fake@example.com');
  await page.getByPlaceholder('Password').fill('fake-password');
  await submit.click();
  await expect(submit).toBeHidden({ timeout: 40_000 });
  await expect(page.getByText('Try "Radiohead"').first()).toBeVisible({ timeout: 40_000 });
  // Client-side navigation: a full reload on react-native-web trips the Supabase auth lock overlay.
  await page.evaluate((path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, `/event/${EVENT}`);
  return backend;
}

test('guest list opens from the event page, groups people and opens a profile', async ({ page }) => {
  await openEvent(page, SAMPLE_GUESTS);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('2 going · 2 interested', { timeout: 90_000 });
  await expect(row).toContainText('Ana Friend and Ben Friend');
  await page.screenshot({ path: 'test-results/mobile/guest-list-row.png', animations: 'disabled' });
  await row.click();

  const people = page.getByRole('button', { name: /^View profile: / });
  await expect(page.getByRole('tab', { name: 'Everyone (4)' })).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 });
  await expect(page.getByText('Going (2)', { exact: true })).toBeVisible();
  await expect(page.getByText('Interested (2)', { exact: true })).toBeVisible();
  await expect(people).toHaveText([/Ana Friend/, /Cara Stranger/, /Ben Friend/, /Dov Stranger/]); // Ben is a maybe
  await expect(page.getByText('Private Stranger')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/mobile/guest-list-everyone.png', animations: 'disabled' });

  await page.getByRole('tab', { name: 'Friends (2)' }).click();
  await expect(people).toHaveText([/Ana Friend/, /Ben Friend/]);
  await people.first().click();
  await expect(page).toHaveURL(new RegExp(`/user/${id(2)}`));
  await expect(page.getByText('@anafriend').last()).toBeVisible({ timeout: 60_000 });
});

test('tapping "I\'m Going" updates the counts', async ({ page }) => {
  await openEvent(page, SAMPLE_GUESTS);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('2 going · 2 interested', { timeout: 90_000 });
  await page.getByRole('button', { name: "I'm Going" }).click();
  await expect(row).toContainText('3 going · 2 interested');
});

test('a failed load says so inline and can be retried; an empty list says so', async ({ page }) => {
  const backend = await openEvent(page, [], true);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText("Couldn't load the guest list", { timeout: 90_000 });
  backend.failGuests = false;
  await row.click();
  await expect(row).toContainText('0 going · 0 interested');
  await row.click();
  await expect(page.getByText('No one is on the list yet. Be the first!')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Friends (0)' }).click();
  await expect(page.getByText('None of your friends are on the list yet.')).toBeVisible();
});

test('nobody is cut off a long list', async ({ page }) => {
  await openEvent(page, Array.from({ length: 230 }, (_, i) => ({ user_id: id(100 + i), name: `Guest ${String(i).padStart(3, '0')}`, rsvp: 'going' as const })));
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('230 going · 0 interested', { timeout: 90_000 });
  await row.click();
  const last = page.getByRole('button', { name: 'View profile: Guest 229' });
  await expect(page.getByRole('button', { name: 'View profile: Guest 000' })).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 4000);
    await expect(last).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 60_000, intervals: [50] });
});

test('Meet does not say "be the first" when you already are', async ({ page }) => {
  await openEvent(page, [{ user_id: ME, name: 'Me Myself', rsvp: 'going' }]);
  await expect(page.getByTestId('event-guests-row')).toContainText('1 going · 0 interested', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Meet (0)' }).click();
  await expect(page.getByText('You are the first on the list. Share it with friends!')).toBeVisible();
});

test('the row offers nothing to tap until the list has loaded', async ({ page }) => {
  const backend = await openEvent(page, SAMPLE_GUESTS, false, true);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('Loading guest list', { timeout: 90_000 });
  await expect(row).not.toContainText('See who');
  backend.releaseGuests();
  await expect(row).toContainText('2 going · 2 interested');
});
