// Reviews saved on the UTC day move back to the show's own night. Nothing else moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from './harness.mjs';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sql = fs.readFileSync(new URL('../supabase/migrations/20261228130000_reviews_on_the_right_night.sql', import.meta.url), 'utf8');

test('only reviews that are provably one day late move, and running it twice changes nothing more', async () => {
  const db = await openDb(['20261227130000_review_each_night.sql']);
  const [ME, YOU] = [id(1), id(2)];
  const [BAND, RUN, HALL] = [id(11), id(12), id(21)];
  const review = (n, user, artist, day, draft = false) =>
    `insert into public.reviews(id, user_id, artist_id, venue_id, "Event_date", rating, is_draft, updated_at)
     values ('${id(n)}', '${user}', '${artist}', '${HALL}', '${day}', ${draft ? 'null' : 4}, ${draft}, '2026-06-01');`;
  await db.exec(`set session_replication_role = replica;
    insert into auth.users(id) values ('${ME}'), ('${YOU}');
    insert into public.artists(id, name, identifier) values ('${BAND}', 'Band', 'jambase:1'), ('${RUN}', 'Run', 'jambase:2');
    insert into public.venues(id, name, identifier) values ('${HALL}', 'Hall', 'jambase:3');
    insert into public.events(id, title, artist_id, venue_id, event_date) values
      ('${id(31)}', 'a', '${BAND}', '${HALL}', '2026-05-02T00:00:00Z'),
      ('${id(32)}', 'b', '${RUN}', '${HALL}', '2026-05-02T00:00:00Z'),
      ('${id(33)}', 'c', '${RUN}', '${HALL}', '2026-05-03T00:00:00Z'),
      ('${id(34)}', 'd', '${BAND}', '${HALL}', '2026-06-10T18:00:00Z');
    ${review(41, ME, BAND, '2026-05-02')}
    ${review(42, ME, RUN, '2026-05-02')}
    ${review(43, YOU, BAND, '2026-05-01')}
    ${review(44, YOU, BAND, '2026-05-02')}
    ${review(45, ME, BAND, '2026-06-10')}
    ${review(46, ME, BAND, '2026-08-01')}
    set session_replication_role = origin;`);
  const days = async () => Object.fromEntries((await db.query(
    `select right(id::text, 2) n, "Event_date"::text d, updated_at::date::text u from public.reviews order by id`)).rows.map((r) => [r.n, `${r.d} ${r.u}`]));
  const want = {
    41: '2026-05-01 2026-06-01', // 8 PM on May 1, saved as May 2: moved
    42: '2026-05-02 2026-06-01', // the band really played May 2 as well: could be that night
    43: '2026-05-01 2026-06-01', // already right
    44: '2026-05-02 2026-06-01', // the right night is taken by 43: both kept
    45: '2026-06-10 2026-06-01', // afternoon show, right day
    46: '2026-08-01 2026-06-01', // no show to compare with
  };
  const triggers = async () => (await db.query(
    `select tgname, tgenabled from pg_trigger where tgrelid = 'public.reviews'::regclass and not tgisinternal order by 1`)).rows;
  await db.exec('alter table public.reviews disable trigger trg_review_signals');
  const before = await triggers();
  // Like the Supabase SQL Editor: owns the tables but is not a superuser.
  const run = async () => {
    await db.exec('set role sql_editor');
    await db.exec(sql);
    await db.exec('reset role');
  };
  await db.exec(`create role sql_editor bypassrls;
    grant usage, create on schema public to sql_editor;
    grant select on public.events to sql_editor;
    alter table public.reviews owner to sql_editor;`);
  await run();
  assert.deepEqual(await days(), want);
  await run();
  assert.deepEqual(await days(), want);
  assert.deepEqual(await triggers(), before); // the ones that were on are on again, the off one is still off
});
