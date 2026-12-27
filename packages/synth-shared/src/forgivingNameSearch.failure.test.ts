import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearCatalogSearchCache, searchArtistsFuzzy, searchEventsFuzzy, searchUsersFuzzy, searchVenuesFuzzy } from './forgivingNameSearch.ts';

/** A client whose search function is down; `answer` decides what each table read returns. */
function client(answer: (table: string, filters: string[]) => { data: unknown; error: unknown }): any {
  return {
    rpc: async () => ({ data: null, error: { message: 'timeout' } }),
    from: (table: string) => {
      const filters: string[] = [];
      const query: any = { then: (ok: any, no: any) => Promise.resolve(answer(table, filters)).then(ok, no) };
      for (const m of ['select', 'or', 'ilike', 'order', 'limit', 'neq']) query[m] = () => query;
      for (const m of ['gte', 'lt']) query[m] = () => (filters.push(m), query);
      return query;
    },
  };
}

test('a search that fails throws instead of looking like "no results"', async () => {
  clearCatalogSearchCache();
  const down = client(() => ({ data: null, error: { message: 'offline' } }));
  for (const search of [searchArtistsFuzzy, searchVenuesFuzzy, searchUsersFuzzy, searchEventsFuzzy]) {
    await assert.rejects(search(down, 'phish'), { message: 'offline' }, search.name);
  }
});

test('a search that finds nothing is still an empty list', async () => {
  clearCatalogSearchCache();
  const empty = client(() => ({ data: [], error: null }));
  for (const search of [searchArtistsFuzzy, searchVenuesFuzzy, searchUsersFuzzy, searchEventsFuzzy]) {
    assert.deepEqual(await search(empty, 'phish'), []);
  }
});

test('backup show search lists upcoming shows before past ones', async () => {
  clearCatalogSearchCache();
  const show = (id: string, event_date: string) => ({ id, title: 'Phish', event_date, artist_id: null, venue_id: null });
  const rows = await searchEventsFuzzy(
    client((table, filters) => {
      if (table !== 'events') return { data: [], error: null };
      if (filters.includes('gte')) return { data: [show('soon', '2999-01-01T20:00:00Z'), show('later', '2999-02-01T20:00:00Z')], error: null };
      if (filters.includes('lt')) return { data: [show('past', '2020-01-01T20:00:00Z')], error: null };
      return { data: [show('past', '2020-01-01T20:00:00Z'), show('later', '2999-02-01T20:00:00Z'), show('soon', '2999-01-01T20:00:00Z')], error: null };
    }),
    'phish'
  );
  assert.deepEqual(rows.map((r) => r.id), ['soon', 'later', 'past']);
});
