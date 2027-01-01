const CHAT_TYPES = ['message', 'chat_message', 'group_chat_invite'];

type PushedRow = { type?: string | null; data?: Record<string, unknown> | null };

/**
 * How many of the pushes just sent count towards this one's burst limit. A chat is only held
 * back by its own pushes, and other alerts only by other alerts. With one shared count, a busy
 * conversation swallowed the first message from someone else, and that chat then stayed silent
 * until read, because later messages update the same notification and never push again.
 */
export function burstCountFor(record: PushedRow, recentlyPushed: PushedRow[]): number {
  const isChat = (row: PushedRow) => CHAT_TYPES.includes(row.type ?? '');
  const chatId = (row: PushedRow) => String(row.data?.chat_id ?? '');
  return recentlyPushed.filter((row) =>
    isChat(record) ? isChat(row) && chatId(row) === chatId(record) : !isChat(row)
  ).length;
}
