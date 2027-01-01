/** Who in a chat is already your friend, for the members page on web and mobile. */

import type { SynthSupabaseClient } from './supabaseClientType';

export type ChatMemberFriendStatus = 'none' | 'pending' | 'friends';

export interface ChatMemberFriendStatuses {
  statusByUserId: Record<string, ChatMemberFriendStatus>;
  /** Only requests you sent; those are the ones you can cancel. */
  pendingRequestIdByUserId: Record<string, string>;
}

/**
 * Null when the lookup failed, so a friend is never offered "Add Friend" by mistake.
 * Reads your own relationships rather than listing every member in the request: a genre room
 * has too many members to fit in a URL.
 */
export async function loadMemberFriendStatuses(
  client: SynthSupabaseClient,
  currentUserId: string,
  memberIds: string[]
): Promise<ChatMemberFriendStatuses | null> {
  const statusByUserId: Record<string, ChatMemberFriendStatus> = {};
  const pendingRequestIdByUserId: Record<string, string> = {};
  for (const id of memberIds) if (id && id !== currentUserId) statusByUserId[id] = 'none';
  if (Object.keys(statusByUserId).length === 0) return { statusByUserId, pendingRequestIdByUserId };

  const mine = (column: 'user_id' | 'related_user_id') =>
    client
      .from('user_relationships')
      .select('id, user_id, related_user_id, status')
      .eq(column, currentUserId)
      .eq('relationship_type', 'friend')
      .in('status', ['pending', 'accepted']);
  const [sent, received] = await Promise.all([mine('user_id'), mine('related_user_id')]);
  if (sent.error || received.error) return null;

  const apply = (row: { id: string; status: string }, otherId: string, sentByMe: boolean) => {
    if (!(otherId in statusByUserId) || statusByUserId[otherId] === 'friends') return;
    if (row.status === 'accepted') {
      statusByUserId[otherId] = 'friends';
      delete pendingRequestIdByUserId[otherId];
      return;
    }
    statusByUserId[otherId] = 'pending';
    if (sentByMe && row.id) pendingRequestIdByUserId[otherId] = String(row.id);
  };
  for (const row of sent.data || []) apply(row, String(row.related_user_id), true);
  for (const row of received.data || []) apply(row, String(row.user_id), false);

  return { statusByUserId, pendingRequestIdByUserId };
}
