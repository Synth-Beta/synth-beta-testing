import { showYmd } from '@synth/shared';

export function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayLocalYmd(now = new Date()): string {
  return toLocalYmd(now);
}

/** Midnight at the start of the viewer's day, for `event_date` queries. */
export function localStartOfTodayIso(now = new Date()): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
}

/** Local calendar yyyy-mm-dd for an event row `event_date` value. */
export function eventDateToLocalYmd(raw: unknown): string | null {
  return showYmd(raw) || null;
}

/**
 * Upcoming home-feed gate: today or later in the user's local calendar.
 * Date-only Postgres strings (YYYY-MM-DD) compare literally (no UTC off-by-one).
 */
export function isEventUpcomingLocalDay(raw: unknown, now = new Date()): boolean {
  const ymd = eventDateToLocalYmd(raw);
  if (!ymd) return true;
  return ymd >= todayLocalYmd(now);
}

/** Stricter gate for feeds — excludes past and rows without a parseable date. */
export function isEventUpcomingForFeed(raw: unknown, now = new Date()): boolean {
  const ymd = eventDateToLocalYmd(raw);
  if (!ymd) return false;
  return ymd >= todayLocalYmd(now);
}
