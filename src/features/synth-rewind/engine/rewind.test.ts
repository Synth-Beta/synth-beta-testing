import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRewind, type Input, type Show } from './rewind.ts';
import { communityRewind, quizResult } from './community.ts';

const base: Input = { userId: 'test', year: 2026, cutoff: '2026-12-03', shows: [] };

const show = (partial: Partial<Show> & Pick<Show, 'id' | 'date'>): Show => ({
  artists: [{ id: 'a', name: 'Artist A' }],
  genres: ['Rock'],
  venue: { id: 'v', name: 'Venue A' },
  city: 'DC',
  ...partial,
});

test('zero shows routes to community path', () => {
  assert.equal(buildRewind(base), null);
});

test('personal decks are always exactly 10 unique deterministic slides', () => {
  const fixtures: Show[][] = [
    [show({ id: 'a', date: '2026-07-01' })],
    [show({ id: 'a', date: '2026-07-01' }), show({ id: 'a', date: '2026-07-01' })],
    [
      show({ id: 'a', date: '2026-07-01' }),
      show({ id: 'b', date: '2026-08-01', artists: [{ id: 'b', name: 'Artist B' }], city: 'NYC', venue: { id: 'v2', name: 'Venue B' } }),
      show({ id: 'c', date: '2026-09-01', artists: [{ id: 'c', name: 'Artist C' }], genres: ['Jazz'], city: 'Boston' }),
    ],
    [show({ id: 'sparse', date: '2026-03-01', artists: [], genres: [], venue: undefined, city: undefined })],
    Array.from({ length: 12 }, (_, i) =>
      show({
        id: `many-${i}`,
        date: `2026-${String((i % 12) + 1).padStart(2, '0')}-05`,
        artists: [{ id: `art-${i % 5}`, name: `Artist ${i % 5}` }],
        genres: [['Rock', 'Pop', 'Jazz', 'Indie', 'Metal'][i % 5]],
        city: ['DC', 'NYC', 'Boston', 'Philly'][i % 4],
        venue: { id: `v-${i % 6}`, name: `Venue ${i % 6}` },
        rating: (i % 5) + 1,
        distanceKm: 20 + i * 15,
        tagged: i % 3,
        mediaCount: i % 2,
        hasSetlist: i % 2 === 0,
        festival: i % 7 === 0,
        review: i % 4 === 0 ? 'A long enough review to count as thoughtful criticism for the critic archetype.'.repeat(2) : undefined,
        photo: i === 2 ? 'https://example.com/p.jpg' : undefined,
      }),
    ),
    [
      show({ id: 'tie-a', date: '2026-01-10', artists: [{ id: 'x', name: 'Tied' }], venue: { id: 'va', name: 'Hall A' } }),
      show({ id: 'tie-b', date: '2026-02-10', artists: [{ id: 'x', name: 'Tied' }], venue: { id: 'vb', name: 'Hall B' } }),
      show({ id: 'tie-c', date: '2026-03-10', artists: [{ id: 'y', name: 'Other' }], venue: { id: 'va', name: 'Hall A' } }),
      show({ id: 'tie-d', date: '2026-04-10', artists: [{ id: 'y', name: 'Other' }], venue: { id: 'vb', name: 'Hall B' } }),
    ],
    [
      show({ id: 'rate1', date: '2026-05-01', rating: 5, review: 'Best night' }),
      show({ id: 'rate2', date: '2026-06-01', rating: 5, artists: [{ id: 'z', name: 'Zed' }] }),
    ],
    [show({ id: 'one-city', date: '2026-02-01' }), show({ id: 'one-city-2', date: '2026-03-01', artists: [{ id: 'b', name: 'B' }] })],
    [
      show({ id: 'far', date: '2026-04-01', city: 'LA', distanceKm: 3500 }),
      show({ id: 'far2', date: '2026-05-01', city: 'Chicago', distanceKm: 900 }),
      show({ id: 'far3', date: '2026-06-01', city: 'Austin', distanceKm: 1800 }),
    ],
    [
      show({ id: 'fest1', date: '2026-07-01', festival: true, genres: ['Festival', 'Rock'] }),
      show({ id: 'fest2', date: '2026-08-01', festival: true, genres: ['Festival', 'Pop'], artists: [{ id: 'f2', name: 'Fest Act' }] }),
    ],
  ];

  for (const [i, shows] of fixtures.entries()) {
    const deck = buildRewind({ ...base, shows });
    assert.ok(deck, `fixture ${i}`);
    assert.equal(deck!.length, 10, `fixture ${i} length`);
    assert.equal(new Set(deck!.map((s) => s.id)).size, 10, `fixture ${i} unique`);
    assert.equal(deck![0].id, 'intro');
    assert.equal(deck![9].id, 'summary');
    assert.equal(JSON.stringify(deck), JSON.stringify(buildRewind({ ...base, shows })), `fixture ${i} deterministic`);
  }
});

