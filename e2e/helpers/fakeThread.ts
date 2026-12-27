import { ME, person, uuid, type Source } from './fakeBackend';

// A direct chat with Pat Peer whose messages a test can change. Shared by the web and mobile specs.
export const PEER = uuid(2);
export const CHAT = uuid(3);

export const message = (n: number, sender: string, extra: Record<string, unknown> = {}) => ({
  id: uuid(1000 + n), chat_id: CHAT, sender_id: sender, content: `Message ${n}`, is_encrypted: false,
  created_at: new Date(Date.now() - 3_600_000 + n * 1000).toISOString(),
  message_type: null, shared_event_id: null, shared_review_id: null, metadata: null, reply_to_id: null, ...extra,
});

/** `messages` is oldest first. Removing yourself empties the chat list, as on the real server. */
export function fakeThread(messages: Record<string, unknown>[], leave: () => unknown = () => undefined): Record<string, Source> {
  const now = new Date().toISOString();
  let member = true;
  return {
    users: [person(ME, 'Me Tester'), person(PEER, 'Pat Peer')],
    chat_participants: ({ request }) => {
      if (request.method() === 'DELETE') {
        const failure = leave();
        member = !!failure;
        return failure;
      }
      return !member ? [] : [ME, PEER].map((id) => ({
        chat_id: CHAT, user_id: id, joined_at: now, last_read_at: now, is_admin: false, notifications_muted: false, chats: { entity_type: null },
      }));
    },
    chats: () => (member ? [{
      id: CHAT, chat_name: 'Direct Chat', is_group_chat: false, entity_type: null, entity_uuid: null, entity_id: null, latest_message_id: null,
      group_admin_id: null, created_at: now, updated_at: now, messages: null,
    }] : []),
    messages: () => [...messages].reverse(),
  };
}
