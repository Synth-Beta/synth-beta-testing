// Every combination, against the real SQL: friend requests x blocking, RSVP, review visibility.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, as, scratch } from './harness.mjs';

// Not live yet. Once run in production, refresh live-schema.sql and empty this list.
const PENDING_MIGRATIONS = [
  '20261223150000_friend_rows_start_pending.sql',
  '20261223150050_mutual_friend_request_accepts.sql',
  '20261223150100_user_blocking.sql',
  '20261223150200_report_users_messages_comments.sql',
  '20261223160000_review_comments_follow_review_privacy.sql',
  '20261227120000_chat_access_rules.sql',
  '20261230120000_notification_dates_and_blocked_group_chats.sql',
];

const id = (suffix) => `00000000-0000-4000-8000-0000000000${suffix}`;
const A = id('0a');
const B = id('0b');
const C = id('0c');
const ADMIN = id('0d');
const EVENT = id('e1');
const other = (u) => (u === A ? B : A);

let db;
before(async () => {
  db = await openDb(process.env.DB_TESTS_LIVE_ONLY ? [] : PENDING_MIGRATIONS);
  await db.exec('set session_replication_role = replica');
  await db.exec(`insert into public.events(id, title, event_date) values ('${EVENT}', 'Show', now() + interval '9 days')`);
  for (const [user, name, type] of [[A, 'ann', 'user'], [B, 'bobmark', 'user'], [C, 'cat', 'user'], [ADMIN, 'admin', 'admin']]) {
    await db.exec(`
      insert into auth.users(id) values ('${user}');
      insert into public.users(user_id, name, username, account_type) values ('${user}', '${name}', '${name}_x', '${type}');
      insert into public.reviews("Event_date", event_id, user_id, rating, is_public, is_draft, review_text)
        values (now(), '${EVENT}', '${user}', 4, false, false, 'friends-only');
      insert into public.comments(user_id, comment_text) values ('${user}', 'c');
      insert into public.engagements(user_id, engagement_type) values ('${user}', 'like');
      insert into public.user_event_relationships(user_id, event_id, relationship_type) values ('${user}', '${EVENT}', 'going');`);
  }
  await db.exec('set session_replication_role = origin');
});

const hasBlocks = async () => (await db.query(`select to_regclass('public.user_blocks') is not null ok`)).rows[0].ok;
const sees = async (viewer, table, column, owner) => {
  const rows = await as(db, viewer, `select 1 from public.${table} where ${column} = '${owner}'`);
  assert.ok(!rows.denied, `${table}: ${rows.denied}`);
  return rows.length > 0;
};

// ---------- Friend requests x blocking ----------

// A state is the pair's two friend rows plus who blocks whom.
async function readState() {
  const { rows } = await db.query(`select user_id, status from public.user_relationships where relationship_type = 'friend'
    and user_id in ('${A}', '${B}') and related_user_id in ('${A}', '${B}')`);
  const status = (u) => rows.find((r) => r.user_id === u)?.status ?? '-';
  const blocks = (await hasBlocks()) ? (await db.query('select blocker_user_id b from public.user_blocks')).rows.map((r) => r.b) : [];
  return { [A]: status(A), [B]: status(B), blockA: blocks.includes(A), blockB: blocks.includes(B) };
}

async function writeState(s) {
  await db.exec('set local session_replication_role = replica');
  for (const u of [A, B]) {
    if (s[u] !== '-') {
      await db.exec(`insert into public.user_relationships(user_id, related_user_id, relationship_type, status) values ('${u}', '${other(u)}', 'friend', '${s[u]}')`);
    }
  }
  if (s.blockA) await db.exec(`insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${A}', '${B}')`);
  if (s.blockB) await db.exec(`insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${B}', '${A}')`);
  await db.exec('set local session_replication_role = origin');
}

const rowId = async (sender) => (await db.query(`select id from public.user_relationships where user_id = '${sender}' and related_user_id = '${other(sender)}' and relationship_type = 'friend'`)).rows[0]?.id ?? EVENT;

