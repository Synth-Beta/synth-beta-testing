// Rebuilds the live database (structure only, no rows) in memory with PGlite, so rules can be
// tested against the real SQL without touching production. Refresh live-schema.sql by running
// export-schema.sql in the Supabase SQL Editor and saving its one text result.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { cube } from '@electric-sql/pglite/contrib/cube';
import { earthdistance } from '@electric-sql/pglite/contrib/earthdistance';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

// The parts of Supabase that the export does not include.
const SUPABASE_STUBS = `
create role anon; create role authenticated; create role service_role bypassrls;
create role supabase_auth_admin; create role authenticator; create role dashboard_user;
create schema auth; create schema storage; create schema extensions; create schema net;
create schema vault; create schema cron; create schema realtime;
grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
create table auth.users(
  id uuid primary key, email text, phone text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}',
  email_confirmed_at timestamptz, phone_confirmed_at timestamptz, confirmed_at timestamptz, last_sign_in_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now(), is_anonymous boolean default false,
  encrypted_password text, deleted_at timestamptz, banned_until timestamptz);
create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, metadata jsonb, created_at timestamptz);
alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $$;
create function storage.filename(n text) returns text language sql immutable as $$ select (string_to_array(n, '/'))[array_length(string_to_array(n, '/'), 1)] $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt() ->> 'role', current_user::text) $$;
create function auth.email() returns text language sql stable as $$ select auth.jwt() ->> 'email' $$;
grant execute on all functions in schema auth, storage to public;`;

// Splits SQL on semicolons that are not inside strings, comments or $$ bodies.
function split(sql) {
  const token = /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\/|"[^"]*"|(\$[A-Za-z_]*\$)[\s\S]*?\1|;/g;
  const out = [];
  let start = 0;
  for (const m of sql.matchAll(token)) {
    if (m[0] !== ';') continue;
    const statement = sql.slice(start, m.index).trim();
    if (statement) out.push(statement);
    start = m.index + 1;
  }
  return out;
}

/** Live schema plus the given migrations. Throws if any statement cannot be applied. */
export async function openDb(migrations = []) {
  const db = new PGlite({ extensions: { pg_trgm, uuid_ossp, unaccent, cube, earthdistance, pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  const schema = fs.readFileSync(new URL('./live-schema.sql', import.meta.url), 'utf8');
  for (const [, name, where] of schema.matchAll(/^-- extension (\S+) \S+ in schema (\S+)$/gm)) {
    if (['pg_trgm', 'uuid-ossp', 'unaccent', 'cube', 'earthdistance', 'pgcrypto'].includes(name)) {
      await db.exec(`create extension if not exists "${name}" schema ${where}`);
    }
  }
  await db.exec('set search_path = public, extensions');
  // Objects can depend on later ones, so retry the leftovers until nothing new applies.
  let todo = split(schema);
  let failed = [];
  while (todo.length) {
    failed = [];
    for (const statement of todo) {
      await db.exec(statement).catch((e) => failed.push({ statement, message: e.message }));
    }
    if (failed.length === todo.length) break;
    todo = failed.map((f) => f.statement);
  }
  if (failed.length) throw new Error(`live-schema.sql: ${failed[0].message} in ${failed[0].statement.slice(0, 120)}`);
  for (const file of migrations) {
    await db.exec(fs.readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}

/** Runs one statement as a signed-in user (or signed out when userId is null). Returns rows, or { denied }. */
export async function as(db, userId, sql) {
  const role = userId ? 'authenticated' : 'anon';
  const claims = JSON.stringify(userId ? { sub: userId, role } : { role });
  await db.exec('savepoint act');
  try {
    await db.exec(`select set_config('request.jwt.claims', '${claims}', true); set local role ${role}`);
    const { rows } = await db.query(sql);
    await db.exec(`reset role; select set_config('request.jwt.claims', '', true); release savepoint act`);
    return rows;
  } catch (e) {
    await db.exec('rollback to savepoint act; reset role');
    return { denied: e.message };
  }
}

/** Runs fn in a transaction that is always undone. */
export async function scratch(db, fn) {
  await db.exec('begin');
  try {
    return await fn();
  } finally {
    await db.exec('rollback');
  }
}
