// Home keeps tonight's shows after they start.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from './harness.mjs';

const MIGRATION = '20261228120000_home_keeps_tonights_shows.sql';
const sql = fs.readFileSync(new URL(`../supabase/migrations/${MIGRATION}`, import.meta.url), 'utf8');
const id = (suffix) => `00000000-0000-4000-8000-0000000000${suffix}`;
const ME = id('0a');
const shows = { started1h: '-1 hour', started3h: '-3 hours', started5h: '-5 hours', yesterday: '-1 day', tomorrow: '1 day' };

let db;
before(async () => {
  db = await openDb();
  await db.exec('set session_replication_role = replica');
  await db.exec(`insert into auth.users(id) values ('${ME}'); insert into public.users(user_id, name, username) values ('${ME}', 'ann', 'ann_x');`);
  let n = 10;
  for (const [title, when] of Object.entries(shows)) {
    n += 1;
    await db.exec(`
      insert into public.artists(id, name, identifier) values ('${id(`a${n}`.slice(-2))}', 'Artist ${title}', 'a${n}');
      insert into public.events(id, title, event_date, artist_id, latitude, longitude, venue_city, venue_state, genres)
        values ('${id(`e${n}`.slice(-2))}', '${title}', now() + interval '${when}', '${id(`a${n}`.slice(-2))}', 38.9, -77.03, 'Washington', 'DC', array['rock']);`);
  }
  await db.exec('set session_replication_role = origin');
});

const home = async () => {
  const { rows } = await db.query(
    `select e.title from public.get_personalized_feed_v5('${ME}'::uuid, null, 100, 0, 38.9, -77.03, 50, false, null, null, 90) f join public.events e on e.id = f.id`);
  return [...new Set(rows.map((r) => r.title))].sort();
};

test('a show stays on Home for 4 hours after it starts', async () => {
  assert.deepEqual(await home(), ['tomorrow'], 'before: gone the minute it starts');
  await db.exec(sql);
  assert.deepEqual(await home(), ['started1h', 'started3h', 'tomorrow']);
});

test('running it twice changes nothing more', async () => {
  const def = async () => (await db.query(`select pg_get_functiondef('public.get_personalized_feed_v5'::regproc) d`)).rows[0].d;
  const once = await def();
  await db.exec(sql);
  assert.equal(await def(), once);
});
