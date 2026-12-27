// The same artist at the same venue on two nights: two reviews. The same night twice: refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, as, scratch } from './harness.mjs';

const ME = '00000000-0000-4000-8000-00000000000a';
const ARTIST = '00000000-0000-4000-8000-0000000000a1';
const VENUE = '00000000-0000-4000-8000-0000000000b1';
const post = (db, day) => as(db, ME, `
  insert into public.reviews(user_id, artist_id, venue_id, "Event_date", rating, is_public, is_draft, review_text, artist_performance_rating)
  values ('${ME}', '${ARTIST}', '${VENUE}', '${day}', 4, true, false, 'night of ${day}', 4) returning id`);

async function seeded(migrations) {
  const db = await openDb(migrations);
  await db.exec(`set session_replication_role = replica;
    insert into auth.users(id) values ('${ME}');
    insert into public.users(user_id, name, username) values ('${ME}', 'Ann', 'ann_x');
    insert into public.artists(id, name, identifier) values ('${ARTIST}', 'Band', 'jambase:1');
    insert into public.venues(id, name, identifier) values ('${VENUE}', 'Hall', 'jambase:2');
    set session_replication_role = origin;`);
  return db;
}

test('two nights at the same venue can both be reviewed', async () => {
  const db = await seeded(['20261227130000_review_each_night.sql']);
  await scratch(db, async () => {
    assert.equal((await post(db, '2026-05-01')).length, 1);
    const second = await post(db, '2026-05-02');
    assert.ok(!second.denied, second.denied);
    assert.match((await post(db, '2026-05-02')).denied ?? '', /reviews_one_per_artist_venue_night/);
  });
});

test('before the migration the second night is refused, not merged', async () => {
  const db = await seeded([]);
  await scratch(db, async () => {
    assert.equal((await post(db, '2026-05-01')).length, 1);
    // The apps rely on this being a unique violation; empty this test once live-schema.sql is refreshed.
    assert.match((await post(db, '2026-05-02')).denied ?? '', /reviews_user_id_artist_or_custom_venue_id_unique/);
  });
});
