import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Seeds one public review with an opener on the dedicated test account, for the web and the
// Expo opener specs. Each spec deletes its review afterward (cleanupOpenerReview).

export const E2E_OPENER_MARK = 'E2E opener test review (deleted after the test)';

export const openerEnv = {
  email: process.env.E2E_EMAIL,
  password: process.env.E2E_PASSWORD,
  url: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  anon: process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY,
};

export const openerEnvMissing = () => Object.values(openerEnv).some((v) => !v);

export interface OpenerSeed {
  admin: SupabaseClient;
  userId: string;
  reviewId: string;
  headliner: { id: string; name: string };
  opener: { id: string; name: string };
}

export async function seedOpenerReview(): Promise<OpenerSeed> {
  const anon = createClient(openerEnv.url!, openerEnv.anon!, { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await anon.auth.signInWithPassword({
    email: openerEnv.email!,
    password: openerEnv.password!,
  });
  if (authErr || !auth.user) throw new Error(`test account sign-in failed: ${authErr?.message}`);
  const userId = auth.user.id;
  const admin = createClient(openerEnv.url!, openerEnv.service!, { auth: { persistSession: false } });

  await admin.from('users').update({ onboarding_completed: true, tour_completed: true }).eq('user_id', userId);
  await admin.from('reviews').delete().eq('user_id', userId).eq('review_text', E2E_OPENER_MARK);

  // Two catalog artists the test account has not reviewed, and any venue.
  const { data: reviewed } = await admin.from('reviews').select('artist_id').eq('user_id', userId);
  const skip = new Set((reviewed ?? []).map((r) => r.artist_id));
  const { data: artists, error: aErr } = await admin
    .from('artists')
    .select('id, name')
    .not('name', 'is', null)
    .order('id')
    .limit(40);
  if (aErr) throw new Error(`artists lookup failed: ${aErr.message}`);
  const usable = (artists ?? []).filter((a) => !skip.has(a.id) && /^[A-Za-z][A-Za-z0-9 ]{3,30}$/.test(a.name));
  if (usable.length < 2) throw new Error('need two catalog artists with plain names');
  const [headliner, opener] = usable;
  const { data: venue, error: vErr } = await admin.from('venues').select('id').limit(1).single();
  if (vErr || !venue) throw new Error(`venue lookup failed: ${vErr?.message}`);

  // The DB itself must refuse an opener that is also the headliner.
  const same = await admin.from('reviews').insert({
    user_id: userId, artist_id: headliner.id, venue_id: venue.id, Event_date: '2026-11-01', review_type: 'event',
    is_public: false, is_draft: false, review_text: E2E_OPENER_MARK, opener_artist_id: headliner.id, opener_rating: 4,
  });
  if (same.error?.code !== '23514') {
    await admin.from('reviews').delete().eq('user_id', userId).eq('review_text', E2E_OPENER_MARK);
    throw new Error(`expected reviews_opener_check to reject headliner as opener, got ${same.error?.code ?? 'insert ok'}`);
  }

  const { data: row, error } = await admin
    .from('reviews')
    .insert({
      user_id: userId,
      artist_id: headliner.id,
      venue_id: venue.id,
      Event_date: '2026-11-01',
      review_type: 'event',
      is_public: true,
      is_draft: false,
      was_there: true,
      artist_performance_rating: 4,
      production_rating: 4,
      venue_rating: 4,
      location_rating: 4,
      value_rating: 4,
      review_text: E2E_OPENER_MARK,
      opener_artist_id: opener.id,
      opener_rating: 4.5,
      opener_feedback: 'E2E opener note',
    })
    .select('id')
    .single();
  if (error || !row) throw new Error(`seed insert failed: ${error?.message}`);
  return { admin, userId, reviewId: row.id, headliner, opener };
}

export async function readOpener(seed: OpenerSeed) {
  const { data, error } = await seed.admin
    .from('reviews')
    .select('rating, opener_artist_id, opener_rating, opener_feedback')
    .eq('id', seed.reviewId)
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function cleanupOpenerReview(seed: OpenerSeed | undefined) {
  if (!seed) return;
  await seed.admin.from('reviews').delete().eq('user_id', seed.userId).eq('review_text', E2E_OPENER_MARK);
}
