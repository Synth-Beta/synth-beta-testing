// Run: node scripts/test-sync-helpers.mjs
import assert from 'node:assert/strict';
import { eventNeedsSync, mergeExternalIdentifiers, sameValue, syncWindowStart, waitForSnapshot } from './sync-helpers.mjs';

// --- mergeExternalIdentifiers -------------------------------------------------
const spotify = { source: 'spotify', identifier: ['6I0liQbFH687PhtMjQ4WMK'] };
const jb = { source: 'jambase', identifier: ['123'] };
assert.deepEqual(mergeExternalIdentifiers([jb, spotify], [jb]), [jb, spotify], 'keeps a link JamBase did not send');
assert.deepEqual(mergeExternalIdentifiers([spotify], [{ source: 'spotify', identifier: ['x'] }]), [{ source: 'spotify', identifier: ['x'] }], 'JamBase wins for sources it sends');
assert.equal(mergeExternalIdentifiers([spotify], null), undefined, 'nothing sent: leave the column alone');
assert.deepEqual(mergeExternalIdentifiers(null, [jb]), [jb]);

// --- sameValue --------------------------------------------------------------
assert.equal(sameValue('Union Stage', 'Union Stage'), true);
assert.equal(sameValue('Union Stage', 'Union Stage DC'), false);
assert.equal(sameValue(null, undefined), true, 'null and undefined are the same absence');
assert.equal(sameValue(null, ''), false, 'empty string is a real value, not absence');
assert.equal(sameValue(['rock', 'indie'], ['rock', 'indie']), true);
assert.equal(sameValue(['rock', 'indie'], ['indie', 'rock']), false, 'order matters; merge preserves it');
assert.equal(sameValue(['rock'], ['rock', 'indie']), false, 'a newly merged genre is a real change');
assert.equal(sameValue(1, '1'), false, 'type change counts as a change (errs toward writing)');
assert.equal(sameValue(false, null), false);

// --- the guard the sync actually applies ------------------------------------
// Mirrors upsertArtists3NF: write only if some field differs from the stored row.
const hasRealChange = (existing, update) =>
  Object.keys(update).some((k) => !sameValue(existing?.[k], update[k]));

const stored = { id: 'a1', name: 'Phish', image_url: null, genres: ['rock'] };

assert.equal(
  hasRealChange(stored, { name: 'Phish', image_url: null, genres: ['rock'] }),
  false,
  'identical payload must not write — this is the whole point of the change'
);
assert.equal(
  hasRealChange(stored, { name: 'Phish', image_url: 'https://x/y.jpg', genres: ['rock'] }),
  true,
  'a newly arrived image must still write'
);
assert.equal(
  hasRealChange(stored, { name: 'Phish', genres: ['rock', 'jam'] }),
  true,
  'a merged genre must still write'
);
assert.equal(
  hasRealChange(undefined, { name: 'Phish' }),
  true,
  'no stored row yet means write'
);

console.log('ok — sync-helpers');

// --- stripServerOwned / isUnchanged -----------------------------------------
// Regression: extractVenueData / extractArtistData put a fresh last_synced_at in
// every payload, plus hardcoded num_upcoming_events: 0 and verified: false.
// Without stripping, the guard never fires AND the write clobbers server state.
import { stripServerOwned, isUnchanged } from './sync-helpers.mjs';

const jambasePayload = {
  name: 'The Fillmore',
  city: 'San Francisco',
  latitude: 37.7841,
  last_synced_at: '2026-08-31T23:07:21.738Z', // fresh on every extract
  num_upcoming_events: 0,                     // trigger-maintained in the DB
  verified: false,                            // admin-set in the DB
  typical_genres: null,                       // aggregated in the DB
  identifier: 'jambase:12345',                // rewritten by the DB trigger
};

const storedVenue = {
  name: 'The Fillmore',
  city: 'San Francisco',
  latitude: 37.7841,
  last_synced_at: '2026-08-30T04:00:00.000Z',
  num_upcoming_events: 47,
  verified: true,
  typical_genres: ['rock', 'indie'],
  identifier: 'the_fillmore',
};

const stripped = stripServerOwned(jambasePayload);
for (const k of ['last_synced_at', 'num_upcoming_events', 'verified', 'typical_genres', 'identifier']) {
  assert.equal(k in stripped, false, `${k} must not reach the UPDATE`);
}
assert.deepEqual(stripped, { name: 'The Fillmore', city: 'San Francisco', latitude: 37.7841 });

assert.equal(
  isUnchanged(storedVenue, jambasePayload),
  false,
  'unstripped payload always looks changed — this was the bug'
);
assert.equal(
  isUnchanged(storedVenue, stripped),
  true,
  'stripped payload matching stored data must skip the write'
);
assert.equal(
  isUnchanged(storedVenue, stripServerOwned({ ...jambasePayload, city: 'Oakland' })),
  false,
  'a real field change must still write'
);
assert.equal(isUnchanged(undefined, stripped), false, 'no stored row means write');

// --- which shows a sync writes ------------------------------------------------
assert.equal(syncWindowStart('2026-12-30T19:26:28+00:00'), '2026-12-23T19:26:28.000Z', 'reads a week back');
assert.equal(syncWindowStart('2026-12-30T19:26:28Z', '2026-12-11T18:06:55Z'), '2026-12-11T18:06:55.000Z', 'reaches a page that failed earlier');
assert.equal(syncWindowStart('2026-12-30T19:26:28Z', '2026-12-29T00:00:00Z'), '2026-12-23T19:26:28.000Z', 'a recent failure never shortens the week');

const show = { dateModified: '2026-12-20T10:00:00Z', startDate: '2027-01-08T18:00:00' };
const storedShow = { last_modified_at: '2026-12-20T10:00:00+00:00', event_date: '2027-01-08T23:00:00+00:00' };
assert.equal(eventNeedsSync(show, storedShow), false, 'already right: skip');
assert.equal(eventNeedsSync(show, undefined), true, 'missing');
assert.equal(eventNeedsSync(show, { ...storedShow, last_modified_at: '2026-12-19T10:00:00Z' }), true, 'older than JamBase');
assert.equal(eventNeedsSync(show, { ...storedShow, last_modified_at: null }), true, 'unknown age');
assert.equal(eventNeedsSync(show, { ...storedShow, event_date: '2027-01-08T18:00:00Z' }), true, 'saved five hours early');

const snapshots = ['2026-12-29T00:00:00Z', null, '2026-12-30T19:30:00Z'];
const snapshotDb = { rpc: async () => ({ data: { refreshed_at: snapshots.shift() } }) };
assert.equal(await waitForSnapshot(snapshotDb, '2026-12-30T19:00:00Z', { tries: 3, delayMs: 0 }), true);
assert.equal(await waitForSnapshot({ rpc: async () => ({ data: null }) }, '2026-12-30T19:00:00Z', { tries: 2, delayMs: 0 }), false);

console.log('ok — stripServerOwned / isUnchanged');
