import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// One PRIVATE review on the test account with uneven category scores, written as that user
// (anon key, RLS applies). The DB derives `rating` from the categories.

const MARK = 'E2E private edit review (deleted after the test)';
export const RATING_COLS =
  'rating, artist_performance_rating, production_rating, venue_rating, location_rating, value_rating';

export const seedEnv = {
  email: process.env.E2E_EMAIL,
  password: process.env.E2E_PASSWORD,
  url: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  anon: process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY,
};
export const seedEnvMissing = () => Object.values(seedEnv).some((v) => !v);

export async function seedPrivateReview() {
  const db: SupabaseClient = createClient(seedEnv.url!, seedEnv.anon!, { auth: { persistSession: false } });
  const { data: auth, error: authErr } = await db.auth.signInWithPassword({
    email: seedEnv.email!,
    password: seedEnv.password!,
  });
  if (authErr || !auth.user) throw new Error(`test account sign-in failed: ${authErr?.message}`);
  const userId = auth.user.id;
  const cleanup = () => db.from('reviews').delete().eq('user_id', userId).eq('review_text', MARK);
  await cleanup();

  const { data: reviewed } = await db.from('reviews').select('artist_id').eq('user_id', userId);
  const skip = new Set((reviewed ?? []).map((r) => r.artist_id));
  const { data: artists } = await db.from('artists').select('id, name').order('id', { ascending: false }).limit(40);
  const artist = (artists ?? []).find((a) => !skip.has(a.id) && /^[A-Za-z][A-Za-z0-9 ]{3,30}$/.test(a.name));
  const { data: venue } = await db.from('venues').select('id').limit(1).single();
  if (!artist || !venue) throw new Error('no artist or venue to seed with');

  const { data: row, error } = await db
    .from('reviews')
    .insert({
      user_id: userId,
      artist_id: artist.id,
      venue_id: venue.id,
      Event_date: '2026-11-01',
      review_type: 'event',
      is_public: false,
      is_draft: false,
      was_there: true,
      artist_performance_rating: 5,
      production_rating: 4,
      venue_rating: 2,
      location_rating: 3,
      value_rating: 3.5,
      review_text: MARK,
    })
    .select('id')
    .single();
  if (error || !row) throw new Error(`seed insert failed: ${error?.message}`);
  const reviewId: string = row.id;
  const read = async () => {
    const { data, error: e } = await db.from('reviews').select(`${RATING_COLS}, updated_at, is_public`).eq('id', reviewId).single();
    if (e) throw new Error(e.message);
    return data as Record<string, unknown>;
  };
  return { reviewId, artistId: artist.id as string, venueId: venue.id as string, artistName: artist.name as string, read, cleanup };
}
