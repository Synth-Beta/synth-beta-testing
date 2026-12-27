import type { SynthSupabaseClient } from './supabaseClientType';

/**
 * PostgREST truncates every response on this project at 1000 rows, and get_calendar_events
 * gets slower the more it is asked for (3.1s timeout at 10000 vs 0.39s at 1000).
 */
export const CALENDAR_PAGE_ROWS = 1000;
/** Safety stop: 6,000 shows is far beyond a month in any metro. */
const MAX_CALENDAR_PAGES = 6;

export interface CalendarRowsQuery {
  latitude?: number | null;
  longitude?: number | null;
  radiusMiles?: number;
  /** ISO start of the window. */
  minDate: string;
  /** ISO end of the window. Without it, a single page is fetched. */
  until?: string;
  limit?: number;
}

/**
 * Shows near a place for a date window, oldest first, paging until the window is covered.
 * On failure returns the pages already loaded along with the error.
 */
export async function fetchCalendarRows(
  client: SynthSupabaseClient,
  { latitude, longitude, radiusMiles = 30, minDate, until, limit = CALENDAR_PAGE_ROWS }: CalendarRowsQuery
): Promise<{ rows: Record<string, unknown>[]; error: { message?: string } | null }> {
  const hasCoords = Number.isFinite(latitude ?? NaN) && Number.isFinite(longitude ?? NaN);
  const pageRows = Math.min(limit, CALENDAR_PAGE_ROWS);
  const out: Record<string, unknown>[] = [];
  const seen = new Set<unknown>();
  let cursor = minDate;

  for (let page = 0; page < MAX_CALENDAR_PAGES; page++) {
    // All 8 params, so PostgREST resolves the right overload.
    const { data, error } = await client.rpc('get_calendar_events', {
      p_latitude: hasCoords ? latitude : null,
      p_longitude: hasCoords ? longitude : null,
      p_radius_miles: hasCoords ? radiusMiles : null,
      p_min_date: cursor,
      p_genres: null,
      p_limit: pageRows,
      p_umbrella_slug: null,
      p_max_depth: 5,
    });
    if (error) return { rows: out, error };

    const rows = (data ?? []) as Record<string, unknown>[];
    for (const row of rows) {
      // Pages overlap on the cursor date, so the same event can arrive twice.
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push(row);
    }

    // A short page means the events ran out. Without a location there are 120k+ upcoming
    // events nationwide, and six pages bought five days of a month: not worth paging.
    if (!until || !hasCoords || rows.length < pageRows) break;
    // Compare instants, not strings: the RPC returns `+00:00`, toISOString() gives `Z`.
    const lastDate = String(rows[rows.length - 1]?.event_date ?? '');
    const lastMs = Date.parse(lastDate);
    // Stop when the window is covered, or one instant filled a whole page (no progress possible).
    if (!Number.isFinite(lastMs) || lastMs >= Date.parse(until) || lastMs <= Date.parse(cursor)) break;
    cursor = lastDate;
  }
  return { rows: out, error: null };
}
