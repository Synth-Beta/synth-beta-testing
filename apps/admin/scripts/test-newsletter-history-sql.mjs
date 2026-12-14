import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

// Runs the content-history migration against a real PostgreSQL engine (PGlite).
const db = new PGlite();
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;');
await db.exec(readFileSync(`${repo}/supabase/migrations/20261007010000_create_newsletter_drafts.sql`, 'utf8'));
await db.exec(readFileSync(`${repo}/supabase/migrations/20261007180000_fix_newsletter_regeneration.sql`, 'utf8'));
// Columns added by the Brevo delivery migration, which also touches tables this test does not need.
await db.exec('ALTER TABLE newsletter_drafts ADD COLUMN brevo_message_id TEXT, ADD COLUMN delivery_state TEXT, ADD COLUMN delivery_error TEXT, ADD COLUMN send_claimed_at TIMESTAMPTZ;');
await db.exec(readFileSync(`${repo}/supabase/migrations/20261214120000_newsletter_content_history.sql`, 'utf8'));
// Running it twice must be safe.
await db.exec(readFileSync(`${repo}/supabase/migrations/20261214120000_newsletter_content_history.sql`, 'utf8'));

const history = (mode = 'production', extra = {}) => ({
  kind: 'history', url: 'https://join.getsynth.app/', label: 'Editorial content history', retrievedAt: '2026-12-14T15:00:00Z',
  history: {
    version: 1, editionDate: '2026-12-14', mode, introOpening: 'intro:2|this week a show', introVariant: 'intro:2',
    sections: [
      { position: 1, title: 'Goose at The Anthem', category: 'interested_reminder', artistKeys: ['goose'], artistIds: ['a-1'], songKeys: [], eventIds: ['ev-1'], newsIds: [], newsUrls: [], topicFingerprint: 'fp-1', topicTokens: ['goose', 'anthem'], topicTheme: 'concert', topicKey: 'event:ev-1', timeSensitive: true, copyVariant: 'interested_reminder:0', openingFingerprint: 'goose at the anthem', summary: 'Goose at The Anthem.', rationale: 'Saved show.' },
      { position: 2, title: 'Big Thief', category: 'deep_cut', artistKeys: ['big thief'], songKeys: ['big thief|not'], eventIds: [], newsIds: [], newsUrls: [], topicFingerprint: 'fp-2', topicTokens: ['big', 'thief'], topicTheme: 'song', anecdoteKey: 'x', statKey: 's', ...extra },
      { position: 3, title: 'News', category: 'music_news', artistKeys: [], songKeys: [], eventIds: [], newsIds: ['n-1', 'https://news.example.com/1'], newsUrls: ['https://news.example.com/1'], topicFingerprint: 'fp-3', topicTokens: [], topicTheme: 'general' },
    ],
  },
});
const uid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const insert = async (n, sources, status = 'needs_approval') => (await db.query(
  `INSERT INTO newsletter_drafts (edition_date, user_id, email, subject, preheader, html, content_hash, sources, status)
   VALUES ('2026-12-14', $1, $2, 's', 'p', '<p>x</p>', 'h', $3::jsonb, $4) RETURNING id`,
  [uid(n), `user${n}@example.com`, JSON.stringify(sources), status])).rows[0].id;
const rows = async (id) => (await db.query('SELECT * FROM newsletter_content_history WHERE newsletter_draft_id = $1 ORDER BY section_index', [id])).rows;

// A new draft writes pending, production rows. Nothing counts as delivered yet.
const draft = await insert(1, [{ kind: 'quality', label: 'q', url: 'u', retrievedAt: 'x' }, history()]);
let found = await rows(draft);
assert.equal(found.length, 3);
assert.deepEqual(found.map((row) => row.section_category), ['interested_reminder', 'deep_cut', 'music_news']);
assert.ok(found.every((row) => row.delivery_status === 'pending' && row.generation_mode === 'production' && row.delivered_at === null));
assert.deepEqual(found[0].artist_keys, ['goose']);
assert.deepEqual(found[0].artist_ids, ['a-1']);
assert.deepEqual(found[1].song_keys, ['big thief|not']);
assert.deepEqual(found[2].news_urls, ['https://news.example.com/1']);
assert.equal(found[0].time_sensitive, true);
assert.equal(found[0].intro_opening, 'intro:2|this week a show');
assert.equal(found[1].anecdote_key, 'x');

// Regenerating an unsent draft replaces its rows rather than duplicating them.
await db.query(`UPDATE newsletter_drafts SET sources = $2::jsonb WHERE id = $1`, [draft, JSON.stringify([history('production', { topicFingerprint: 'fp-2b' })])]);
found = await rows(draft);
assert.equal(found.length, 3, 'regenerating keeps one row per section');
assert.equal(found[1].topic_fingerprint, 'fp-2b');

// Approval alone is still not delivery.
await db.query(`UPDATE newsletter_drafts SET status = 'approved', approved_content_hash = 'h', approved_at = now() WHERE id = $1`, [draft]);
assert.ok((await rows(draft)).every((row) => row.delivery_status === 'pending'));

