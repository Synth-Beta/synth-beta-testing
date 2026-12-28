import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInWeb, type Source } from './helpers/fakeBackend';
import { calendarRpc, calendarShow, savedShow, targetDay } from './helpers/fakeCalendar';

// Calendar against a pretend backend: needs no account. calendar.spec.ts covers the real one.
test.use({ geolocation: { latitude: 38.9, longitude: -77.04 }, permissions: ['geolocation'] }); // DC

async function openCalendar(page: Page, rpc: Source, saved: Record<string, unknown>[] = []) {
  await fakeBackend(page, { rpcs: { get_calendar_events: rpc }, tables: { user_event_relationships: saved } });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).first().click();
  await page.getByText('Calendar', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
}
const pickTarget = async (page: Page) => {
  await page.getByRole('button', { name: /next month/i }).click();
  await page.getByRole('gridcell', { name: '20', exact: true }).last().click();
};

test('a day lists its shows, saved ones first, and My shows hides the rest', async ({ page }) => {
  // 11 pm local is already tomorrow in UTC for US time zones: it must stay on its local day.
  await openCalendar(page, calendarRpc([calendarShow(1, targetDay(19)), calendarShow(2, targetDay(23))]), [savedShow(3, targetDay(21))]);
  await pickTarget(page);
  const list = page.locator('.calendar-page__event');
  await expect(list).toHaveCount(3);
  await expect(list.first()).toContainText('Artist 3');
  await page.getByRole('tab', { name: 'My shows' }).click();
  await expect(list).toHaveCount(1);
});

test('a calendar that fails to load says so instead of claiming no shows', async ({ page }) => {
  let down = true;
  const working = calendarRpc([calendarShow(1, targetDay())]) as Exclude<Source, unknown[]>;
  await openCalendar(page, (ctx) => (down ? fail() : working(ctx)));
  await pickTarget(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load shows' })).toBeVisible();
  await expect(page.getByText('No shows found this day')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/calendar-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.calendar-page__event')).toHaveCount(1);
});

test('a busy month shows days past the first 1000 shows', async ({ page }) => {
  const early = Array.from({ length: 1000 }, (_, i) => calendarShow(3000 + i, new Date(targetDay().getFullYear(), targetDay().getMonth(), 1 + (i % 15), 20)));
  await openCalendar(page, calendarRpc([...early, calendarShow(1, targetDay())]));
  await pickTarget(page);
  await expect(page.locator('.calendar-page__event')).toHaveCount(1);
});
