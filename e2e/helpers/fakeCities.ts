import { inDays, uuid, type Source } from './fakeBackend';

// A ranked feed that depends on the city being browsed, so a test can tell whose shows are on screen.
const CITIES = [
  { id: 'c1', normalized_name: 'Washington', state: 'DC', country: 'US', center_latitude: 38.9, center_longitude: -77.04, event_count: 50, aliases: [] },
  { id: 'c2', normalized_name: 'Chicago', state: 'IL', country: 'US', center_latitude: 41.88, center_longitude: -87.63, event_count: 50, aliases: [] },
  { id: 'c3', normalized_name: 'Seattle', state: 'WA', country: 'US', center_latitude: 47.6, center_longitude: -122.33, event_count: 50, aliases: [] },
];
export type CityName = 'Washington' | 'Chicago' | 'Seattle';
export type CityState = { total: number; down: Partial<Record<CityName, boolean>>; slowMs: Partial<Record<CityName, number>>; moreDown?: boolean; fail: () => unknown };

const cityOf = (lat: number | null) => CITIES.find((c) => lat != null && Math.abs(c.center_latitude - lat) < 0.5);

export function cityRpcs(state: CityState): Record<string, Source> {
  const feed: Source = async ({ body }) => {
    const city = cityOf(body.p_city_lat);
    const name = (city?.normalized_name ?? 'Anywhere') as CityName;
    if (state.slowMs[name]) await new Promise((r) => setTimeout(r, state.slowMs[name]));
    if (state.down[name] || (state.moreDown && body.p_offset > 0)) return state.fail();
    const base = (city ? CITIES.indexOf(city) + 1 : 9) * 1000;
    return Array.from({ length: state.total }, (_, i) => ({
      section: 'trending', id: uuid(base + i + 1), score: 1, context: { event_type: 'trending', total_interest_count: 0 },
      payload: { id: uuid(base + i + 1), title: `${name} Show ${i + 1}`, artist_name: `${name} Artist ${i + 1}`, artist_id: uuid(100_000 + base + i), venue_name: 'The Hall', venue_id: null, venue_city: name, venue_state: city?.state, event_date: inDays(2 + (i % 50)) },
    })).slice(body.p_offset, body.p_offset + body.p_limit);
  };
  return {
    get_or_refresh_feed_v5_cached: feed,
    get_personalized_feed_v5: feed,
    search_city_centers: ({ body }) => CITIES.filter((c) => c.normalized_name.toLowerCase().startsWith(String(body.query).toLowerCase())),
  };
}
