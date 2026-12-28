import { ME, fail, person, uuid, type Source } from './fakeBackend';

// One direct chat with Pat Peer, shared by the web and mobile chat specs.
export const PEER = uuid(2);
export const CHAT = uuid(3);
export type ChatState = { listDown?: boolean; threadDown?: boolean; sendDown?: boolean; sendDelayMs?: number; sent: any[] };

export function fakeChat(state: ChatState): Record<string, Source> {
  const now = new Date().toISOString();
  const message = (n: number, sender: string, content: string) => ({
    id: uuid(100 + n), chat_id: CHAT, sender_id: sender, content, is_encrypted: false, created_at: new Date(Date.now() - 60_000 + n * 1000).toISOString(),
    message_type: null, shared_event_id: null, shared_review_id: null, metadata: null, reply_to_id: null,
  });
  return {
    users: [person(ME, 'Me Tester'), person(PEER, 'Pat Peer')],
    chat_participants: () => (state.listDown ? fail() : [ME, PEER].map((id) => ({
      chat_id: CHAT, user_id: id, joined_at: now, last_read_at: now, is_admin: false, notifications_muted: false, chats: { entity_type: null },
      users: person(id, id === ME ? 'Me Tester' : 'Pat Peer'),
    }))),
    chats: [{
      id: CHAT, chat_name: 'Direct Chat', is_group_chat: false, entity_type: null, entity_uuid: null, entity_id: null, latest_message_id: uuid(101),
      group_admin_id: null, created_at: now, updated_at: now, messages: message(1, PEER, 'Going to the show?'),
    }],
    messages: async ({ request, body }) => {
      if (request.method() !== 'POST') {
        return state.threadDown ? fail() : [...state.sent.map((m, i) => ({ ...message(10 + i, ME, ''), ...m })).reverse(), message(1, PEER, 'Going to the show?')];
      }
      if (state.sendDelayMs) await new Promise((r) => setTimeout(r, state.sendDelayMs));
      if (state.sendDown) return fail();
      state.sent.push(Array.isArray(body) ? body[0] : body);
      return undefined;
    },
  };
}
