import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInWeb } from './helpers/fakeBackend';

// Notification switches in Settings on web. Sign-in and database are faked: no account, no live data.
test.describe.configure({ mode: 'parallel' });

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
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Settings', { exact: true }).last().click();
  await expect(page.getByText('Public Profile', { exact: true })).toBeVisible();
  return calls;
}

test('emails can be turned off', async ({ page }) => {
  const calls = await openSettings(page);
  const emails = page.getByRole('switch', { name: 'Email Notifications' });
  await expect(emails).toBeChecked();
  await emails.click();
  await expect(emails).not.toBeChecked();
  expect(calls.filter((c) => c.method === 'PATCH' && c.name === 'user_settings_preferences').map((c) => c.body)).toEqual([{ enable_emails: false }]);
  await page.screenshot({ path: 'test-results/settings-notifications-desktop.png' });
});

test('a switch that does not save says so and stays as it was', async ({ page }) => {
  await openSettings(page, { saveFails: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const messages = page.getByRole('switch', { name: 'Message Notifications' });
  await expect(messages).toBeChecked();
  await messages.click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't save this. Please try again.");
  await expect(messages).toBeChecked();
  await page.screenshot({ path: 'test-results/settings-notifications-failed-phone.png' });
});

test('settings that cannot load are not shown as your choices', async ({ page }) => {
  const db = { loadFails: true };
  await openSettings(page, db);
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(1); // only Public Profile
  await page.screenshot({ path: 'test-results/settings-not-loaded.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Public Profile', { exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-results/settings-not-loaded-phone.png' });
  db.loadFails = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  const push = page.getByRole('switch', { name: 'Push Notifications' });
  await expect(push).toBeEnabled();
  await expect(push).not.toBeChecked();
});
