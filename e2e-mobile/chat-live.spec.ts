import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';
import { PAT, SAM, fakeChatList, say, type FakeChat } from '../e2e/helpers/fakeChatList';
import { fakeRealtime } from '../e2e/helpers/fakeRealtime';

// The Messages list while it is open, drafts, and chats someone has left. Everything is faked: no account, no live data.

const A = uuid(11);
const B = uuid(12);

async function open(page: Page, path: string, chats: FakeChat[], extra: { tables?: Record<string, Source>; rpcs?: Record<string, Source> } = {}) {
  const calls = await fakeBackend(page, { tables: { ...fakeChatList(chats), ...extra.tables }, rpcs: extra.rpcs });
  const live = await fakeRealtime(page);
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto(path);
  return { calls, live };
}
const pat = (): FakeChat => ({ id: A, members: [ME, PAT], messages: [say(A, PAT, 'Hi from Pat')] });

test('a new message shows in the open Messages list', async ({ page }) => {
  const chats = [pat()];
  const { live } = await open(page, '/chat', chats);
  await expect(page.getByText('Hi from Pat')).toBeVisible({ timeout: 20_000 });
  // One for the tab badge, one for the list.
  await expect.poll(() => live.listening('messages')).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  const message = say(A, PAT, 'Are you coming?');
  chats[0].messages.push(message);
  live.insert('messages', message);
  await expect(page.getByText('Are you coming?')).toBeVisible();
});

test('unsent text is still there after going back to the list', async ({ page }) => {
  await open(page, '/chat', [pat(), { id: B, members: [ME, SAM], messages: [say(B, SAM, 'Hi from Sam')] }]);
  await page.getByText('Pat Peer').last().click();
  const box = page.getByPlaceholder('Message...').last();
  await box.fill('a secret for Pat');
  await page.getByRole('button', { name: 'Back' }).last().click();
  await page.getByText('Sam Second').last().click();
  await expect(page.getByText('Hi from Sam').last()).toBeVisible();
  await expect(page.getByPlaceholder('Message...').last()).toHaveValue('');
  await page.getByRole('button', { name: 'Back' }).last().click();
  await page.getByText('Pat Peer').last().click();
  await expect(page.getByPlaceholder('Message...').last()).toHaveValue('a secret for Pat');
});

test('a chat the other person left keeps their name, says so, and offers a new chat', async ({ page }) => {
  const chats: FakeChat[] = [{ id: A, members: [ME], messages: [say(A, PAT, 'Bye')] }];
  const { calls } = await open(page, `/chat/${A}`, chats, { rpcs: {
    create_direct_chat: () => { chats.push({ id: B, members: [ME, PAT], messages: [] }); return B; },
  } });
  await expect(page.getByText("Pat Peer is no longer in this chat, so new messages here won't reach them.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Pat Peer', { exact: true }).first()).toBeVisible();
  await expect(page.getByPlaceholder('Message...')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/m-chat-left.png' });
  await page.getByLabel('More options').click();
  await expect(page.getByText('Block user')).toBeVisible();
  await page.mouse.click(40, 600);

  await page.getByRole('button', { name: 'Start a new chat' }).click();
  await expect(page.getByPlaceholder('Message...').last()).toBeVisible();
  await expect(page).toHaveURL(new RegExp(B));
  expect(calls.find((c) => c.name === 'rpc/create_direct_chat')?.body).toEqual({ user1_id: ME, user2_id: PAT });
});

test('the members page says when it cannot load or a request is not sent', async ({ page }) => {
  let down = true;
  const chats: FakeChat[] = [{ id: A, name: 'Trip one', group: true, members: [ME, PAT, SAM], messages: [] }];
  const members = fakeChatList(chats).chat_participants as (ctx: any) => unknown;
  await open(page, `/chat-members/${A}`, chats, {
    tables: { chat_participants: (ctx) => (down && ctx.url.search.includes('order=joined_at') ? fail() : members(ctx)) },
    rpcs: { create_friend_request: () => fail() },
  });
  await expect(page.getByText('Could not load members.')).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: 'test-results/m-chat-members-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Pat Peer')).toBeVisible();
  await page.getByText('Add Friend').first().click();
  await expect(page.getByText('Request not sent')).toBeVisible();
});

test('a reaction that fails says so', async ({ page }) => {
  await open(page, `/chat/${A}`, [pat()], { tables: { message_reactions: ({ request }) => (request.method() === 'POST' ? fail() : []) } });
  const bubble = page.getByText('Hi from Pat').last();
  await expect(bubble).toBeVisible({ timeout: 20_000 });
  await bubble.click({ delay: 700 });
  await page.getByLabel('React with 🔥').click();
  await expect(page.getByText('Could not add your reaction')).toBeVisible();
});
