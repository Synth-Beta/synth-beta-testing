// Show reminders arrive on the right day: 7 days before, the day before, and the morning after.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from './harness.mjs';

const sql = fs.readFileSync(new URL('../supabase/migrations/20261229120000_reminders_by_calendar_day.sql', import.meta.url), 'utf8');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = id(1);
const days = [-3, -2, -1, 0, 1, 2, 6, 7, 8];
// Midnight is how a show with no listed time is stored.
const times = ['20:00', '00:00'];

let db;
before(async () => {
  db = await openDb();
  await db.exec('set session_replication_role = replica');
  await db.exec(`insert into auth.users(id) values ('${ME}'); insert into public.users(user_id, name, username) values ('${ME}', 'ann', 'ann_x');`);
  let n = 100;
  for (const day of days) {
    for (const time of times) {
      n += 1;
      await db.exec(`
        insert into public.events(id, title, event_date, venue_city, venue_state) values ('${id(n)}', '${day} ${time}',
          ((now() at time zone 'America/New_York')::date + ${day} + time '${time}') at time zone 'America/New_York', 'Washington', 'DC');
        insert into public.user_event_relationships(user_id, event_id, relationship_type) values ('${ME}', '${id(n)}', 'interested');`);
    }
  }
  await db.exec('set session_replication_role = origin');
  await db.exec(sql);
});

const sent = async () => {
  await db.query('select * from public.send_event_reminders()');
  const { rows } = await db.query(`select type, data->>'event_title' as show, message from public.notifications where user_id = '${ME}'`);
  return rows;
};
const showsFor = (rows, type) => rows.filter((r) => r.type === type).map((r) => r.show).sort();

test('each reminder goes by the day on the ticket, with or without a listed time', async () => {
  const rows = await sent();
  assert.deepEqual(showsFor(rows, 'event_reminder_1_week'), ['7 00:00', '7 20:00']);
  assert.deepEqual(showsFor(rows, 'event_reminder_1_day'), ['1 00:00', '1 20:00']);
  assert.deepEqual(showsFor(rows, 'event_reminder_day_after'), ['-1 00:00', '-1 20:00', '-2 00:00', '-2 20:00']);
  const lastNight = rows.filter((r) => r.message.includes('last night')).map((r) => r.show).sort();
  assert.deepEqual(lastNight, ['-1 00:00', '-1 20:00'], 'only yesterday is "last night"');
});

test('running again, or running the SQL twice, sends nothing twice', async () => {
  const first = (await sent()).length;
  await db.exec(sql);
  assert.equal((await sent()).length, first);
});