const ACTIONS = {
  request: (me) => `select public.create_friend_request('${other(me)}')`,
  accept: async (me) => `select public.accept_friend_request('${await rowId(other(me))}')`,
  acceptOwn: async (me) => `select public.accept_friend_request('${await rowId(me)}')`,
  decline: async (me) => `select public.decline_friend_request('${await rowId(other(me))}')`,
  cancel: async (me) => `select public.cancel_friend_request('${await rowId(me)}')`,
  unfriend: (me) => `select public.unfriend_user('${other(me)}')`,
  block: (me) => `select public.block_user('${other(me)}')`,
  unblock: (me) => `select public.unblock_user('${other(me)}')`,
  // Direct table writes. Share links use the first one; the rest are what an attacker would try.
  insertPending: (me) => `insert into public.user_relationships(user_id, related_user_id, relationship_type, status) values ('${me}', '${other(me)}', 'friend', 'pending')`,
  insertAccepted: (me) => `insert into public.user_relationships(user_id, related_user_id, relationship_type, status) values ('${me}', '${other(me)}', 'friend', 'accepted')`,
  updateAccepted: () => `update public.user_relationships set status = 'accepted' where relationship_type = 'friend'`,
};

const friends = (s) => s[A] === 'accepted' || s[B] === 'accepted';
const blocked = (s) => s.blockA || s.blockB;

test('friend requests and blocking: every reachable state and every action', async () => {
  const start = { [A]: '-', [B]: '-', blockA: false, blockB: false };
  const seen = new Map([[JSON.stringify(start), start]]);
  let steps = 0;
  for (const s of seen.values()) {
    for (const me of [A, B]) {
      for (const [name, sql] of Object.entries(ACTIONS)) {
        const { next, result } = await scratch(db, async () => {
          await writeState(s);
          const r = await as(db, me, await sql(me));
          return { result: r, next: await readState() };
        });
        steps++;
        const at = `${me === A ? 'A' : 'B'} ${name} from ${JSON.stringify(s)} gave ${JSON.stringify(next)} ${result.denied ?? ''}`;
        const mine = me === A ? 'blockA' : 'blockB';
        const theirs = me === A ? 'blockB' : 'blockA';

        if (friends(next) && !friends(s)) {
          assert.equal(s[other(me)], 'pending', `became friends without the other person asking: ${at}`);
        }
        if (blocked(next)) assert.ok(next[A] === '-' && next[B] === '-', `blocked pair still linked: ${at}`);
        assert.equal(next[theirs], s[theirs], `changed the other person's block: ${at}`);
        if (name === 'block') assert.equal(next[mine], true, at);
        else if (name === 'unblock') assert.equal(next[mine], false, at);
        else assert.equal(next[mine], s[mine], at);
        if (name === 'unfriend' || name === 'block') assert.ok(!friends(next), at);
        // Nobody gets stuck: with no block, no friendship and nothing pending from me, asking works.
        if (name === 'request' && !blocked(s) && !friends(s) && s[me] !== 'pending') {
          assert.ok(!result.denied && (friends(next) || next[me] === 'pending'), `could not ask: ${at}`);
        }
        if (name === 'accept' && !blocked(s) && s[other(me)] === 'pending') assert.ok(friends(next), `could not accept: ${at}`);

        if (!seen.has(JSON.stringify(next))) seen.set(JSON.stringify(next), next);
      }
    }
    // What each person can see in this state.
    await scratch(db, async () => {
      await writeState(s);
      for (const me of [A, B]) {
        const at = JSON.stringify(s);
        assert.equal(await sees(me, 'reviews', 'user_id', other(me)), friends(s) && !blocked(s), `friends-only review: ${at}`);
        for (const table of ['users', 'comments', 'engagements', 'user_event_relationships']) {
          assert.equal(await sees(me, table, 'user_id', other(me)), !blocked(s), `${table}: ${at}`);
        }
      }
    });
  }
  // Guards against the walk silently covering nothing.
  assert.ok(seen.size >= 15, `only ${seen.size} states reached`);
  console.log(`friend/block: ${seen.size} states, ${steps} actions checked`);
});

// ---------- Blocking in chat, search, connections and notifications ----------

