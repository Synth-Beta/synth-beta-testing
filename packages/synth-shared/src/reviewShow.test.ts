import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactName, loadReviewShow, resolveReviewPick, reviewShowColumns } from './reviewShow.ts';

const ME = '11111111-1111-4111-8111-111111111111';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Row = Record<string, unknown>;

/** Just enough of the query builder: eq, a case-blind exact ilike, insert. */
function fakeDb(tables: Record<string, Row[]>, down: string[] = []) {
  const inserts: Row[] = [];
  const from = (table: string) => {
    let rows = tables[table] ?? [];
    const answer = () => (down.includes(table) ? { data: null, error: { message: 'down' } } : { data: rows, error: null });
    const q: any = {
      select: () => q,
      eq: (col: string, v: unknown) => { rows = rows.filter((r) => r[col] === v); return q; },
      ilike: (col: string, v: string) => {
        const like = new RegExp(`^${v.replace(/\\(.)|(%)|([.*+?^${}()|[\]])/g, (_, esc, any, special) => (any ? '.*' : `\\${esc ?? special}`))}$`, 'i');
        rows = rows.filter((r) => like.test(String(r[col])));
        return q;
      },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      insert: (row: Row) => { rows = [{ ...row, id: id(900 + inserts.length) }]; inserts.push({ table, ...row }); return q; },
      maybeSingle: async () => { const a = answer(); return { data: a.data?.[0] ?? null, error: a.error }; },
      then: (ok: any, no: any) => Promise.resolve(answer()).then(ok, no),
    };
    return q;
  };
  return { db: { from } as any, inserts };
}

test('a typed venue never lands on a longer name that contains it', async () => {
  const { db, inserts } = fakeDb({ venues: [{ id: id(1), name: 'The Basement East' }] });
  const saved = await resolveReviewPick(db, ME, 'venue', { name: 'The Basement' });
  assert.deepEqual(saved, { userCreatedId: id(900) });
  assert.equal(inserts[0].table, 'user_created_venues');
});

test('an exact name is used when only one venue has it, not when two do', async () => {
  const one = fakeDb({ venues: [{ id: id(1), name: 'The Basement' }] });
  assert.deepEqual(await resolveReviewPick(one.db, ME, 'venue', { name: ' the basement ' }), { catalogId: id(1) });
  const two = fakeDb({ venues: [{ id: id(1), name: 'The Basement' }, { id: id(2), name: 'The Basement' }] });
  assert.deepEqual(await resolveReviewPick(two.db, ME, 'venue', { name: 'The Basement' }), { userCreatedId: id(900) });
});

test('saving again reuses the row the user already typed in', async () => {
  const { db, inserts } = fakeDb({ user_created_artists: [{ id: id(5), user_id: ME, name: 'Garage Band' }] });
  assert.deepEqual(await resolveReviewPick(db, ME, 'artist', { name: 'garage band' }), { userCreatedId: id(5) });
  assert.deepEqual(await resolveReviewPick(db, ME, 'artist', { id: id(5), name: 'Garage Band', user_created: true }), { userCreatedId: id(5) });
  assert.equal(inserts.length, 0);
});

test('a failed lookup stops the save instead of creating a duplicate', async () => {
  const { db, inserts } = fakeDb({}, ['venues']);
  await assert.rejects(resolveReviewPick(db, ME, 'venue', { name: 'The Hall' }));
  assert.equal(inserts.length, 0);
});

test('a catalogue pick is used as is', async () => {
  const { db } = fakeDb({}, ['artists']);
  assert.deepEqual(await resolveReviewPick(db, ME, 'artist', { id: id(1), name: 'Echo', is_from_database: true }), { catalogId: id(1) });
});

test('a saved review reopens with its catalogue artist and typed venue', async () => {
  const { db } = fakeDb({ artists: [{ id: id(1), name: 'Echo' }], user_created_venues: [{ id: id(6), name: 'My Garage' }] });
  assert.deepEqual(await loadReviewShow(db, { artist_id: id(1), venue_id: null, user_created_venue_id: id(6) }), {
    artist: { id: id(1), name: 'Echo', is_from_database: true },
    venue: { id: id(6), name: 'My Garage', user_created: true },
  });
});

test('wildcards in a name are plain letters, and moving a review empties the other column', () => {
  assert.equal(exactName('100% _Live_'), '100\\% \\_Live\\_');
  assert.deepEqual(reviewShowColumns({ catalogId: id(1) }, { userCreatedId: id(2) }), {
    artist_id: id(1), user_created_artist_id: null, venue_id: null, user_created_venue_id: id(2),
  });
});
