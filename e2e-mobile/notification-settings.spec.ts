import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInMobile } from '../e2e/helpers/fakeBackend';

// Notification switches in Settings on mobile. Sign-in and database are faked: no account, no live data.

// Switches in order: public profile, push, messages, rooms, emails.
const [PUSH, MESSAGES, EMAILS] = [1, 2, 4];
const toggle = (page: Page, n: number) => page.getByRole('switch').nth(n);

async function openSettings(page: Page, db: { saveFails?: boolean; loadFails?: boolean } = {}) {
  const prefs: Record<string, unknown> = {
    id: 'p', user_id: ME, enable_push_notifications: false, enable_chat_notifications: true,
    enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true,
  };
  const calls = await fakeBackend(page, {
    tables: {
      user_settings_preferences: ({ request, body }) => {
        if (request.method() !== 'PATCH') return db.loadFails ? fail() : [prefs];
        return db.saveFails ? fail() : [Object.assign(prefs, body)];
      },
    },
  });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/settings');
  await expect(page.getByText('Public profile', { exact: true })).toBeVisible({ timeout: 20_000 });
  return calls;
}

test('emails can be turned off', async ({ page }) => {
  const calls = await openSettings(page);
  await expect(toggle(page, EMAILS)).toBeChecked();
  await toggle(page, EMAILS).click();
  await expect(toggle(page, EMAILS)).not.toBeChecked();
  expect(calls.filter((c) => c.method === 'PATCH' && c.name === 'user_settings_preferences').map((c) => c.body)).toEqual([{ enable_emails: false }]);
  await page.screenshot({ path: 'test-results/m-settings-notifications.png' });
});

test('a switch that does not save says so and stays where it was', async ({ page }) => {
  await openSettings(page, { saveFails: true });
  await expect(toggle(page, MESSAGES)).toBeChecked();
  await toggle(page, MESSAGES).click();
  await expect(page.getByText('Message notifications were not updated. Please try again.')).toBeVisible();
  await expect(toggle(page, MESSAGES)).toBeChecked();
  await page.screenshot({ path: 'test-results/m-settings-not-saved.png' });
});

test('settings that cannot load are not shown as your choices', async ({ page }) => {
  const db = { loadFails: true };
  await openSettings(page, db);
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(1); // only Public profile
  await page.screenshot({ path: 'test-results/m-settings-not-loaded.png' });
  db.loadFails = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(toggle(page, PUSH)).toBeEnabled();
  await expect(toggle(page, PUSH)).not.toBeChecked();
});
