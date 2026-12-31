// A group chat with someone you blocked: their messages must not hide your alert for everyone else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, as, scratch } from './harness.mjs';

const BLOCKING = '20261223150100_user_blocking.sql';
const FIX = '20261231120000_group_chat_alert_survives_a_blocked_sender.sql';
const id = (suffix) => `00000000-0000-4000-8000-0000000000${suffix}`;
const [ME, FRIEND, BLOCKED, CHAT] = [id('0a'), id('0b'), id('0c'), id('c1')];

async function seeded(migrations) {
  const db = await openDb(migrations);
  await db.exec('set session_replication_role = replica');
  for (const [user, name] of [[ME, 'ann'], [FRIEND, 'bob'], [BLOCKED, 'cat']]) {
    await db.exec(`insert into auth.users(id) values ('${user}');
      insert into public.users(user_id, name, username) values ('${user}', '${name}', '${name}_x');`);
  }
  await db.exec(`
    insert into public.chats(id, chat_name, is_group_chat) values ('${CHAT}', 'Crew', true);
    insert into public.chat_participants(chat_id, user_id) values ('${CHAT}', '${ME}'), ('${CHAT}', '${FRIEND}'), ('${CHAT}', '${BLOCKED}');
    insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${ME}', '${BLOCKED}');
    set session_replication_role = origin;`);
  return db;
}
const say = (db, who) => db.query(
  `insert into public.messages(chat_id, sender_id, content, message_type) values ('${CHAT}', '${who}', 'x', 'text')`);
const alerts = (db, who) => as(db, who, `select title, message, actor_user_id from public.notifications where type = 'chat_message'`);

test('a message from someone you blocked leaves your group alert alone', async () => {
  const db = await seeded([BLOCKING, FIX]);
  await scratch(db, async () => {
    await say(db, FRIEND);
    await say(db, BLOCKED);
    assert.deepEqual(await alerts(db, ME), [{ title: 'bob in Crew', message: 'Sent you a message', actor_user_id: FRIEND }]);
    await say(db, FRIEND);
    assert.deepEqual((await alerts(db, ME)).map((n) => n.message), ['2 new messages']);
    // Nobody is blocked for the friend, so they still hear from the blocked person.
    assert.deepEqual((await alerts(db, FRIEND)).map((n) => n.title), ['cat in Crew']);
  });
  await scratch(db, async () => {
    await say(db, BLOCKED);
    assert.deepEqual(await alerts(db, ME), []);
  });
});

test('before the migration that message hides the alert', async () => {
  // Shows the problem is real; empty this test once live-schema.sql is refreshed.
  const db = await seeded([BLOCKING]);
  await scratch(db, async () => {
    await say(db, FRIEND);
    await say(db, BLOCKED);
    assert.deepEqual(await alerts(db, ME), []);
  });
});

test('it refuses to run before the blocking rules, which it needs', async () => {
  await assert.rejects(openDb([FIX]), /Run 20261223150100_user_blocking.sql first/);
});
