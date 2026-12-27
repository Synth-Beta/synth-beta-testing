/**
 * Every show's `event_date` is the venue's wall clock stored as Eastern time, wherever the
 * venue is: a 7 PM show in Los Angeles is stored as 7 PM New York. The JamBase sync writes it
 * that way (showTimeToIso in scripts/sync-helpers.mjs): change both or neither.
 */
const SHOW_TIME_ZONE = 'America/New_York';

let parts: Intl.DateTimeFormat | null = null;

/**
 * A Date whose device-local day and time are the ones on the ticket, on any device.
 * For showing, grouping by day, or asking "has it started here"; not for saving to the
 * database. Null when missing or unreadable.
 */
export function showDate(raw: unknown): Date | null {
  const text = String(raw ?? '').trim();
  const day = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  const at = raw instanceof Date ? raw : new Date(text);
  if (!text || !Number.isFinite(at.getTime())) return null;
  parts ??= new Intl.DateTimeFormat('en-US', {
    timeZone: SHOW_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  });
  const p: Record<string, number> = {};
  for (const { type, value } of parts.formatToParts(at)) p[type] = Number(value);
  // Some engines write midnight as 24.
  return new Date(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
}

/** The show's calendar day as YYYY-MM-DD, or '' when there is none. */
export function showYmd(raw: unknown): string {
  const d = showDate(raw);
  if (!d) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
