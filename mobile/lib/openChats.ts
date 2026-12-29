/** Which chats are on screen, so a push about one of them does not cover the message it announces. */
const open = new Set<{ chatId: string }>();

/** Call when a chat gains focus; run the returned function when it loses focus. */
export function chatOnScreen(chatId: string): () => void {
  // One entry per screen: the same chat can be in the stack twice.
  const entry = { chatId };
  open.add(entry);
  return () => { open.delete(entry); };
}

export function isPushForChatOnScreen(data: Record<string, unknown> | null | undefined): boolean {
  if (data?.type !== 'chat_message' && data?.type !== 'message') return false;
  return [...open].some((entry) => entry.chatId === String(data.chat_id ?? ''));
}
