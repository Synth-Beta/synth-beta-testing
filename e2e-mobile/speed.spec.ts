import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, inDays, ME, person, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';

// How much work the app asks for, against a pretend backend: needs no account.
const PEER = uuid(2);
const CHAT = uuid(3);
const now = new Date().toISOString();
const show = (n: number) => ({
  section: 'trending', id: uuid(n), score: 1, context: { event_type: 'trending', total_interest_count: 0 },
  payload: { id: uuid(n), title: `Show ${n}`, artist_name: `Artist ${n}`, artist_id: uuid(1000 + n), venue_name: 'The Anthem', venue_id: uuid(2000), venue_city: 'Washington', venue_state: 'DC', event_date: inDays(n) },
});
const tables: Record<string, Source> = {
  users: [person(ME, 'Me Tester'), person(PEER, 'Pat Peer')],
  chat_participants: [ME, PEER].map((id) => ({ chat_id: CHAT, user_id: id, joined_at: now, last_read_at: now, notifications_muted: false, chats: { entity_type: null } })),
  chats: [{ id: CHAT, chat_name: 'Direct Chat', is_group_chat: false, entity_type: null, entity_uuid: null, entity_id: null, latest_message_id: null, group_admin_id: null, created_at: now, updated_at: now, messages: null }],
};
const start = async (page: Page, rpcs: Record<string, Source> = {}) => {
  const calls = await fakeBackend(page, { tables, rpcs: { get_or_refresh_feed_v5_cached: [show(1), show(2)], ...rpcs } });
  await signInMobile(page);
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible({ timeout: 40_000 });
  return calls;
};
/** Waits until the app has asked for nothing new for a second. */
const settle = async (calls: unknown[]) => {
  for (let last = -1; last !== calls.length; await new Promise((r) => setTimeout(r, 1000))) last = calls.length;
};
/** Requests made more than once, word for word, since `from`. */
const repeats = (calls: Awaited<ReturnType<typeof fakeBackend>>, from: number) => {
  const seen = new Map<string, number>();
  for (const c of calls.slice(from)) {
    const key = `${c.method} ${c.name} ${c.search} ${JSON.stringify(c.body)}`.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'TIME');
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([key, n]) => `${n}x ${key.slice(0, 160)}`);
};

test('opening the app asks for each thing once', async ({ page }) => {
  const calls = await start(page);
  await settle(calls);
  const from = calls.length;
  await page.reload();
  await expect(page.getByText('Artist 1', { exact: true }).first()).toBeVisible({ timeout: 40_000 });
  await settle(calls);
  console.log(`requests on open: ${calls.length - from}`);
  // The app icon badge counts unread at launch, then Home does when it opens: twice, not five times.
  const badge = /^2x HEAD (user_relationships|notifications) \?select=id&/;
  expect(repeats(calls, from).filter((r) => !badge.test(r))).toEqual([]);
});

test('Messages and a chat each load once', async ({ page }) => {
  test.setTimeout(60_000);
  const calls = await start(page);
  await settle(calls);
  let from = calls.length;
  await page.getByRole('button', { name: 'Messages', exact: true }).last().click();
  const chat = page.getByText('No messages yet'); // the row's preview: Home also suggests Pat as a friend
  await expect(chat).toBeVisible();
  await settle(calls);
  console.log(`requests on Messages: ${calls.length - from}`);
  expect(repeats(calls, from)).toEqual([]);
  from = calls.length;
  await chat.click();
  await expect(page.getByPlaceholder('Message...')).toBeVisible();
  await settle(calls);
  console.log(`requests on chat: ${calls.length - from}`);
  expect(calls.slice(from).filter((c) => c.name === 'messages')).toHaveLength(1);
});

test('slow friend suggestions do not hold back the shows', async ({ page }) => {
  let answered = false;
  await start(page, {
    get_second_degree_connections: async () => {
      await new Promise((r) => setTimeout(r, 15_000));
      answered = true;
      return [];
    },
  });
  expect(answered).toBe(false);
});
