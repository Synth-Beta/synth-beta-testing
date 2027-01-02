import { test, expect } from '@playwright/test';
import { fakeBackend, signInWeb } from './helpers/fakeBackend';
import { calendarRpc, calendarShow } from './helpers/fakeCalendar';

// Shows are stored as the venue's clock in Eastern time. A phone or laptop set to another zone
// must still show the ticket's day and time. Pretend backend: needs no account.
for (const timezoneId of ['Europe/London', 'America/Los_Angeles']) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId, geolocation: { latitude: 38.9, longitude: -77.04 }, permissions: ['geolocation'] });
    test('an 8 PM show is on its own day at 8 PM', async ({ page }) => {
      // Next month by the browser's clock, which can still be in the month before this machine's.
      const today = new Date(new Date().toLocaleString('en-US', { timeZone: timezoneId }));
      const day = new Date(today.getFullYear(), today.getMonth() + 1, 20);
      const at = new Date(Date.UTC(day.getFullYear(), day.getMonth(), 21, 1)); // 8 PM or 9 PM Eastern on the 20th
      const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(at).replace(/\s/g, ' ');
      await fakeBackend(page, { rpcs: { get_calendar_events: calendarRpc([calendarShow(1, at)]) }, tables: { user_event_relationships: [] } });
      await signInWeb(page);
      await page.getByRole('button', { name: 'Open menu' }).first().click();
      await page.getByText('Calendar', { exact: true }).first().click();
      await page.getByRole('button', { name: /next month/i }).click();
      await page.getByRole('gridcell', { name: '20', exact: true }).last().click();
      await expect(page.locator('.calendar-page__event')).toHaveCount(1);
      await expect(page.locator('.calendar-page__event')).toContainText(clock);
    });
  });
}

test.describe('invite link opened in London', () => {
  test.use({ timezoneId: 'Europe/London' });
  test('names the day on the ticket', async ({ page }) => {
    await fakeBackend(page, { rpcs: { get_invite: [{ inviter_name: 'Ann Lee', event_title: 'Echo', event_venue: 'The Hall', event_date: '2027-03-06T01:00:00+00:00' }] } });
    await page.goto('/i/ABC234');
    await expect(page.getByText(/Fri, Mar 5/)).toBeVisible();
  });
});
