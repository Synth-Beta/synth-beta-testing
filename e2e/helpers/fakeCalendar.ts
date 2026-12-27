import { uuid, type Source } from './fakeBackend';

// Calendar shows for the web and mobile calendar specs. All in one month so a test never has to page.
/** The 20th of next month at `hour`: always upcoming, never at a month edge. */
export const targetDay = (hour = 20) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 20, hour);
};
export const calendarShow = (n: number, when: Date) => ({
  id: uuid(n), title: `Show ${n}`, artist_name: `Artist ${n}`, artist_id: uuid(1000 + n), venue_name: 'Black Cat', venue_id: uuid(2000),
  event_date: when.toISOString(), venue_city: 'Washington', venue_state: 'DC', genres: [], ticket_urls: [], event_media_url: null,
});
/** What the database returns: upcoming from p_min_date, oldest first, at most p_limit. */
export const calendarRpc = (shows: { event_date: string }[]): Source => ({ body }) =>
  [...shows].sort((a, b) => a.event_date.localeCompare(b.event_date)).filter((s) => s.event_date >= body.p_min_date).slice(0, body.p_limit);
export const savedShow = (n: number, when: Date) => ({
  event_id: uuid(n), relationship_type: 'going',
  events: { ...calendarShow(n, when), venues: { name: 'Black Cat' }, artists: { name: `Artist ${n}`, image_url: null } },
});