test('a block cuts contact both ways and leaves everyone else alone', async () => {
  await scratch(db, async () => {
    const run = async (u, sql) => {
      const r = await as(db, u, sql);
      assert.ok(!r.denied, `${sql}: ${r.denied}`);
      return r;
    };
    for (const [x, y] of [[A, B], [A, C], [B, C]]) {
      const [{ id: request }] = await run(x, `select public.create_friend_request('${y}') id`);
      await run(y, `select public.accept_friend_request('${request}')`);
    }
    const [{ id: dm }] = await run(A, `select public.create_direct_chat('${A}', '${B}') id`);
    const [{ id: dmC }] = await run(A, `select public.create_direct_chat('${A}', '${C}') id`);
    const [{ id: group }] = await run(C, `select public.create_group_chat('g', array['${A}', '${B}']::uuid[], '${C}') id`);
    const say = (u, chat) => as(db, u, `insert into public.messages(chat_id, sender_id, content) values ('${chat}', '${u}', 'hi')`);
    for (const [u, chat] of [[A, dm], [B, dm], [A, group], [B, group], [C, group]]) assert.ok(!(await say(u, chat)).denied);

    await run(A, `select public.block_user('${B}')`);

    for (const [me, them, name] of [[A, B, 'bobmark'], [B, A, 'ann']]) {
      for (const [table, column] of [['messages', 'sender_id'], ['chat_participants', 'user_id'], ['notifications', 'actor_user_id']]) {
        assert.equal(await sees(me, table, column, them), false, table);
      }
      assert.equal(await sees(me, 'chats', 'id', dm), false, 'direct chat');
      assert.ok((await say(me, dm)).denied, 'direct message');
      assert.ok((await as(db, me, `select public.create_group_chat('g2', array['${them}', '${C}']::uuid[], '${me}')`)).denied, 'group add');
      assert.ok(!(await run(me, `select user_id from public.search_users_fuzzy('${name}')`)).some((r) => r.user_id === them), 'search');
      for (const fn of ['get_first_degree_connections', 'get_second_degree_connections', 'get_third_degree_connections']) {
        for (const of of [me, C]) {
          assert.ok(!(await run(me, `select connected_user_id c from public.${fn}('${of}')`)).some((r) => r.c === them), fn);
        }
      }
      await db.exec(`insert into public.notifications(user_id, type, title, message, actor_user_id) values ('${me}', 'friend_request', 'probe', 'm', '${them}')`);
      // C is unaffected, in direct chat and in the shared group.
      assert.equal(await sees(me, 'reviews', 'user_id', C), true);
      assert.ok(!(await say(me, group)).denied);
    }
    assert.equal((await db.query(`select 1 from public.notifications where title = 'probe'`)).rows.length, 0, 'notification');
    assert.ok(!(await say(A, dmC)).denied);
    assert.equal((await run(C, `select distinct sender_id from public.messages where chat_id = '${group}'`)).length, 3);
    // The blocked person cannot find out, admins still see both.
    assert.equal((await run(B, `select public.is_user_blocked('${B}', '${A}') r`))[0].r, false);
    assert.equal((await run(B, 'select 1 from public.user_blocks')).length, 0);
    assert.ok((await as(db, B, `insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${A}', '${C}')`)).denied);
    assert.equal(await sees(ADMIN, 'users', 'user_id', B), true);
  });
});

// ---------- RSVP ----------

test('RSVP: every starting state, every tap', async () => {
  const states = [null, 'interested', 'going'];
  for (const from of states) {
    for (const target of states) {
      for (const force of [false, true]) {
        await scratch(db, async () => {
          await db.exec(`delete from public.user_event_relationships where user_id = '${A}'`);
          if (from) await db.exec(`insert into public.user_event_relationships(user_id, event_id, relationship_type) values ('${A}', '${EVENT}', '${from}')`);
          const r = await as(db, A, `select public.set_event_rsvp('${EVENT}', ${target ? `'${target}'` : 'null'}, ${force}) r`);
          // The heart never demotes "going"; only an explicit (forced) change does.
          const expected = target === 'interested' && from === 'going' && !force ? 'going' : target;
          const at = `${from} -> ${target} force=${force} ${r.denied ?? ''}`;
          assert.equal(r[0]?.r, expected, at);
          const rows = (await db.query(`select user_id, relationship_type t from public.user_event_relationships where event_id = '${EVENT}'`)).rows;
          assert.deepEqual(rows.filter((x) => x.user_id === A).map((x) => x.t), expected ? [expected] : [], at);
          assert.equal(rows.find((x) => x.user_id === B)?.t, 'going', `changed someone else's RSVP: ${at}`);
        });
      }
    }
  }
  await scratch(db, async () => {
    assert.ok((await as(db, null, `select public.set_event_rsvp('${EVENT}', 'going')`)).denied, 'signed out');
    await as(db, A, `update public.user_event_relationships set relationship_type = 'interested' where user_id = '${B}'`);
    const { rows } = await db.query(`select relationship_type t from public.user_event_relationships where user_id = '${B}'`);
    assert.equal(rows[0].t, 'going', 'A edited B\'s RSVP');
  });
});