test('dedupes identical event ids and excludes future / out-of-year', () => {
  const s = show({ id: 'a', date: '2026-07-01' });
  assert.equal(buildRewind({ ...base, shows: [s, s] })![1].headline, '1 show');
  assert.equal(buildRewind({ ...base, shows: [{ ...s, date: '2026-12-04' }] }), null);
  assert.equal(buildRewind({ ...base, shows: [{ ...s, date: '2025-07-01' }] }), null);
});

test('most-seen is not labeled favorite; favorite requires rating', () => {
  const deck = buildRewind({
    ...base,
    shows: [
      show({ id: '1', date: '2026-01-01', artists: [{ id: 'x', name: 'Repeat' }] }),
      show({ id: '2', date: '2026-02-01', artists: [{ id: 'x', name: 'Repeat' }] }),
      show({ id: '3', date: '2026-03-01', artists: [{ id: 'x', name: 'Repeat' }] }),
    ],
  })!;
  assert.ok(deck.some((s) => s.id === 'artist'));
  assert.ok(!deck.some((s) => s.id === 'favorite'));
  assert.ok(!deck.some((s) => /favorite/i.test(s.title) && s.id === 'artist'));
});

test('community path is always 10 slides and quiz gating works', () => {
  const empty = communityRewind(2026, [], []);
  assert.equal(empty.length, 10);
  assert.equal(empty[8].headline, 'Your personality awaits');
  const answered = communityRewind(2026, [{ id: '1', name: 'A' }], ['Rock', 'Jazz'], [0, 0, 0, 0]);
  assert.equal(answered.length, 10);
  assert.equal(answered[8].headline, 'The Road Warrior');
  assert.equal(quizResult([0, 0, 0, 0]), 'The Road Warrior');
  assert.equal(quizResult([0]), null);
  assert.ok(!(answered[2].stats?.length)); // no fabricated genre counts
});

test('sparse inputs still fill adaptive slots without invented attendance stats', () => {
  const deck = buildRewind({
    ...base,
    name: 'Lauren',
    shows: [show({ id: 'only', date: '2026-04-02', artists: [{ id: 'solo', name: 'Solo Act' }], genres: [] })],
    stamps: [{ id: 's1', name: 'Stamp One' }],
    bucketList: [{ id: 'b1', name: 'Dream Artist' }],
  })!;
  assert.equal(deck.length, 10);
  assert.match(deck[0].body, /Lauren/);
  assert.ok(deck.some((s) => s.id === 'passport' || s.id === 'wishlist' || s.id === 'memory'));
  assert.ok(!deck.some((s) => /percentile|top \d+%|of all Synth/i.test(`${s.headline} ${s.body}`)));
});

test('additional behavior fixtures cover ties, media, friends, and streaming', () => {
  const extras: Input[] = Array.from({ length: 12 }, (_, i) => ({
    ...base,
    userId: `u-${i}`,
    friendsMade: i % 3 === 0 ? i + 1 : 0,
    followedArtists: i % 2 === 0 ? [{ id: 'a', name: 'Artist A' }] : undefined,
    topStreamingArtists: i % 4 === 0 ? [{ id: 'stream', name: 'Streamer' }] : undefined,
    shows: Array.from({ length: (i % 5) + 1 }, (__, j) =>
      show({
        id: `e-${i}-${j}`,
        date: `2026-${String(((i + j) % 12) + 1).padStart(2, '0')}-12`,
        artists: [{ id: `a-${j % 3}`, name: `Name ${j % 3}` }],
        genres: j % 2 ? ['Indie', 'Folk'] : ['Electronic'],
        rating: j === 0 ? 4 : undefined,
        photo: j === 1 ? 'https://example.com/x.jpg' : undefined,
        mediaCount: j,
        tagged: j,
        distanceKm: j * 40,
        city: j % 2 ? 'DC' : 'Baltimore',
      }),
    ),
  }));
  for (const input of extras) {
    const deck = buildRewind(input)!;
    assert.equal(deck.length, 10);
    assert.equal(new Set(deck.map((s) => s.id)).size, 10);
  }
});
