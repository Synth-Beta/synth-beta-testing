/**
 * Run: node --experimental-strip-types --test packages/synth-shared/src/googleCalendar.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleCalendarLocation,
  buildGoogleCalendarTitle,
  buildGoogleCalendarUrl,
  isDateOnlyEventDate,
  GOOGLE_CALENDAR_DEFAULT_DURATION_MS,
} from './googleCalendar.ts';
import { venueTimeZone } from './venueTimeZone.ts';

const SITE = 'https://join.getsynth.app';

test('title avoids duplicating artist when already present', () => {
  assert.equal(buildGoogleCalendarTitle('Weyes Blood', 'Weyes Blood'), 'Weyes Blood');
  assert.equal(buildGoogleCalendarTitle('Weyes Blood', 'Weyes Blood at 9:30 Club'), 'Weyes Blood at 9:30 Club');
  assert.equal(buildGoogleCalendarTitle('Weyes Blood', 'And in the Darkness'), 'Weyes Blood – And in the Darkness');
  assert.equal(buildGoogleCalendarTitle('', 'Solo Show'), 'Solo Show');
  assert.equal(buildGoogleCalendarTitle('Artist', ''), 'Artist');
});

test('location joins available venue parts and tolerates gaps', () => {
  assert.equal(
    buildGoogleCalendarLocation({
      venueName: '9:30 Club',
      venueAddress: '815 V St NW',
      venueCity: 'Washington',
      venueState: 'DC',
    }),
    '9:30 Club, 815 V St NW, Washington, DC'
  );
  assert.equal(
    buildGoogleCalendarLocation({ venueName: 'Venue', venueCity: 'Austin', venueState: 'TX' }),
    'Venue, Austin, TX'
  );
  assert.equal(buildGoogleCalendarLocation({}), '');
});

test('date-only detection matches YYYY-MM-DD convention', () => {
  assert.equal(isDateOnlyEventDate('2026-11-15'), true);
  assert.equal(isDateOnlyEventDate('2026-11-15T20:00:00-05:00'), false);
  assert.equal(isDateOnlyEventDate('2026-11-16T01:00:00.000Z'), false);
  assert.equal(isDateOnlyEventDate(''), true);
});

test('timed event in an Eastern venue keeps local wall clock (no day shift)', () => {
  // 8pm Eastern on Nov 15 = 01:00 UTC Nov 16
  const result = buildGoogleCalendarUrl({
    id: 'evt-1',
    title: 'And in the Darkness',
    artistName: 'Weyes Blood',
    eventDate: '2026-11-16T01:00:00.000Z',
    venueName: '9:30 Club',
    venueCity: 'Washington',
    venueState: 'DC',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.allDay, false);
  assert.equal(result!.ctz, 'America/New_York');
  assert.match(result!.dates, /^20261115T200000\/20261115T220000$/);
  assert.equal(result!.text, 'Weyes Blood – And in the Darkness');
  assert.match(result!.location, /9:30 Club/);
  assert.match(result!.details, /View on Synth:/);
  assert.match(result!.details, /event=evt-1/);

  const url = new URL(result!.url);
  assert.equal(url.origin + url.pathname, 'https://calendar.google.com/calendar/r/eventedit');
  assert.equal(url.searchParams.get('action'), 'TEMPLATE');
  assert.equal(url.searchParams.get('text'), 'Weyes Blood – And in the Darkness');
  assert.equal(url.searchParams.get('ctz'), 'America/New_York');
  assert.equal(url.searchParams.get('dates'), '20261115T200000/20261115T220000');
});

test('Pacific near-midnight start stays on the venue-local date', () => {
  // An 11:30pm Los Angeles show is stored as 11:30pm Eastern = 04:30 UTC Nov 15
  const result = buildGoogleCalendarUrl({
    id: 'evt-midnight',
    title: 'Late Set',
    artistName: 'Local Band',
    eventDate: '2026-11-15T04:30:00.000Z',
    venueState: 'California',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.dates, '20261114T233000/20261115T013000');
  assert.equal(result!.ctz, 'America/Los_Angeles');
});

test('a venue in an unknown zone keeps the ticket time with no zone', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-2',
    title: 'Show',
    artistName: 'Band',
    eventDate: '2026-11-16T01:00:00.000Z',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.ctz, undefined);
  assert.equal(result!.dates, '20261115T200000/20261115T220000');
  const endDelta =
    Date.parse('2026-11-16T03:00:00.000Z') - Date.parse('2026-11-16T01:00:00.000Z');
  assert.equal(endDelta, GOOGLE_CALENDAR_DEFAULT_DURATION_MS);
});

test('explicit end time is preferred over the two-hour placeholder', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-3',
    title: 'Show',
    artistName: 'Band',
    eventDate: '2026-11-16T01:00:00.000Z',
    endDate: '2026-11-16T04:30:00.000Z',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.dates, '20261115T200000/20261115T233000');
});

test('date-only events become all-day without inventing a start time', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-4',
    title: 'Festival Day',
    artistName: 'Various',
    eventDate: '2026-07-04',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.allDay, true);
  assert.equal(result!.dates, '20260704/20260705');
  assert.equal(result!.ctz, undefined);
});

test('multi-day all-day events use exclusive end date', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-5',
    title: 'Weekend Fest',
    artistName: 'Various',
    eventDate: '2026-07-04',
    endDate: '2026-07-06',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.allDay, true);
  assert.equal(result!.dates, '20260704/20260706');
});

test('missing venue still builds a usable URL', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-6',
    title: 'TBA Venue Night',
    artistName: 'Band',
    eventDate: '2026-12-01T02:00:00.000Z',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.equal(result!.location, '');
  assert.equal(new URL(result!.url).searchParams.has('location'), false);
});

test('invalid or missing event date returns null', () => {
  assert.equal(
    buildGoogleCalendarUrl({ id: 'x', eventDate: '', siteUrl: SITE }),
    null
  );
  assert.equal(
    buildGoogleCalendarUrl({ id: 'x', eventDate: 'not-a-date', siteUrl: SITE }),
    null
  );
});

test('URL parameters are encoded', () => {
  const result = buildGoogleCalendarUrl({
    id: 'evt-7',
    title: 'Rock & Roll',
    artistName: 'AC/DC',
    eventDate: '2026-08-01T00:00:00.000Z',
    venueName: 'Madison Square Garden',
    venueAddress: '4 Pennsylvania Plaza',
    venueCity: 'New York',
    venueState: 'NY',
    description: 'Lineup: A & B\nDoors open early',
    siteUrl: SITE,
  });
  assert.ok(result);
  assert.match(result!.url, /text=AC%2FDC/);
  assert.match(result!.url, /Rock%20%26%20Roll|Rock\+%26\+Roll/);
  assert.match(result!.url, /location=Madison/);
});

test('a 7 PM show is 7 PM at the venue in every zone, summer and winter', () => {
  const link = (eventDate: string, venueState?: string, latitude?: number, longitude?: number) => {
    const r = buildGoogleCalendarUrl({ id: 'x', eventDate, venueState, latitude, longitude, siteUrl: SITE })!;
    return [r.dates.split('/')[0], r.ctz];
  };
  assert.deepEqual(link('2027-03-06T00:00:00Z', 'California'), ['20270305T190000', 'America/Los_Angeles']);
  assert.deepEqual(link('2027-07-05T23:00:00Z', 'CA'), ['20270705T190000', 'America/Los_Angeles']);
  assert.deepEqual(link('2027-07-05T23:00:00Z', 'New South Wales'), ['20270705T190000', 'Australia/Sydney']);
  assert.deepEqual(link('2027-07-05T23:00:00Z', undefined, 51.5, -0.1), ['20270705T190000', undefined]);
});

test('towns across the line in split states get their own zone', () => {
  const zone = (state: string, latitude?: number, longitude?: number) => venueTimeZone({ state, latitude, longitude });
  assert.equal(zone('Tennessee', 36.16, -86.78), 'America/Chicago'); // Nashville
  assert.equal(zone('Tennessee', 35.05, -85.31), 'America/New_York'); // Chattanooga
  assert.equal(zone('TX', 31.76, -106.49), 'America/Denver'); // El Paso
  assert.equal(zone('Florida', 30.42, -87.22), 'America/Chicago'); // Pensacola
  assert.equal(zone('Indiana', 39.77, -86.16), 'America/New_York'); // Indianapolis
  assert.equal(zone('Indiana', 37.97, -87.57), 'America/Chicago'); // Evansville
  assert.equal(zone('Kentucky', 38.25, -85.76), 'America/New_York'); // Louisville
  assert.equal(zone('Texas'), 'America/Chicago'); // no position
  assert.equal(zone('Bavaria'), null);
});

test('a show stored as midnight has no known time, so it is all day', () => {
  const r = buildGoogleCalendarUrl({ id: 'x', eventDate: '2027-07-05T04:00:00Z', venueState: 'CA', siteUrl: SITE })!;
  assert.deepEqual([r.allDay, r.dates, r.ctz], [true, '20270705/20270706', undefined]);
});
