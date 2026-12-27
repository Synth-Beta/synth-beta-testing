import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, person, signInWeb, type Source } from './helpers/fakeBackend';
import { fakeRealtime } from './helpers/fakeRealtime';
import { CHAT, PEER, fakeThread, message } from './helpers/fakeThread';

// Things people do in a chat. Sign-in, database and live updates are faked: no account, no live data.

async function open(page: Page, messages = [message(1, PEER)], extra: { tables?: Record<string, Source>; rpcs?: Record<string, Source>; leave?: () => unknown } = {}) {
  const calls = await fakeBackend(page, { tables: { ...fakeThread(messages, extra.leave), ...extra.tables }, rpcs: extra.rpcs });
  const live = await fakeRealtime(page);
  await signInWeb(page);
  await page.getByRole('button', { name: /^(messages|chats?)\b/i }).first().click();
  return { calls, live };
}
const openPat = (page: Page) => page.getByText('Pat Peer').first().click();

test('removing a chat leaves it for me and never deletes it for the other person', async ({ page }) => {
  let failures = 1;
  const { calls } = await open(page, undefined, { leave: () => (failures-- > 0 ? fail() : undefined) });
  await openPat(page);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Remove Chat' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove chat confirmation' });
  await expect(dialog.getByText('Other people in the chat keep it.')).toBeVisible();

  // The first attempt fails: say so in the dialog and keep the chat.
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Could not remove this chat. Please try again.');
  await page.screenshot({ path: 'test-results/chat-remove.png' });
  await dialog.getByRole('button', { name: 'Remove' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Pat Peer')).toHaveCount(0);

  const deletes = calls.filter((c) => c.method === 'DELETE' && /^chat/.test(c.name)).map((c) => `${c.name} ${c.search}`);
  const leave = `chat_participants ?chat_id=eq.${CHAT}&user_id=eq.${ME}`;
  expect(deletes).toEqual([leave, leave]);
});

test('a message that arrives while the chat is open is marked read', async ({ page }) => {
  const messages = [message(1, PEER)];
  const { calls, live } = await open(page, messages);
  await openPat(page);
  await expect(page.getByText('Message 1', { exact: true })).toBeVisible();
  const reads = () => calls.filter((c) => c.name === 'rpc/mark_chat_as_read').length;
  await expect.poll(reads).toBeGreaterThan(0);
  await expect.poll(() => live.listening('messages')).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  const before = reads();

  messages.push(message(2, PEER));
  live.insert('messages', messages[1]);
  await expect(page.getByText('Message 2', { exact: true })).toBeVisible();
  await expect.poll(reads).toBe(before + 1);
});

test('a new message does not pull someone away from older messages', async ({ page }) => {
  const messages = Array.from({ length: 60 }, (_, i) => message(i + 1, i % 2 ? ME : PEER));
  const { live } = await open(page, messages);
  await openPat(page);
  const thread = page.getByLabel('Chat messages', { exact: true });
  await expect(page.getByText('Message 60', { exact: true })).toBeInViewport();
  await expect.poll(() => live.listening('messages')).toBeGreaterThan(1);
  await page.waitForTimeout(500);

  await thread.evaluate((el) => { el.scrollTop = 0; });
  await expect(page.getByText('Message 1', { exact: true })).toBeInViewport();
  messages.push(message(61, PEER));
  live.insert('messages', messages[60]);
  await expect(page.getByText('Message 61', { exact: true })).toBeAttached();
  await page.waitForTimeout(300);
  await expect(page.getByText('Message 1', { exact: true })).toBeInViewport();

  // Back at the bottom, new messages are followed again.
  await thread.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(100);
  messages.push(message(62, PEER));
  live.insert('messages', messages[61]);
  await expect(page.getByText('Message 62', { exact: true })).toBeInViewport();
});

test('a photo or mute that fails says so in the chat', async ({ page }) => {
  await open(page, undefined, { tables: {
    chat_participants: ({ request }) => (request.method() === 'PATCH' ? fail() : [ME, PEER].map((id) => ({ chat_id: CHAT, user_id: id }))),
  } });
  await page.route('**/storage/v1/**', (route) => route.fulfill({ status: 500, json: { message: 'down' } }));
  await openPat(page);
  await page.locator('input[type=file]').setInputFiles({ name: 'show.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert').filter({ hasText: 'Photo not sent. Please try again.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-photo-failed.png' });

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: /mute/i }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not update notifications for this chat.' })).toBeVisible();
});

test('a photo that cannot be loaded says so instead of leaving a gap', async ({ page }) => {
  await page.route('**/storage/v1/**', (route) => route.fulfill({ status: 500, json: { message: 'down' } }));
  await open(page, [message(1, PEER, { message_type: 'image', content: '[Image]', metadata: { storage_path: `${PEER}/1.jpg` } })]);
  await openPat(page);
  await expect(page.getByText('Photo could not be loaded')).toBeVisible();
});

test('a chat that cannot be started keeps the picker open and says so', async ({ page }) => {
  await open(page, undefined, {
    tables: {
      user_relationships: [{ id: 'f1', user_id: ME, related_user_id: PEER, relationship_type: 'friend', status: 'accepted', created_at: new Date().toISOString() }],
      friends: [{ id: 'f1', user1_id: ME, user2_id: PEER, created_at: new Date().toISOString() }],
    },
    rpcs: { create_direct_chat: () => fail(400, { code: 'P0001', message: 'Error creating direct chat: nope' }) },
  });
  await page.getByRole('button', { name: 'New chat' }).click();
  await page.locator('p', { hasText: 'Pat Peer' }).last().click();
  await page.getByRole('button', { name: 'Start Chat' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not start the chat. Please try again.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Chat' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/chat-start-failed.png' });
});
