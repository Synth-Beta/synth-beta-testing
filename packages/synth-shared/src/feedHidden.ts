/**
 * What a person's Home feed leaves out: shows they already saved and artists they hid.
 * The ranked feed skips these on the server, but it can be served from an older cached copy, and
 * friends' shows, bucket-list shows and the backup feed never check. So both apps filter on screen.
 */
import type { SynthSupabaseClient } from './supabaseClientType';

export interface FeedHidden {
  savedEventIds: Set<string>;
  artistIds: Set<string>;
}

export const NOTHING_HIDDEN: FeedHidden = { savedEventIds: new Set(), artistIds: new Set() };

/** Never rejects: a failed lookup hides nothing rather than blocking the feed. */
export async function fetchFeedHidden(client: SynthSupabaseClient, userId: string): Promise<FeedHidden> {
  const ids = async (table: string, column: string, savedOnly = false): Promise<Set<string>> => {
    try {
      const query = client.from(table).select(column).eq('user_id', userId);
      const { data, error } = await (savedOnly ? query.in('relationship_type', ['interested', 'going', 'maybe']) : query);
      if (error) throw error;
      return new Set(((data ?? []) as Record<string, unknown>[]).map((row) => String(row[column])));
    } catch (error) {
      console.warn(`[feedHidden] ${table} lookup failed`, error);
      return new Set();
    }
  };
  const [savedEventIds, artistIds] = await Promise.all([
    ids('user_event_relationships', 'event_id', true),
    ids('user_artist_exclusions', 'artist_id'),
  ]);
  return { savedEventIds, artistIds };
}

export function isHiddenFromFeed(hidden: FeedHidden, eventId: string, artistId?: string | null): boolean {
  return hidden.savedEventIds.has(eventId) || (!!artistId && hidden.artistIds.has(artistId));
}
