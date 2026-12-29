import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInWeb } from './helpers/fakeBackend';

// Notification switches in Settings on web. Sign-in and database are faked: no account, no live data.
test.describe.configure({ mode: 'parallel' });

async function openSettings(page: Page, save: 'works' | 'fails') {
  const prefs: Record<string, unknown> = {
    id: 'p', user_id: ME, enable_push_notifications: true, enable_chat_notifications: true,
    enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true,
  };
  const calls = await fakeBackend(page, {
    tables: {
      user_settings_preferences: ({ request, body }) => {
        if (request.method() !== 'PATCH') return [prefs];
        return save === 'fails' ? fail() : [Object.assign(prefs, body)];
      },
    },
  });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Settings', { exact: true }).last().click();
  await expect(page.getByText('Push Notifications', { exact: true })).toBeVisible();
  return calls;
}

test('emails can be turned off', async ({ page }) => {
  const calls = await openSettings(page, 'works');
  const emails = page.getByRole('switch', { name: 'Email Notifications' });
  await expect(emails).toBeChecked();
  await emails.click();
  await expect(emails).not.toBeChecked();
  expect(calls.filter((c) => c.method === 'PATCH' && c.name === 'user_settings_preferences').map((c) => c.body)).toEqual([{ enable_emails: false }]);
  await page.screenshot({ path: 'test-results/settings-notifications-desktop.png' });
});

test('a switch that does not save says so and stays as it was', async ({ page }) => {
  await openSettings(page, 'fails');
  await page.setViewportSize({ width: 390, height: 844 });
  const messages = page.getByRole('switch', { name: 'Message Notifications' });
  await messages.click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't save this. Please try again.");
  await expect(messages).toBeChecked();
  await page.screenshot({ path: 'test-results/settings-notifications-failed-phone.png' });
});
