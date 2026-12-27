import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInMobile, type Source } from '../e2e/helpers/fakeBackend';
import { calendarRpc, calendarShow, savedShow, targetDay } from '../e2e/helpers/fakeCalendar';

// Calendar against a pretend backend: needs no account.
async function openCalendar(page: Page, rpc: Source, saved: Record<string, unknown>[] = [], tables: Record<string, Source> = {}) {
  await fakeBackend(page, { rpcs: { get_calendar_events: rpc }, tables: { user_event_relationships: saved, ...tables } });
  await signInMobile(page);
  await page.getByRole('button', { name: /menu/i }).first().click({ timeout: 40_000 });
  await page.getByText('Calendar', { exact: true }).last().click();
  await expect(page.getByText('All nearby')).toBeVisible();
}
const pickTarget = async (page: Page) => {
  await page.getByRole('button', { name: /next month/i }).click();
  await page.getByRole('button', { name: 'Day 20', exact: true }).click();
};

test('a day lists its shows, saved ones first, and My shows hides the rest', async ({ page }, info) => {
  // 11 pm local is already tomorrow in UTC for US time zones: it must stay on its local day.
  await openCalendar(page, calendarRpc([calendarShow(1, targetDay(19)), calendarShow(2, targetDay(23))]), [savedShow(3, targetDay(21))]);
  await expect(page.getByText('Your next shows')).toBeVisible();
  await pickTarget(page);
  for (const n of [1, 2, 3]) await expect(page.getByText(`Artist ${n}`, { exact: true }).last()).toBeVisible();
  const top = async (n: number) => (await page.getByText(`Artist ${n}`, { exact: true }).last().boundingBox())!.y;
  expect(await top(3)).toBeLessThan(Math.min(await top(1), await top(2)));
  await page.screenshot({ path: info.outputPath('day.png') });
  await page.getByRole('tab', { name: 'My shows' }).click();
  await expect(page.getByText('Artist 1', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Artist 3', { exact: true }).last()).toBeVisible();
});

test('a busy month shows days past the first 1000 shows', async ({ page }) => {
  const early = Array.from({ length: 1000 }, (_, i) => calendarShow(3000 + i, new Date(targetDay().getFullYear(), targetDay().getMonth(), 1 + (i % 15), 20)));
  await openCalendar(page, calendarRpc([...early, calendarShow(1, targetDay())]));
  await pickTarget(page);
  await expect(page.getByText('Artist 1', { exact: true }).last()).toBeVisible();
});

test('a calendar that fails to load says so instead of claiming no shows', async ({ page }, info) => {
  let down = true;
  const working = calendarRpc([calendarShow(1, targetDay())]) as Exclude<Source, unknown[]>;
  await openCalendar(page, (ctx) => (down ? fail() : working(ctx)), [], { events: () => fail() });
  await expect(page.getByText('Could not load shows near you.')).toBeVisible();
  await pickTarget(page);
  await page.screenshot({ path: info.outputPath('failed.png') });
  await expect(page.getByText('No shows on this date.')).toHaveCount(0);
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Artist 1', { exact: true }).last()).toBeVisible();
});
