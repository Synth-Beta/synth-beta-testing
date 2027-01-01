// A review of an artist or venue the user typed in, and moving it to the catalogue one and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, as, scratch } from './harness.mjs';
import { reviewShowColumns } from '../packages/synth-shared/src/reviewShow.ts';

const id = (s) => `00000000-0000-4000-8000-0000000000${s}`;
const [ME, OTHER, ARTIST, VENUE] = [id('0a'), id('0b'), id('a1'), id('b1')];
const lit = (v) => (v ? `'${v}'` : 'null');
const move = (db, review, columns) => as(db, ME, `update public.reviews
  set ${Object.entries(columns).map(([c, v]) => `${c} = ${lit(v)}`).join(', ')} where id = '${review}' returning id`);

test('a typed artist and venue can be saved, moved to the catalogue and back', async () => {
  const db = await openDb(['20261227130000_review_each_night.sql']);
  await db.exec(`set session_replication_role = replica;
    insert into auth.users(id) values ('${ME}'), ('${OTHER}');
    insert into public.users(user_id, name, username) values ('${ME}', 'Ann', 'ann_x'), ('${OTHER}', 'Bob', 'bob_x');
    insert into public.artists(id, name, identifier) values ('${ARTIST}', 'Band', 'jambase:1');
    insert into public.venues(id, name, identifier) values ('${VENUE}', 'Hall', 'jambase:2');
    set session_replication_role = origin;`);
  await scratch(db, async () => {
    const [{ id: myArtist }] = await as(db, ME, `insert into public.user_created_artists(user_id, name) values ('${ME}', 'Garage Band') returning id`);
    const [{ id: myVenue }] = await as(db, ME, `insert into public.user_created_venues(user_id, name) values ('${ME}', 'My Garage') returning id`);
    const typed = reviewShowColumns({ userCreatedId: myArtist }, { userCreatedId: myVenue });
    const catalog = reviewShowColumns({ catalogId: ARTIST }, { catalogId: VENUE });
    const [review] = await as(db, ME, `
      insert into public.reviews(user_id, user_created_artist_id, user_created_venue_id, "Event_date", rating, is_public, is_draft, review_text, artist_performance_rating)
      values ('${ME}', '${myArtist}', '${myVenue}', '2026-05-01', 4, true, false, 'loud', 4) returning id`);

    // Setting only the catalogue column, as both apps did, breaks the one-or-the-other rule.
    assert.match((await move(db, review.id, { artist_id: ARTIST })).denied ?? '', /reviews_artist_or_user_created_check/);
    assert.equal((await move(db, review.id, catalog)).length, 1);
    assert.equal((await move(db, review.id, typed)).length, 1);
    // Anyone who can open the review can read the typed names on it.
    assert.equal((await as(db, OTHER, `select name from public.user_created_venues where id = '${myVenue}'`))[0].name, 'My Garage');
  });
});
