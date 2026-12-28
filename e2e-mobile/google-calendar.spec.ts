import { test, expect } from '@playwright/test';
import { fakeBackend, signInMobile, uuid } from '../e2e/helpers/fakeBackend';

// Same check as e2e/google-calendar.spec.ts, on the phone app. Pretend backend: needs no account.
test.use({ timezoneId: 'Europe/London' });

const laShow = {
  id: uuid(31), title: 'Echo at The Hall', artist_id: uuid(11), venue_id: uuid(21), event_date: '2027-03-06T00:00:00+00:00',
  venue_city: 'Los Angeles', venue_state: 'California', latitude: 34.05, longitude: -118.24, event_status: 'scheduled',
  artists: { name: 'Echo', image_url: null }, venues: { name: 'The Hall', city: 'Los Angeles', state: 'California' }, artist_name: 'Echo', venue_name: 'The Hall',
};

test('Add to Google Calendar uses the time on the ticket and the zone of the venue', async ({ page, context }) => {
  await context.route('https://calendar.google.com/**', (route) => route.fulfill({ body: 'calendar' }));
  await fakeBackend(page, {
    tables: {
      events: [laShow], events_with_artist_venue: [laShow],
      artists: [{ id: uuid(11), name: 'Echo', image_url: null }], venues: [{ id: uuid(21), name: 'The Hall', city: 'Los Angeles', state: 'California' }],
    },
  });
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('progressbar', { name: 'Loading Synth' })).toBeHidden({ timeout: 40_000 });
  await page.evaluate((path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, `/event/${laShow.id}`);
  await expect(page.getByText('7:00 PM').first()).toBeVisible({ timeout: 40_000 });
  await page.getByRole('button', { name: 'Share event' }).click();
  const button = page.getByRole('button', { name: 'Add to Google Calendar' });
  await expect(button).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('share.png') });
  const opened = context.waitForEvent('page');
  await button.click();
  const url = new URL((await opened).url());
  expect(url.searchParams.get('dates')).toBe('20270305T190000/20270305T210000');
  expect(url.searchParams.get('ctz')).toBe('America/Los_Angeles');
});
