/**
 * Computes and upserts the sanitized Synth Rewind 2026 community snapshot.
 *   npx tsx scripts/compute-rewind-2026-community.ts
 */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import {
  computeRewind2026Community,
  sanitizeCommunityForClient,
  REWIND_SNAPSHOT_CUTOFF_UTC,
} from '../api/_lib/rewindCommunity';
import { YEAR } from '../src/features/synth-rewind/rewindData';

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')]; }),
);
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const computed = await computeRewind2026Community(db, REWIND_SNAPSHOT_CUTOFF_UTC);
const snapshot = sanitizeCommunityForClient(computed.community);
const { error } = await db.from('synth_rewind_community_snapshots').upsert({
  year: YEAR,
  snapshot,
  cutoff_at: computed.cutoffAt,
  computed_at: new Date().toISOString(),
});
if (error) throw new Error(error.message);
console.log(JSON.stringify({
  ok: true,
  year: YEAR,
  cutoffAt: computed.cutoffAt,
  artists: snapshot.artists.map((a) => a.label),
  genres: snapshot.genres.map((g) => g.label),
  peakMonth: snapshot.peakMonth ?? null,
  venues: (snapshot.venues ?? []).map((v) => v.label),
}, null, 2));
console.log('Note: contributing user totals are not logged by design.');
