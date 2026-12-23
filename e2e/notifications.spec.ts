import { test, expect } from '@playwright/test';

// Icons must follow the DB notification types. All notification traffic is faked: nothing is read or written.
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;

test.skip(!EMAIL || !PASSWORD, 'set E2E_EMAIL and E2E_PASSWORD to run signed-in tests');

test('review notifications get their own icons', async ({ page }) => {
  const rows = [
    ['review_liked', 'E2E liked', 'lucide-star'],
    ['review_commented', 'E2E commented', 'lucide-message-circle'],
    ['comment_replied', 'E2E replied', 'lucide-message-circle'],
  ];
  await page.route('**/rest/v1/notifications*', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          // Type-filtered queries (the review-tag popup) must stay empty, or a dialog covers the menu.
          json: (route.request().url().includes('type=eq') ? [] : rows).map(([type, title], i) => ({
            id: `00000000-0000-4000-8000-00000000000${i}`,
            type,
            title,
            message: title,
            data: {},
            is_read: false,
            created_at: new Date().toISOString(),
          })),
        })
      : route.fulfill({ status: 204 }),
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const email = page.getByPlaceholder('Email');
  if (!(await email.isVisible().catch(() => false))) await page.getByRole('button', { name: /sign in/i }).first().click();
  await email.fill(EMAIL!);
  await page.getByPlaceholder('Password').fill(PASSWORD!);
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(email).toBeHidden({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByText('Notifications', { exact: true }).click();

  for (const [, title, icon] of rows) {
    const card = page.locator('div', { has: page.getByText(title, { exact: true }).first() }).filter({ has: page.locator('svg') }).last();
    await expect(card.locator(`svg.${icon}`).first()).toBeVisible();
  }
});
