import { test, expect } from '@playwright/test';
import { fakeBackend, signInMobile } from '../e2e/helpers/fakeBackend';
import { calendarRpc, calendarShow, targetDay } from '../e2e/helpers/fakeCalendar';

// Shows are stored as the venue's clock in Eastern time; a phone set to another zone must
// still put them on the ticket's day. Pretend backend: needs no account.
test.use({ timezoneId: 'Europe/London' });

test('an evening show is on its own day on a phone in another time zone', async ({ page }) => {
  const day = targetDay();
  const at = new Date(Date.UTC(day.getFullYear(), day.getMonth(), 21, 1)); // evening of the 20th, Eastern
  await fakeBackend(page, { rpcs: { get_calendar_events: calendarRpc([calendarShow(1, at)]) }, tables: { user_event_relationships: [] } });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto('/calendar');
  await expect(page.getByText('All nearby')).toBeVisible({ timeout: 40_000 });
  const title = (await page.getByText(/^[A-Z][a-z]+ \d{4}$/).boundingBox())!;
  await page.mouse.click(393 - 48, title.y + title.height / 2);
  await page.getByRole('button', { name: 'Day 20', exact: true }).click();
  await expect(page.getByText('Artist 1', { exact: true }).last()).toBeVisible();
  const shown = new Date(day.getFullYear(), day.getMonth(), 20).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  await expect(page.getByText(new RegExp(shown)).last()).toBeVisible();
});
