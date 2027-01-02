/**
 * Small pure helpers shared by the JamBase sync scripts.
 *
 * Lives in its own module because sync-jambase-incremental-3nf.mjs calls main()
 * at the top level — importing that file would kick off a real sync run, so
 * nothing testable can live in it.
 */

/**
 * True when `next` would write nothing new over `current`.
 *
 * Used to skip no-op UPDATEs. The sync re-sees the same artists and venues on
 * every page of every run, and writing a row that did not change still costs a
 * new heap tuple, a rewrite of every index on the table, a WAL record, and a
 * dead tuple for autovacuum. Null and undefined are treated as the same absence
 * so a missing column never reads as a change.
 */
export function sameValue(current, next) {
  return JSON.stringify(current ?? null) === JSON.stringify(next ?? null);
}

/**
 * Fields that extractArtistData / extractVenueData always put in the payload but
 * that must NOT be written on an UPDATE. They are correct as defaults on INSERT
 * and wrong on every update after that:
 *
 *   last_synced_at       a fresh `new Date()` on every extract. Comparing it makes
 *                        every row look changed, so it defeats the no-op guard
 *                        outright. The update sets it explicitly anyway.
 *   num_upcoming_events  hardcoded 0 in the payload, but maintained in the database
 *                        by update_artist_upcoming_events_count /
 *                        update_venue_upcoming_events_count. Writing it zeroes a
 *                        counter the triggers then have to rebuild.
 *   verified             hardcoded false in the payload. Nothing recomputes this,
 *                        so writing it silently un-verifies anything an admin
 *                        verified by hand.
 *   typical_genres       hardcoded null in the venue payload; aggregated elsewhere.
 *   identifier           rewritten by the standardize_venue_name trigger from
 *                        `name`, so the raw "jambase:1234" here never matches what
 *                        is stored and never survives a write.
 */
export const SERVER_OWNED_FIELDS = [
  'last_synced_at',
  'num_upcoming_events',
  'verified',
  'typical_genres',
  'identifier',
];

/** Returns a copy of `payload` without the fields the server owns. */
export function stripServerOwned(payload) {
  const out = { ...payload };
  for (const key of SERVER_OWNED_FIELDS) delete out[key];
  return out;
}

/**
 * JamBase's external identifiers for an artist, plus any stored entry from a source
 * JamBase didn't send (e.g. Spotify ids added by backend/spotify-artist-linker.js).
 * Replacing the list outright wiped those links on every sync that touched the artist.
 * Returns undefined when JamBase sent none, so the caller leaves the column alone.
 */
export function mergeExternalIdentifiers(existing, incoming) {
  if (!Array.isArray(incoming)) return undefined;
  const sent = new Set(incoming.map((e) => e?.source));
  const kept = Array.isArray(existing) ? existing.filter((e) => !sent.has(e?.source)) : [];
  return [...incoming, ...kept];
}

/**
 * True when every field in `payload` already matches `existing` — i.e. an UPDATE
 * would be a no-op. `existing` being absent means "no stored row", so write.
 */
export function isUnchanged(existing, payload) {
  if (!existing) return false;
  return Object.keys(payload).every((key) => sameValue(existing[key], payload[key]));
}

const SHOW_TIME_ZONE = 'America/New_York';
const showTimeParts = new Intl.DateTimeFormat('en-US', {
  timeZone: SHOW_TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/**
 * JamBase sends show times as the venue's wall clock with no zone ("2027-03-05T19:00:00").
 * `new Date()` reads that in the zone of whatever machine runs the sync, so moving the sync
 * from a laptop to GitHub (UTC) stored every show five hours early.
 *
 * Every show is stored as that wall clock in Eastern time, wherever the venue is. The apps
 * read it back the same way (packages/synth-shared/src/showDate.ts): change both or neither.
 */
export function showTimeToIso(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const local = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/);
  if (!local) {
    const exact = new Date(text);
    return Number.isNaN(exact.getTime()) ? null : exact.toISOString();
  }
  const [y, mo, d, h, mi, s] = local.slice(1).map((n) => Number(n ?? 0));
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const offsetAt = (t) => {
    const p = Object.fromEntries(showTimeParts.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
  };
  // Second pass settles times close to a clock change.
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess)).toISOString();
}

const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Where an incremental sync starts reading JamBase changes. JamBase pages are sorted by show date,
 * so shows added while a run is going, or left unread when one dies, are older than the newest
 * change we stored. Going back a week picks them up.
 */
export function syncWindowStart(latestModifiedAt, oldestFailedFrom = null) {
  const start = Date.parse(latestModifiedAt) - LOOKBACK_MS;
  return new Date(oldestFailedFrom ? Math.min(start, Date.parse(oldestFailedFrom)) : start).toISOString();
}

/** True when our stored row is missing, older than JamBase's, or has a different start time. */
export function eventNeedsSync(jambaseEvent, stored) {
  if (!stored) return true;
  if (!(Date.parse(stored.last_modified_at) >= Date.parse(jambaseEvent.dateModified))) return true;
  const start = showTimeToIso(jambaseEvent.startDate);
  return start !== null && Date.parse(start) !== Date.parse(stored.event_date);
}

/** Wait for the stored report to be rebuilt after `since`. False if it is still old after the timeout. */
export async function waitForSnapshot(db, since, { tries = 30, delayMs = 20_000 } = {}) {
  for (let i = 0; i < tries; i++) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const { data } = await db.rpc('admin_event_ingest_snapshot');
    if (Date.parse(data?.refreshed_at) > Date.parse(since)) return true;
  }
  return false;
}
