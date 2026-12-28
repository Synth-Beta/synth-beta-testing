import type { SynthSupabaseClient } from './supabaseClientType';

export type FriendStatus = 'none' | 'pending_sent' | 'pending_received' | 'friends';

export interface FriendStatusResult {
  status: FriendStatus;
  /** The pending request to cancel (sent) or accept (received). */
  requestId: string | null;
}

type RelationshipRow = { id: string; user_id: string; status: string };

/**
 * How two people are connected. Throws when it cannot be read: "not friends" is an answer,
 * and a failed check must not offer "Add friend" to someone who is already a friend.
 */
export async function fetchFriendStatus(
  client: SynthSupabaseClient,
  selfId: string,
  otherId: string
): Promise<FriendStatusResult> {
  const { data, error } = await client
    .from('user_relationships')
    .select('id, user_id, status')
    .eq('relationship_type', 'friend')
    .in('status', ['pending', 'accepted'])
    .or(
      `and(user_id.eq.${selfId},related_user_id.eq.${otherId}),and(user_id.eq.${otherId},related_user_id.eq.${selfId})`
    );
  if (error) throw error;

  const rows = (data ?? []) as RelationshipRow[];
  // A friendship has a row each way, so an old pending row can sit beside an accepted one.
  if (rows.some(r => r.status === 'accepted')) return { status: 'friends', requestId: null };
  const pending = rows.find(r => r.status === 'pending');
  if (!pending) return { status: 'none', requestId: null };
  return {
    status: pending.user_id === selfId ? 'pending_sent' : 'pending_received',
    requestId: pending.id,
  };
}