// ---------- Review visibility ----------

test('reviews, their comments and likes: every viewer, every privacy setting', async () => {
  const link = (u, v, status) => `insert into public.user_relationships(user_id, related_user_id, relationship_type, status) values ('${u}', '${v}', 'friend', '${status}');`;
  const block = (u, v) => `insert into public.user_blocks(blocker_user_id, blocked_user_id) values ('${u}', '${v}');`;
  // Owner is B. [viewer, setup, sees public, sees private, sees draft]
  const viewers = {
    owner: [B, '', true, true, true],
    // A friendship is one row, stored in either direction.
    'friend who asked': [A, link(A, B, 'accepted'), true, true, false],
    'friend who accepted': [A, link(B, A, 'accepted'), true, true, false],
    'request sent': [A, link(A, B, 'pending'), true, false, false],
    'request received': [A, link(B, A, 'pending'), true, false, false],
    'request declined': [A, link(A, B, 'declined'), true, false, false],
    stranger: [A, '', true, false, false],
    blocker: [A, block(A, B), false, false, false],
    blocked: [A, block(B, A), false, false, false],
    admin: [ADMIN, '', true, true, true],
    'signed out': [null, '', true, false, false],
  };
  for (const [name, [viewer, setup, seesPublic, seesPrivate, seesDraft]] of Object.entries(viewers)) {
    for (const isPublic of [true, false]) {
      for (const isDraft of [true, false]) {
        await scratch(db, async () => {
          await db.exec(`set local session_replication_role = replica; ${setup}
            update public.reviews set is_public = ${isPublic}, is_draft = ${isDraft}, rating = ${isDraft ? 'null' : 4} where user_id = '${B}';
            set local session_replication_role = origin`);
          const expected = isDraft ? seesDraft : isPublic ? seesPublic : seesPrivate;
          const at = `${name}, public=${isPublic}, draft=${isDraft}`;
          assert.equal(await sees(viewer, 'reviews', 'user_id', B), expected, at);

          // C commented on B's review and liked both the review and the comment.
          const review = (await db.query(`select id from public.reviews where user_id = '${B}'`)).rows[0].id;
          const [E1, E2, NOTE] = [id('f1'), id('f2'), id('f3')];
          await db.exec(`set local session_replication_role = replica;
            insert into public.entities(id, entity_type, entity_uuid) values ('${E1}', 'review', '${review}'), ('${E2}', 'comment', '${NOTE}');
            insert into public.comments(id, user_id, entity_id, comment_text) values ('${NOTE}', '${C}', '${E1}', 'nice');
            insert into public.engagements(user_id, entity_id, engagement_type) values ('${C}', '${E1}', 'like'), ('${C}', '${E2}', 'like');
            set local session_replication_role = origin`);
          assert.equal(await sees(viewer, 'comments', 'entity_id', E1), expected, `comment: ${at}`);
          assert.equal(await sees(viewer, 'engagements', 'entity_id', E1), expected, `like: ${at}`);
          assert.equal(await sees(viewer, 'engagements', 'entity_id', E2), expected, `comment like: ${at}`);
          const counts = await as(db, viewer, `select 1 from public.get_review_engagement('${review}')`);
          assert.equal(!counts.denied && counts.length > 0, expected, `counts: ${at} ${counts.denied ?? ''}`);
          if (viewer) {
            const note = await as(db, viewer, `insert into public.comments(user_id, entity_id, comment_text) values ('${viewer}', '${E1}', 'me too')`);
            assert.equal(!note.denied, expected, `add comment: ${at} ${note.denied ?? ''}`);
            const like = await as(db, viewer, `insert into public.engagements(user_id, entity_id, engagement_type) values ('${viewer}', '${E1}', 'like')`);
            assert.equal(!like.denied, expected, `add like: ${at} ${like.denied ?? ''}`);
          }
        });
      }
    }
  }
});

