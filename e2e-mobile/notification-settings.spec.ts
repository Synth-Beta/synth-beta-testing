import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInMobile, type Source } from '../e2e/helpers/fakeBackend';

// Notification switches on mobile. Sign-in and database are faked: no account, no live data.

const saved = { id: 'p1', user_id: ME, enable_push_notifications: false, enable_chat_notifications: true, enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true };

async function open(page: Page, source: Source) {
  await fakeBackend(page, { tables: { user_settings_preferences: source } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/settings');
  await expect(page.getByText('Public profile', { exact: true })).toBeVisible({ timeout: 20_000 });
}
const [PUSH, MESSAGES] = [1, 2];
const toggle = (page: Page, n: number) => page.getByRole('switch').nth(n);

test('a switch that does not save says so and stays where it was', async ({ page }) => {
  await open(page, ({ request }) => (request.method() === 'PATCH' ? fail() : [saved]));
  await expect(toggle(page, MESSAGES)).toBeChecked();
  await toggle(page, MESSAGES).click();
  await expect(page.getByText('Message notifications were not updated. Please try again.')).toBeVisible();
  await expect(toggle(page, MESSAGES)).toBeChecked();
  await page.screenshot({ path: 'test-results/m-settings-not-saved.png' });
});

test('settings that cannot load are not shown as your choices', async ({ page }) => {
  let down = true;
  await open(page, () => (down ? fail() : [saved]));
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(1); // only Public profile
  await page.screenshot({ path: 'test-results/m-settings-not-loaded.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(toggle(page, PUSH)).toBeEnabled();
  await expect(toggle(page, PUSH)).not.toBeChecked();
});
