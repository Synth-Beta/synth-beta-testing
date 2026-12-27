import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInMobile, type Source } from '../e2e/helpers/fakeBackend';
import { calendarRpc, calendarShow, savedShow, targetDay } from '../e2e/helpers/fakeCalendar';

// Saved shows on the calendar, against a pretend backend: needs no account.
async function openCalendar(page: Page, nearby: { event_date: string }[], saved: Source, rpcs: Record<string, Source> = {}) {
  await fakeBackend(page, { rpcs: { get_calendar_events: calendarRpc(nearby), ...rpcs }, tables: { user_event_relationships: saved } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/calendar');
  await expect(page.getByText('All nearby')).toBeVisible({ timeout: 40_000 });
}
const monthTitle = (page: Page) => page.getByText(/^[A-Z][a-z]+ \d{4}$/);
/** The arrows either side of the month name. */
async function step(page: Page, side: 'back' | 'on') {
  const box = (await monthTitle(page).boundingBox())!;
  await page.mouse.click(side === 'on' ? 393 - 48 : 48, box.y + box.height / 2);
}

test('saved shows that fail to load say so and can be reloaded', async ({ page }) => {
  let down = true;
  await openCalendar(page, [], () => (down ? fail() : [savedShow(3, targetDay())]));
  await expect(page.getByText('Could not load the shows you saved.')).toBeVisible();
  await page.screenshot({ path: 'test-results/m-calendar-saved-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Reload saved shows' }).click();
  await expect(page.getByText('Your next shows')).toBeVisible();
  await expect(page.getByText('Could not load the shows you saved.')).toHaveCount(0);
});

test('saving a show on the calendar adds it to My shows right away', async ({ page }) => {
  const saved: Record<string, unknown>[] = [];
  const save: Source = () => { saved.push(savedShow(1, targetDay())); return 'interested' as any; };
  await openCalendar(page, [calendarShow(1, targetDay())], () => saved, { set_event_rsvp: save, toggle_event_interest: save });
  await step(page, 'on');
  await page.getByRole('button', { name: 'Day 20', exact: true }).click();
  await page.getByText("I'm interested").last().click();
  await page.getByRole('tab', { name: 'My shows' }).click();
  await expect(page.getByText('Artist 1', { exact: true }).last()).toBeVisible();
});

test('the calendar does not go back to months that are over', async ({ page }) => {
  await openCalendar(page, [], []);
  const thisMonth = await monthTitle(page).innerText();
  await step(page, 'back');
  await expect(monthTitle(page)).toHaveText(thisMonth);
  await step(page, 'on');
  await expect(monthTitle(page)).not.toHaveText(thisMonth);
  await step(page, 'back');
  await expect(monthTitle(page)).toHaveText(thisMonth);
});

test('greyed days after the month sit under their own weekday', async ({ page }) => {
  await openCalendar(page, [], []);
  const now = new Date();
  let ahead = 1;
  // A month that ends on a Saturday has no greyed days after it.
  if (new Date(now.getFullYear(), now.getMonth() + 1, 1).getDay() === 0) { ahead = 2; await step(page, 'on'); }
  const weekday = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][new Date(now.getFullYear(), now.getMonth() + ahead, 1).getDay()];
  const center = async (text: string) => { const b = (await page.getByText(text, { exact: true }).last().boundingBox())!; return b.x + b.width / 2; };
  expect(Math.abs((await center('1')) - (await center(weekday)))).toBeLessThan(4);
  await page.screenshot({ path: 'test-results/m-calendar-grid.png' });
});