// A definite send failure is recorded as failed, never as delivered.
await db.query(`UPDATE newsletter_drafts SET delivery_state = 'failed', delivery_error = 'rejected' WHERE id = $1`, [draft]);
assert.ok((await rows(draft)).every((row) => row.delivery_status === 'failed' && row.delivered_at === null));

// Brevo acceptance and the sent status mark the rows delivered.
await db.query(`UPDATE newsletter_drafts SET delivery_state = 'accepted', brevo_message_id = 'm1', status = 'sent', sent_at = '2026-12-14T15:05:00Z' WHERE id = $1`, [draft]);
found = await rows(draft);
assert.ok(found.every((row) => row.delivery_status === 'delivered'));
assert.equal(new Date(found[0].delivered_at).toISOString(), '2026-12-14T15:05:00.000Z');

// Delivered history is never rewritten, even if sources change later.
await db.query(`UPDATE newsletter_drafts SET sources = $2::jsonb WHERE id = $1`, [draft, JSON.stringify([history('production', { topicFingerprint: 'tampered' })])]);
found = await rows(draft);
assert.equal(found[1].topic_fingerprint, 'fp-2b');
assert.ok(found.every((row) => row.delivery_status === 'delivered'));

// Previews and test generations are stored apart from production history.
const preview = await insert(2, [history('preview')]);
const test = await insert(3, [history('test')]);
assert.ok((await rows(preview)).every((row) => row.generation_mode === 'preview'));
assert.ok((await rows(test)).every((row) => row.generation_mode === 'test'));
const delivered = (await db.query(`SELECT count(*)::int AS n FROM newsletter_content_history WHERE delivery_status = 'delivered' AND generation_mode = 'production'`)).rows[0].n;
assert.equal(delivered, 3, 'only the delivered production draft counts as history');

// Legacy drafts (no structured history) produce no rows. Nothing is fabricated.
const legacy = await insert(4, [{ kind: 'news', url: 'https://news.example.com/old', label: 'Old story', retrievedAt: 'x' }], 'sent');
assert.equal((await rows(legacy)).length, 0);
await db.query(`UPDATE newsletter_drafts SET sent_at = now() WHERE id = $1`, [legacy]);
assert.equal((await rows(legacy)).length, 0);

// Malformed history is ignored rather than breaking draft saves.
const malformed = await insert(5, [{ kind: 'history', history: { sections: 'nope' } }]);
assert.equal((await rows(malformed)).length, 0);
const partial = await insert(6, [{ kind: 'history', history: { mode: 'production', sections: [{ category: 'music_news', artistKeys: 'not-an-array' }] } }]);
found = await rows(partial);
assert.equal(found.length, 1);
assert.deepEqual(found[0].artist_keys, []);

// The real regeneration RPC (ON CONFLICT DO UPDATE) replaces pending history and leaves sent history alone.
const regenerate = async (items) => (await db.query('SELECT regenerate_newsletter_drafts($1, $2::jsonb) AS result', ['2026-12-21', JSON.stringify(items)])).rows[0].result;
const rpcItem = (n, extra) => ({ user_id: uid(n), email: `user${n}@example.com`, subject: 's', preheader: 'p', html: '<p>x</p>', content_hash: 'h', sources: [history('production', extra)] });
await db.query(`UPDATE newsletter_drafts SET edition_date = '2026-12-21' WHERE id IN ($1, $2)`, [malformed, partial]);
await db.query('DELETE FROM newsletter_drafts WHERE id IN ($1, $2)', [malformed, partial]);
assert.deepEqual(await regenerate([rpcItem(7, { topicFingerprint: 'v1' })]), { replaced: 1, kept: 0 });
const rpcDraft = (await db.query(`SELECT id FROM newsletter_drafts WHERE email = 'user7@example.com'`)).rows[0].id;
assert.equal((await rows(rpcDraft))[1].topic_fingerprint, 'v1');
assert.deepEqual(await regenerate([rpcItem(7, { topicFingerprint: 'v2' })]), { replaced: 1, kept: 0 });
found = await rows(rpcDraft);
assert.equal(found.length, 3);
assert.equal(found[1].topic_fingerprint, 'v2', 'regeneration through the RPC replaces pending history');
await db.query(`UPDATE newsletter_drafts SET status = 'sent', sent_at = now(), delivery_state = 'accepted' WHERE id = $1`, [rpcDraft]);
assert.deepEqual(await regenerate([rpcItem(7, { topicFingerprint: 'v3' })]), { replaced: 0, kept: 1 });
assert.equal((await rows(rpcDraft))[1].topic_fingerprint, 'v2', 'sent history is kept');

// Deleting a draft removes its history; the table is not directly readable by clients.
await db.query('DELETE FROM newsletter_drafts WHERE id = $1', [preview]);
assert.equal((await rows(preview)).length, 0);
await db.exec('SET ROLE authenticated');
await assert.rejects(db.query('SELECT * FROM newsletter_content_history'), /permission denied|row-level security/);
await db.exec('RESET ROLE');
console.log('PASS: content-history migration is idempotent; pending/failed/delivered tracking; previews and tests kept apart; delivered rows immutable; legacy drafts create no history.');
await db.close();
