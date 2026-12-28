/**
 * Profile header counts — one definition for web + Expo profile surfaces.
 */
import type { SynthSupabaseClient } from './supabaseClientType';

export interface ProfileStatsSummary {
  /**
   * Matches web ProfileView “Events” pill: non-draft reviews where user attended
   * (`was_there`) or wrote non–attendance-only text (`review_text`).
   */
  reviewed_events_count: number;
  artist_count: number;
  venue_count: number;
  friend_count: number;
  /** Artists + venues the user follows (profile “Following” stat). */
  following_count: number;
}

/** Matches web ProfileView “Events” pill row filter (was_there, text review, or rated). */
const REVIEW_PILL_COUNT_OR =
  'was_there.eq.true,and(review_text.neq.ATTENDANCE_ONLY,review_text.not.is.null),rating.gt.0';

/** Throws when a count cannot be read, so callers never show a failed load as "0 friends". */
export async function fetchProfileStatsSummary(
  client: SynthSupabaseClient,
  userId: string
): Promise<ProfileStatsSummary> {
  const results = await Promise.all([
    // A friendship is stored as a row each way, so counting rows showed every friend twice.
    client
      .from('user_relationships')
      .select('user_id, related_user_id')
      .eq('relationship_type', 'friend')
      .eq('status', 'accepted')
      .or(`user_id.eq.${userId},related_user_id.eq.${userId}`),
    client
      .from('reviews')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_draft', false)
      .or(REVIEW_PILL_COUNT_OR),
    client
      .from('artist_follows')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId),
    client
      .from('user_venue_relationships')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId),
  ]);
  for (const r of results) if (r.error) throw r.error;
  const [friendRes, reviewCountRes, artistFollows, venueFollows] = results;

  const friends = new Set(
    ((friendRes.data ?? []) as { user_id: string; related_user_id: string }[]).map(r =>
      r.user_id === userId ? r.related_user_id : r.user_id
    )
  );
  friends.delete(userId);

  return {
    reviewed_events_count: reviewCountRes.count ?? 0,
    artist_count: 0,
    venue_count: 0,
    friend_count: friends.size,
    following_count: (artistFollows.count ?? 0) + (venueFollows.count ?? 0),
  };
}
