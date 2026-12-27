import { test, expect, type Page } from '@playwright/test';
import { EVENT, ME, SAMPLE_GUESTS, fakeGuestListBackend, id, type FakeGuest } from './helpers/fakeGuestListBackend';

// Event page guest list. The backend is faked, so this needs no account and changes nothing real.

async function openEvent(page: Page, guests: FakeGuest[], failFirst = false, hold = false) {
  const backend = await fakeGuestListBackend(page, guests);
  backend.failGuests = failFirst;
  if (hold) backend.holdGuests();
  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill('fake@example.com');
  await page.getByPlaceholder('Password').fill('fake-password');
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(page.getByPlaceholder('Try "Radiohead"').first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate((eventId) => window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId } })), EVENT);
  return backend;
}

for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } })) {
  test(`guest list opens from the event page, groups people and opens a profile (${size})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openEvent(page, SAMPLE_GUESTS);

    const row = page.getByTestId('event-guests-row');
    await expect(row).toContainText('2 going · 2 interested', { timeout: 30_000 });
    await expect(row).toContainText('Ana Friend and Ben Friend');
    await page.screenshot({ path: `test-results/guest-list-row-${size}.png`, animations: 'disabled' });
    await row.click();

    const list = page.getByRole('dialog', { name: 'Guest list' });
    const going = list.getByRole('region', { name: 'Going' });
    const interested = list.getByRole('region', { name: 'Interested' });
    await expect(list.getByRole('tab', { name: 'Everyone (4)' })).toHaveAttribute('aria-selected', 'true');
    await expect(going.getByRole('heading')).toHaveText('Going (2)');
    await expect(going.getByRole('button')).toHaveText([/Ana Friend/, /Cara Stranger/]);
    await expect(interested.getByRole('button')).toHaveText([/Ben Friend/, /Dov Stranger/]); // Ben is a maybe
    await expect(page.getByText('Private Stranger')).toHaveCount(0);
    await page.screenshot({ path: `test-results/guest-list-everyone-${size}.png`, animations: 'disabled' });

    await list.getByRole('tab', { name: 'Friends (2)' }).click();
    await expect(list.getByText('Cara Stranger')).toHaveCount(0);
    await going.getByRole('button', { name: /Ana Friend/ }).click();
    await expect(list).toBeHidden();
    await expect(row).toBeHidden();
    await expect(page.getByText("Ana Friend's Events").first()).toBeVisible({ timeout: 30_000 });
  });
}

test('tapping "I\'m going" updates the counts and adds you to the list', async ({ page }) => {
  await openEvent(page, SAMPLE_GUESTS);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('2 going · 2 interested', { timeout: 30_000 });
  await page.getByRole('button', { name: "I'm going" }).click();
  await expect(row).toContainText('3 going · 2 interested');
  await row.click();
  await expect(page.getByRole('region', { name: 'Going' }).getByRole('button').first()).toContainText('(you)');
});

test('a failed load says so inline and can be retried; an empty list says so', async ({ page }) => {
  const backend = await openEvent(page, [], true);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText("Couldn't load the guest list", { timeout: 30_000 });
  backend.failGuests = false;
  await row.click();
  await expect(row).toContainText('0 going · 0 interested');
  await row.click();
  await expect(page.getByText('No one is on the list yet. Be the first!')).toBeVisible();
  await page.getByRole('tab', { name: 'Friends (0)' }).click();
  await expect(page.getByText('None of your friends are on the list yet.')).toBeVisible();
});

test('nobody is cut off a long list', async ({ page }) => {
  await openEvent(page, Array.from({ length: 230 }, (_, i) => ({ user_id: id(100 + i), name: `Guest ${String(i).padStart(3, '0')}`, rsvp: 'going' as const })));
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('230 going · 0 interested', { timeout: 30_000 });
  await row.click();
  await page.getByRole('button', { name: 'Show more (130 left)' }).click();
  await page.getByRole('button', { name: 'Show more (30 left)' }).click();
  await expect(page.getByRole('region', { name: 'Going' }).getByRole('button')).toHaveCount(230);
});

test('Meet does not say "be the first" when you already are', async ({ page }) => {
  await openEvent(page, [{ user_id: ME, name: 'Me Myself', rsvp: 'going' }]);
  await expect(page.getByTestId('event-guests-row')).toContainText('1 going · 0 interested', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Meet (0)' }).click();
  await expect(page.getByText('You are the first on the list. Share it with friends!')).toBeVisible();
});

test('the row offers nothing to tap until the list has loaded', async ({ page }) => {
  const backend = await openEvent(page, SAMPLE_GUESTS, false, true);
  const row = page.getByTestId('event-guests-row');
  await expect(row).toContainText('Loading guest list', { timeout: 30_000 });
  await expect(row).not.toContainText('See who');
  backend.releaseGuests();
  await expect(row).toContainText('2 going · 2 interested');
});
