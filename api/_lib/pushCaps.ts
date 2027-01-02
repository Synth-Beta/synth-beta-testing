/**
 * How many pushes one person can get. Every notification still appears in the app.
 *
 * Both caps count pushes that were really sent. Counting notifications instead meant that anyone
 * getting 3 or more a day stopped getting pushes altogether: the ones that were held back
 * kept them over the limit for good.
 */
export const CHAT_TYPES = ['message', 'chat_message', 'group_chat_invite'];
// Retention pushes are already once-per-user by their own crons; the daily cap must never drop them.
const DAILY_CAP_EXEMPT = ['week1_nudge', 'event_reminder_day_after'];
export const BURST_WINDOW_MS = 2 * 60 * 1000;
const BURST_CAP = 2;
const DAILY_CAP = 3;

export interface CapRow {
  id: string;
  type: string | null;
  created_at: string;
  chat_id?: string | null;
}

/**
 * Why this push must be held back, or null to send it.
 * @param rows this person's notifications from the last 24 hours
 * @param sentAt notification id -> when its push went out, for the last 24 hours
 */
export function pushCapReached(
  record: CapRow,
  rows: CapRow[],
  sentAt: Map<string, string>,
  now: number,
): 'burst-cap-reached' | 'daily-cap-reached' | null {
  const type = record.type ?? '';
  const isChat = CHAT_TYPES.includes(type);
  const others = rows.filter((r) => r.id !== record.id);
  const sentLately = (r: CapRow) => sentAt.has(r.id) && now - Date.parse(sentAt.get(r.id)!) < BURST_WINDOW_MS;

  // A chat only competes with itself. Its later messages update this same notification without
  // pushing, so holding this one back would silence that chat until it is opened.
  const rivals = isChat
    ? others.filter((r) => r.type === type && !!record.chat_id && r.chat_id === record.chat_id)
    : others.filter((r) => !CHAT_TYPES.includes(r.type ?? '') && r.type !== 'friend_accepted');
  if (rivals.filter(sentLately).length >= BURST_CAP) return 'burst-cap-reached';
  if (isChat || DAILY_CAP_EXEMPT.includes(type)) return null;

  // Several created together are handled at the same moment, before any is logged as sent, so the
  // ones ahead of this one count too.
  const at = Date.parse(record.created_at);
  const ahead = (r: CapRow) => {
    const gap = at - Date.parse(r.created_at);
    return gap < BURST_WINDOW_MS && (gap > 0 || (gap === 0 && r.id < record.id));
  };
  return rivals.filter((r) => sentAt.has(r.id) || ahead(r)).length >= DAILY_CAP ? 'daily-cap-reached' : null;
}
