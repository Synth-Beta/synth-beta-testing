import { supabase } from '@/integrations/supabase/client';

export interface MusicTasteSummary {
  topArtists: Array<{ name: string; popularity?: number }>;
  topGenres: Array<{ genre: string; count: number }>;
  totalListeningHours?: number;
  description: string;
  serviceType?: 'spotify' | 'apple-music' | 'unknown';
  lastUpdated?: string | null;
}

function normalizeGenre(genre: string): string {
  return genre.trim().toLowerCase();
}

function generateDescription(topArtists: string[], topGenres: string[]): string {
  if (topArtists.length === 0 && topGenres.length === 0) return 'No listening data yet. Connect a streaming service to showcase your music taste.';
  const primary = topArtists.slice(0, 3);
  const genreLine = topGenres.slice(0, 3);
  const vibe = genreLine.length > 0 ? genreLine.join(', ') : 'eclectic vibes';
  if (primary.length > 0) {
    return `Into ${vibe}, with frequent plays of ${primary.join(', ')}.`;
  }
  return `Shows strong ${vibe} tendencies across recent listening.`;
}

export class MusicTasteService {
  static async getUserMusicTaste(userId: string): Promise<MusicTasteSummary> {
    // `interactions` has no metadata column, so taste comes from the computed
    // preferences (genres) and the artists they follow.
    try {
      const [prefs, follows] = await Promise.all([
        supabase.from('user_preferences').select('top_genres').eq('user_id', userId).maybeSingle(),
        supabase
          .from('artist_follows')
          .select('artists(name)')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(10),
      ]);
      if (prefs.error && follows.error) throw prefs.error;

      const topGenres = ((prefs.data?.top_genres as string[] | null) ?? [])
        .map(normalizeGenre)
        .filter(Boolean)
        .slice(0, 10)
        .map((genre, index, all) => ({ genre, count: all.length - index }));

      // artist_id is a single FK, so PostgREST returns one object (generated types say array).
      const topArtists = ((follows.data as unknown as Array<{ artists: { name: string } | null }> | null) ?? [])
        .map((row) => row.artists?.name)
        .filter((name): name is string => Boolean(name))
        .map((name) => ({ name }));

      const description = generateDescription(topArtists.map(a => a.name), topGenres.map(g => g.genre));

      return {
        topArtists,
        topGenres,
        totalListeningHours: undefined,
        description,
        serviceType: 'unknown',
        lastUpdated: null,
      };
    } catch {
      return {
        topArtists: [],
        topGenres: [],
        description: 'No listening data yet. Connect a streaming service to showcase your music taste.',
        totalListeningHours: undefined,
        serviceType: 'unknown',
        lastUpdated: null,
      };
    }
  }
}

export const musicTasteService = MusicTasteService;


