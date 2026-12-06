import { searchArtistsFuzzy, type SynthSupabaseClient } from '@synth/shared';
import {
  YEAR,
  sanitizeCommunityForClient,
  type Community,
  type Personality,
  type RankedItem,
} from './rewindData';

export async function fetchRewindCommunity(
  client: SynthSupabaseClient,
): Promise<{ community: Community; cutoffAt: string | null }> {
  const { data, error } = await client
    .from('synth_rewind_community_snapshots')
    .select('snapshot, cutoff_at')
    .eq('year', YEAR)
    .maybeSingle();
  if (error) throw error;
  if (!data?.snapshot) return { community: { artists: [], genres: [] }, cutoffAt: null };
  return {
    community: sanitizeCommunityForClient(data.snapshot as Community),
    cutoffAt: data.cutoff_at ? String(data.cutoff_at) : null,
  };
}

export async function searchRewindArtists(
  client: SynthSupabaseClient,
  query: string,
  signal: AbortSignal,
): Promise<RankedItem[]> {
  if (signal.aborted) return [];
  const rows = await searchArtistsFuzzy(client, query, 8);
  if (signal.aborted) return [];
  return rows.map((row) => ({
    id: String(row.id),
    label: String(row.name),
    imageUrl: row.image_url ? String(row.image_url) : undefined,
  }));
}

export async function saveRewindPersonality(
  client: SynthSupabaseClient,
  userId: string,
  personality: Personality,
): Promise<void> {
  const { error } = await client.from('user_synth_rewind').upsert(
    {
      user_id: userId,
      year: YEAR,
      personality,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,year' },
  );
  if (error) throw error;
}

export async function saveRewindBucket(
  client: SynthSupabaseClient,
  userId: string,
  artists: RankedItem[],
): Promise<void> {
  const bucket = artists.slice(0, 5).map(({ id, label, imageUrl }) => ({
    id,
    label,
    ...(imageUrl ? { imageUrl } : {}),
  }));
  const { error } = await client.from('user_synth_rewind').upsert(
    {
      user_id: userId,
      year: YEAR,
      bucket_artists: bucket,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,year' },
  );
  if (error) throw error;
}
