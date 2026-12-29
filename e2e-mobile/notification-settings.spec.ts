import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInMobile } from '../e2e/helpers/fakeBackend';

// Notification switches in Settings on mobile. Sign-in and database are faked: no account, no live data.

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
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/settings');
  await expect(page.getByText('Push notifications', { exact: true })).toBeVisible({ timeout: 20_000 });
  return calls;
}

test('emails can be turned off', async ({ page }) => {
  const calls = await openSettings(page, 'works');
  await expect(page.getByText('Reminders, new shows and friend requests')).toBeVisible();
  // Switches in order: public profile, push, messages, rooms, emails.
  await page.getByRole('switch').nth(4).click();
  await expect(page.getByText('Off', { exact: true })).toBeVisible();
  expect(calls.filter((c) => c.method === 'PATCH' && c.name === 'user_settings_preferences').map((c) => c.body)).toEqual([{ enable_emails: false }]);
  await page.screenshot({ path: 'test-results/m-settings-notifications.png' });
});

test('a message switch that does not save says so', async ({ page }) => {
  await openSettings(page, 'fails');
  await page.getByRole('switch').nth(2).click();
  await expect(page.getByText('Message notifications were not updated. Please try again.')).toBeVisible();
  await page.screenshot({ path: 'test-results/m-settings-notifications-failed.png' });
});
