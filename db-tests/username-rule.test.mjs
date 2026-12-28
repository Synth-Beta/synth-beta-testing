// The app and the database each check usernames. If they disagree, someone picks a name the
// form calls "available" and then cannot finish signing up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './harness.mjs';
import { cleanUsernameInput, isValidUsernameFormat } from '../packages/synth-shared/src/onboardingRules.ts';

const USER = '00000000-0000-4000-8000-0000000000a1';
const NAMES = ['tej', 'jo', 'john_smith', 'john.smith', 'john-smith', '_john', 'john_', '.john', 'a__b', '2pac', 'John', 'josé', '___', '', 'a'.repeat(30), 'a'.repeat(31)];

test('the app accepts exactly the usernames the database accepts', async () => {
  const db = await openDb([]);
  await db.exec(`set session_replication_role = replica;
    insert into auth.users(id) values ('${USER}');
    insert into public.users(user_id, name, username) values ('${USER}', 'T', 'starter');`);
  const saves = (name) => db.query('update public.users set username = $1', [name]).then(() => true, (e) => {
    assert.equal(e.code, '23514', e.message);
    return false;
  });
  for (const name of NAMES) {
    assert.equal(isValidUsernameFormat(name), await saves(name), JSON.stringify(name));
    const cleaned = cleanUsernameInput(name);
    assert.equal(isValidUsernameFormat(cleaned), await saves(cleaned), `cleaned ${JSON.stringify(cleaned)}`);
  }
});