// ---------- Accounts and reports ----------

test('nobody can give themselves extra rights', async () => {
  for (const change of [`account_type = 'admin'`, `verified = true`, `permissions_metadata = '{"is_admin":"true"}'`]) {
    await scratch(db, async () => assert.ok((await as(db, A, `update public.users set ${change} where user_id = '${A}'`)).denied, change));
  }
  await scratch(db, async () => assert.ok(!(await as(db, A, `update public.users set bio = 'x' where user_id = '${A}'`)).denied, 'normal edit'));
});

test('reports about people and comments are saved, even from old app versions', async () => {
  await scratch(db, async () => {
    const comment = (await db.query(`select id from public.comments where user_id = '${B}'`)).rows[0].id;
    for (const [sent, content, stored] of [['user', B, 'user'], ['artist', B, 'user'], ['comment', comment, 'comment'], ['review', comment, 'comment']]) {
      const r = await as(db, A, `insert into public.moderation_flags(flagged_by_user_id, content_type, content_id, flag_reason, flag_category, status)
        values ('${A}', '${sent}', '${content}', 'spam', 'spam', 'pending') returning content_type`);
      assert.equal(r[0]?.content_type, stored, `${sent}: ${r.denied}`);
      await db.exec('delete from public.moderation_flags');
    }
    assert.ok((await as(db, A, `insert into public.moderation_flags(flagged_by_user_id, content_type, content_id, flag_reason, flag_category, status)
      values ('${A}', 'review', '${EVENT}', 'spam', 'spam', 'pending')`)).denied, 'made-up id');
  });
});

// ---------- Who can join, change and delete chats ----------

