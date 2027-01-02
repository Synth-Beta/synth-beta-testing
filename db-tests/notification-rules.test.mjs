// New-show notifications name the ticket's day, and a blocked person in a group chat cannot
// take your notification for that chat away.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from './harness.mjs';

const MIGRATION = '20261230120000_notification_dates_and_blocked_group_chats.sql';
const sql = fs.readFileSync(new URL(`../supabase/migrations/${MIGRATION}`, import.meta.url), 'utf8');
const BLOCKING = ['20261223150000_friend_rows_start_pending.sql', '20261223150050_mutual_friend_request_accepts.sql', '20261223150100_user_blocking.sql'];
const id = (suffix) => `00000000-0000-4000-8000-0000000000${suffix}`;
const [ME, SAM, BAD, ARTIST, VENUE, CHAT] = ['0a', '0b', '0c', 'a1', 'b1', 'c1'].map(id);

// 8 PM on July 4 in New York is already July 5 in UTC. Next year, so it stays an upcoming show.
const YEAR = new Date().getFullYear() + 1;
const EVENING = `${YEAR}-07-05T00:00:00Z`;

let live; // blocking not installed
let db; // blocking installed
before(async () => {
  [live, db] = await Promise.all([openDb(), openDb(BLOCKING)]);
  for (const d of [live, db]) {
    await d.exec('set session_replication_role = replica');
    for (const [user, name] of [[ME, 'me'], [SAM, 'sam'], [BAD, 'bad']]) {
      await d.exec(`insert into auth.users(id) values ('${user}'); insert into public.users(user_id, name, username) values ('${user}', '${name}', '${name}_x');`);
    }
    await d.exec(`
      insert into public.artists(id, name, identifier) values ('${ARTIST}', 'Big Thief', 'big');
      insert into public.venues(id, name, identifier) values ('${VENUE}', 'Brooklyn Steel', 'steel');
      insert into public.artist_follows(user_id, artist_id) values ('${ME}', '${ARTIST}');
      insert into public.user_venue_relationships(user_id, venue_id) values ('${ME}', '${VENUE}');
      insert into public.entities(id, entity_type, entity_uuid) values ('${id('d1')}', 'artist', '${ARTIST}');
      insert into public.bucket_list(user_id, entity_id, entity_name) values ('${ME}', '${id('d1')}', 'Big Thief');
      insert into public.chats(id, chat_name, is_group_chat) values ('${CHAT}', 'Road trip', true);
      insert into public.chat_participants(chat_id, user_id) values ('${CHAT}', '${ME}'), ('${CHAT}', '${SAM}'), ('${CHAT}', '${BAD}');`);
    await d.exec('set session_replication_role = origin');
  }
});

const rows = async (d, where) => (await d.query(`select type, title, message, actor_user_id, data from public.notifications where user_id = '${ME}' and ${where} order by type`)).rows;
let n = 0;
const announce = async (d) => {
  await d.exec('delete from public.notifications; delete from public.events');
  n += 1;
  await d.exec(`insert into public.events(id, title, event_date, artist_id, venue_id) values ('${id(`e${n}`)}', 'Show ${n}', '${EVENING}', '${ARTIST}', '${VENUE}')`);
  return rows(d, "type like '%new_event'");
};
const say = (d, sender) => d.exec(`insert into public.messages(chat_id, sender_id, content, message_type) values ('${CHAT}', '${sender}', 'x', 'text')`);
const body = async (d, fn) => (await d.query(`select pg_get_functiondef('public.${fn}'::regproc) f`)).rows[0].f;

test('an 8 PM show is announced for its own day, not the next one', async () => {
  const old = await announce(live);
  assert.deepEqual(old.map((r) => r.type), ['artist_new_event', 'bucket_list_new_event', 'venue_new_event']);
  for (const r of old) assert.match(r.message, new RegExp(`Jul 05, ${YEAR}`), 'before: the day after');
  await live.exec(sql);
  const now = await announce(live);
  assert.equal(now.length, 3);
  for (const r of now) assert.match(r.message, new RegExp(`Jul 04, ${YEAR}`), r.type);
});

test('without blocking installed, chat notifications are left as they were', async () => {
  assert.doesNotMatch(await body(live, 'notify_chat_message_v2'), /is_blocked_pair/);
  await say(live, SAM);
  assert.equal((await rows(live, "type = 'chat_message'")).length, 1);
});

test('a blocked person in a group chat cannot hide what others wrote', async () => {
  await db.exec(`insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${ME}', '${BAD}')`);
  await say(db, SAM);
  await say(db, BAD);
  assert.equal((await rows(db, "type = 'chat_message'"))[0].actor_user_id, BAD, 'before: taken over, so the blocking rule hides it');

  await db.exec(sql);
  await db.exec('delete from public.notifications');
  await say(db, SAM);
  await say(db, BAD);
  const [mine, ...more] = await rows(db, "type = 'chat_message'");
  assert.equal(more.length, 0);
  assert.equal(mine.actor_user_id, SAM);
  assert.equal(mine.data.unread_count, 1);

  await say(db, SAM);
  assert.equal((await rows(db, "type = 'chat_message'"))[0].data.unread_count, 2);
});

test('running it twice changes nothing more', async () => {
  const all = async () => Promise.all(['notify_artist_followers_new_event', 'notify_venue_followers_new_event', 'notify_bucket_list_new_event', 'notify_chat_message_v2'].map((f) => body(db, f)));
  const once = await all();
  await db.exec(sql);
  assert.deepEqual(await all(), once);
});
