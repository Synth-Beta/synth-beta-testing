import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInWeb, type Source } from './helpers/fakeBackend';

// Notification switches on web. Sign-in and database are faked: no account, no live data.
test.describe.configure({ mode: 'parallel' });

const saved = { id: 'p1', user_id: ME, enable_push_notifications: false, enable_chat_notifications: true, enable_entity_chat_notifications: false, enable_emails: true, is_public_profile: true };

async function open(page: Page, source: Source) {
  await fakeBackend(page, { tables: { user_settings_preferences: source } });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Settings', { exact: true }).last().click();
  await expect(page.getByText('Public Profile', { exact: true })).toBeVisible();
}
const push = (page: Page) => page.getByRole('switch').nth(1);

test('a switch that does not save says so and stays where it was', async ({ page }) => {
  await open(page, ({ request }) => (request.method() === 'PATCH' ? fail() : [saved]));
  await expect(push(page)).not.toBeChecked();
  await push(page).click();
  await expect(page.getByText("Couldn't save this. Please try again.")).toBeVisible();
  await expect(push(page)).not.toBeChecked();
  await page.screenshot({ path: 'test-results/settings-not-saved.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Public Profile', { exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-results/settings-not-saved-phone.png' });
});

test('settings that cannot load are not shown as your choices', async ({ page }) => {
  let down = true;
  await open(page, () => (down ? fail() : [saved]));
  await expect(page.getByText("Couldn't load your notification settings")).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(1); // only Public Profile
  await page.screenshot({ path: 'test-results/settings-not-loaded.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Public Profile', { exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: 'test-results/settings-not-loaded-phone.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(push(page)).toBeEnabled();
  await expect(push(page)).not.toBeChecked();
});