test('chats: outsiders stay out, members cannot take over, and normal use still works', async () => {
  await scratch(db, async () => {
    const run = async (u, sql) => {
      const r = await as(db, u, sql);
      assert.ok(!r.denied, `${sql}: ${r.denied}`);
      return r;
    };
    // Refused outright, or allowed but touching no rows.
    const blockedFor = async (u, sql, what) => {
      const r = await as(db, u, sql);
      assert.ok(r.denied ? !/recursion/.test(r.denied) : r.length === 0, `${what}: ${JSON.stringify(r)}`);
    };
    const say = (u, chat, cols = '', vals = '') =>
      `insert into public.messages(chat_id, sender_id, content${cols}) values ('${chat}', '${u}', 'hi'${vals}) returning id`;
    const join = (u, chat, cols = '', vals = '') =>
      `insert into public.chat_participants(chat_id, user_id${cols}) values ('${chat}', '${u}'${vals}) returning chat_id`;

    const [{ id: dm }] = await run(A, `select public.create_direct_chat('${A}', '${B}') id`);
    const [{ id: group }] = await run(A, `select public.create_group_chat('g', array['${B}']::uuid[], '${A}') id`);
    const [{ id: genre }] = await run(A, `select public.get_or_create_genre_chat('rock-test', 'Rock') id`);
    const [{ id: verified }] = await run(A, `select public.get_or_create_verified_chat('event', '${EVENT}', 'Show') id`);
    for (const chat of [dm, group]) await run(A, say(A, chat));

    // Outsider C, by every route into a private chat.
    await blockedFor(C, `select public.create_direct_chat('${A}', '${B}')`, 'look up a chat between others');
    await blockedFor(C, `select public.create_direct_chat(null, '${B}')`, 'null caller id');
    await blockedFor(C, `select public.create_group_chat('fake', array['${B}']::uuid[], '${A}')`, 'group as someone else');
    for (const chat of [dm, group]) {
      await blockedFor(C, join(C, chat), 'join by insert');
      await blockedFor(C, `select public.add_user_to_verified_chat('${chat}', '${C}')`, 'join by add_user_to_verified_chat');
      await blockedFor(C, `select public.join_verified_chat('${chat}', '${C}')`, 'join by join_verified_chat');
      await blockedFor(C, `select 1 from public.messages where chat_id = '${chat}'`, 'read');
      await blockedFor(C, say(C, chat), 'post');
    }
    await blockedFor(C, `insert into public.chats(chat_name, is_group_chat, entity_type, entity_id, is_verified) values ('x', true, 'artist', 'zz', true)`, 'fake verified room');

    // Public rooms stay joinable, but nobody becomes admin, renames or deletes them.
    await run(C, join(C, genre));
    await run(C, `select public.join_verified_chat('${verified}', '${C}')`);
    await blockedFor(B, join(B, genre, ', is_admin', ', true'), 'join as admin');
    await run(C, say(C, genre));
    for (const chat of [genre, verified]) {
      await blockedFor(C, `update public.chats set chat_name = 'hacked' where id = '${chat}' returning id`, 'rename public room');
      await blockedFor(C, `delete from public.chats where id = '${chat}' returning id`, 'delete public room');
    }

    // Ordinary member B.
    await blockedFor(B, `update public.chat_participants set is_admin = true where user_id = '${B}' returning id`, 'self-promote');
    await blockedFor(B, `update public.chat_participants set chat_id = '${genre}' where chat_id = '${group}' and user_id = '${B}' returning id`, 'move membership');
    await blockedFor(B, `update public.chat_participants set notifications_muted = true where user_id = '${A}' returning id`, 'mute for someone else');
    await blockedFor(B, `delete from public.chat_participants where user_id = '${A}' returning id`, 'kick the admin');
    await blockedFor(B, `update public.chats set group_admin_id = '${B}' where id = '${group}' returning id`, 'take the group');
    for (const chat of [dm, group]) await blockedFor(B, `delete from public.chats where id = '${chat}' returning id`, 'delete for everyone');

    // Pretending to be someone or something else.
    await blockedFor(B, say(B, group, ', message_type', `, 'system'`), 'system message');
    await blockedFor(B, say(B, group, ', author_type', `, 'system'`), 'system author');
    for (const fake of ['{"sender_display_name":"ann"}', '{"author_type":"ai_scene_guide"}', '"{\\"sender_display_name\\":\\"ann\\"}"']) {
      await blockedFor(B, say(B, group, ', metadata', `, '${fake}'`), `metadata ${fake}`);
    }

    // What the apps really do.
    const [{ id: sent }] = await run(B, say(B, group, ', message_type, metadata', `, 'event_share', '{"event_id":"${EVENT}","share_context":"in_app_share"}'`));
    await blockedFor(B, `update public.messages set metadata = '{"sender_display_name":"ann"}' where id = '${sent}' returning id`, 'edit after sending');
    await run(A, `select public.toggle_message_heart('${sent}')`);
    for (const [u, chat] of [[B, dm], [B, group], [C, genre]]) {
      const muted = await run(u, `update public.chat_participants set notifications_muted = true where chat_id = '${chat}' and user_id = '${u}' returning notifications_muted m`);
      assert.deepEqual(muted, [{ m: true }], 'mute');
      await run(u, `select public.mark_chat_as_read('${chat}')`);
    }
    assert.equal((await run(B, `update public.chats set updated_at = now() where id = '${dm}' returning id`)).length, 1, 'bump');
    assert.equal((await run(B, `update public.chats set chat_name = 'new' where id = '${group}' returning id`)).length, 1, 'rename own group');
    assert.equal((await run(B, `select public.create_direct_chat('${B}', '${A}') id`))[0].id, dm, 'reopen own chat');

    // Leaving affects only you; the admin adds, removes and can delete the group.
    assert.equal((await run(B, `delete from public.chat_participants where chat_id = '${dm}' and user_id = '${B}' returning id`)).length, 1, 'leave');
    assert.equal((await run(A, `select 1 from public.messages where chat_id = '${dm}'`)).length, 1, 'the other person keeps the messages');
    await run(A, join(C, group));
    assert.equal((await run(A, `delete from public.chat_participants where chat_id = '${group}' and user_id = '${C}' returning id`)).length, 1, 'admin removes');
    assert.equal((await run(A, `delete from public.chats where id = '${group}' returning id`)).length, 1, 'admin deletes own group');
  });
});
