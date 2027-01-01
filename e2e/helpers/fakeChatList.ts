import { ME, person, uuid, type Source } from './fakeBackend';

// Several chats at once, whose members and messages a test can change. Shared by the web and mobile specs.
export const PAT = uuid(2);
export const SAM = uuid(3);
export type FakeChat = { id: string; name?: string; group?: boolean; genre?: string; members: string[]; messages: Record<string, unknown>[] };

const now = () => new Date().toISOString();
let next = 0;
export const say = (chat: string, sender: string, content: string, extra: Record<string, unknown> = {}) => {
  next += 1;
  return {
    id: uuid(5000 + next), chat_id: chat, sender_id: sender, content, is_encrypted: false, created_at: new Date(Date.now() - 600_000 + next * 1000).toISOString(),
    message_type: null, shared_event_id: null, shared_review_id: null, metadata: null, reply_to_id: null, ...extra,
  };
};

export function fakeChatList(chats: FakeChat[]): Record<string, Source> {
  return {
    users: [person(ME, 'Me Tester'), person(PAT, 'Pat Peer'), person(SAM, 'Sam Second')],
    chat_participants: () => chats.flatMap((c) => c.members.map((user_id) => ({
      chat_id: c.id, user_id, joined_at: now(), last_read_at: now(), notifications_muted: false, chats: { entity_type: c.genre ? 'genre' : null },
    }))),
    chats: () => chats.map((c) => ({
      id: c.id, chat_name: c.name ?? 'Direct Chat', is_group_chat: !!c.group, entity_type: c.genre ? 'genre' : null, entity_uuid: null, entity_id: c.genre ?? null,
      latest_message_id: null, group_admin_id: null, created_at: now(), updated_at: now(), messages: c.messages.at(-1) ?? null,
    })),
    messages: ({ url }) => {
      const all = chats.flatMap((c) => c.messages).reverse();
      const type = url.searchParams.get('message_type');
      return type ? all.filter((m) => `eq.${m.message_type}` === type) : all;
    },
  };
}
