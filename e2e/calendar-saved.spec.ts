import { test, expect, type Page } from '@playwright/test';
import { fail, fakeBackend, signInWeb, type Source } from './helpers/fakeBackend';
import { calendarRpc, calendarShow, savedShow, targetDay } from './helpers/fakeCalendar';

// Saved shows on the calendar, against a pretend backend: needs no account.
test.use({ geolocation: { latitude: 38.9, longitude: -77.04 }, permissions: ['geolocation'] }); // DC

async function openCalendar(page: Page, nearby: { event_date: string }[], saved: Source, rpcs: Record<string, Source> = {}) {
  const calls = await fakeBackend(page, { rpcs: { get_calendar_events: calendarRpc(nearby), ...rpcs }, tables: { user_event_relationships: saved } });
  await signInWeb(page);
  await page.getByRole('button', { name: 'Open menu' }).first().click();
  await page.getByText('Calendar', { exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible();
  return calls;
}
const nextMonth = (page: Page) => page.getByRole('button', { name: /next month/i }).click();
const shows = (page: Page) => page.locator('.calendar-page__event');

test('saved shows that fail to load say so and can be reloaded', async ({ page }) => {
  let down = true;
  const saved = savedShow(3, targetDay());
  await openCalendar(page, [], () => (down ? fail() : [saved]));
  const alert = page.getByRole('alert').filter({ hasText: 'Could not load the shows you saved.' });
  await expect(alert).toBeVisible();
  await page.getByRole('tab', { name: 'My shows' }).click();
  await expect(page.getByText('You have no saved shows this day.')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/calendar-saved-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Reload saved shows' }).click();
  await expect(page.getByText('Your next shows')).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('a greyed day at the end of the month opens that day with its shows', async ({ page }) => {
  const now = new Date();
  // Busy months: each one fills the database's limit by itself, so the next month is not loaded with it.
  const busy = [1, 2, 3].flatMap((m) => Array.from({ length: 1000 }, (_, i) => calendarShow(m * 2000 + i, new Date(now.getFullYear(), now.getMonth() + m, 8 + (i % 15), 20))));
  const firsts = [1, 2, 3].map((m) => calendarShow(100 + m, new Date(now.getFullYear(), now.getMonth() + m, 1, 20)));
  await openCalendar(page, [...firsts, ...busy], []);
  await nextMonth(page);
  const trailing = page.locator('.day-outside').last();
  // A month that ends on a Saturday has no greyed days after it. The one after it does.
  if (!(await trailing.count()) || Number(await trailing.innerText()) > 15) await nextMonth(page);
  await expect(trailing).toBeVisible();
  await page.locator('.day-outside').filter({ hasText: /^1$/ }).last().click();
  await expect(shows(page)).toHaveCount(1);
});

test('a save that fails on the calendar puts the heart back', async ({ page }) => {
  await openCalendar(page, [calendarShow(1, targetDay())], [], { set_event_rsvp: () => fail() });
  await nextMonth(page);
  await page.getByRole('gridcell', { name: '20', exact: true }).last().click();
  await shows(page).first().click();
  const heart = page.locator('button[aria-pressed]').filter({ hasText: /interested|saved/i }).first();
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  const tried = page.waitForResponse((r) => r.url().includes('/rpc/set_event_rsvp'));
  await heart.click();
  await tried;
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
});

test('a saved show without its own picture uses the artist picture', async ({ page }) => {
  const saved = savedShow(3, targetDay());
  await openCalendar(page, [], [{ ...saved, events: { ...saved.events, artists: { name: 'Artist 3', image_url: '/logo.png' } } }]);
  await nextMonth(page);
  await page.getByRole('gridcell', { name: '20', exact: true }).last().click();
  await expect(shows(page).locator('img')).toHaveAttribute('src', '/logo.png');
});
