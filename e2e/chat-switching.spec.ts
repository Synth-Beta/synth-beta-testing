import { test, expect, type Page } from '@playwright/test';
import { ME, fail, fakeBackend, inDays, signInWeb, uuid, type Source } from './helpers/fakeBackend';
import { PAT, SAM, fakeChatList, say, type FakeChat } from './helpers/fakeChatList';

// Moving between chats, and chats someone has left. Everything is faked: no account, no live data.

const A = uuid(11);
const B = uuid(12);
const direct = (id: string, other: string, text: string): FakeChat => ({ id, members: [ME, other], messages: [say(id, other, text)] });
const group = (id: string, name: string, messages: Record<string, unknown>[] = []): FakeChat => ({ id, name, group: true, members: [ME, PAT, SAM], messages });

async function open(page: Page, chats: FakeChat[], extra: { tables?: Record<string, Source>; rpcs?: Record<string, Source> } = {}) {
  const calls = await fakeBackend(page, { tables: { ...fakeChatList(chats), ...extra.tables }, rpcs: extra.rpcs });
  await signInWeb(page);
  await page.getByRole('button', { name: /^(messages|chats?)\b/i }).first().click();
  return calls;
}
const row = (page: Page, name: string) => page.locator('#chat-list-panel').getByRole('heading', { name });
const box = (page: Page) => page.getByPlaceholder('Type a message...');

test('unsent text stays with its own chat', async ({ page }) => {
  await open(page, [direct(A, PAT, 'Hi from Pat'), direct(B, SAM, 'Hi from Sam')]);
  await row(page, 'Pat Peer').click();
  await box(page).fill('a secret for Pat');
  await row(page, 'Sam Second').click();
  await expect(page.locator('#chat-thread-panel').getByText('Hi from Sam', { exact: true })).toBeVisible();
  await expect(box(page)).toHaveValue('');
  await row(page, 'Pat Peer').click();
  await expect(box(page)).toHaveValue('a secret for Pat');
});

test('a message that fails after you moved on goes back to the chat it was for', async ({ page }) => {
  const chats = [direct(A, PAT, 'Hi from Pat'), direct(B, SAM, 'Hi from Sam')];
  const read = fakeChatList(chats).messages as (ctx: any) => unknown;
  await open(page, chats, { tables: { messages: async (ctx) => {
    if (ctx.request.method() !== 'POST') return read(ctx);
    await new Promise((r) => setTimeout(r, 1500));
    return fail();
  } } });
  await row(page, 'Pat Peer').click();
  await box(page).fill('see you at eight');
  await box(page).press('Enter');
  await row(page, 'Sam Second').click();
  await page.waitForTimeout(2000);
  await expect(box(page)).toHaveValue('');
  await row(page, 'Pat Peer').click();
  await expect(box(page)).toHaveValue('see you at eight');
});

test('a chat the other person left keeps their name, says so, and offers a new chat', async ({ page }) => {
  const chats: FakeChat[] = [{ id: A, members: [ME], messages: [say(A, PAT, 'Bye')] }];
  const calls = await open(page, chats, { rpcs: {
    create_direct_chat: () => { chats.push({ id: B, members: [ME, PAT], messages: [] }); return B; },
  } });
  await row(page, 'Pat Peer').click();
  const thread = page.locator('#chat-thread-panel');
  await expect(thread.getByText("Pat Peer is no longer in this chat, so new messages here won't reach them.")).toBeVisible();
  await expect(box(page)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/chat-left.png' });
  // Changing between phone and desktop layout closes the open chat, so open it again.
  await page.setViewportSize({ width: 390, height: 844 });
  await row(page, 'Pat Peer').click();
  await expect(thread.getByRole('button', { name: 'Start a new chat' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/chat-left-phone.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await row(page, 'Pat Peer').click();
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Block User' })).toBeVisible();
  await page.keyboard.press('Escape');

  await thread.getByRole('button', { name: 'Start a new chat' }).click();
  await expect(box(page)).toBeVisible();
  expect(calls.find((c) => c.name === 'rpc/create_direct_chat')?.body).toEqual({ user1_id: ME, user2_id: PAT });
});

test("one group's shared show is not offered in the next group's menu", async ({ page }) => {
  const event = { id: uuid(50), title: 'Big Show', event_date: inDays(3), images: null, artist_name_normalized: 'Band', venue_name_normalized: 'Hall' };
  const calls = await open(page, [
    group(A, 'Trip one', [say(A, PAT, 'Look', { message_type: 'event_share', shared_event_id: event.id })]),
    group(B, 'Trip two', [say(B, PAT, 'Hello two')]),
  ], { tables: { events_with_artist_venue: [event] } });
  const viewEvent = page.getByRole('menuitem', { name: 'View Event' });
  await row(page, 'Trip one').click();
  await expect.poll(() => calls.filter((c) => c.name === 'events_with_artist_venue').length).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(viewEvent).toBeVisible();
  await page.keyboard.press('Escape');

  await row(page, 'Trip two').click();
  await expect(page.locator('#chat-thread-panel').getByText('Hello two', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'More options' }).click();
  await expect(page.getByRole('menuitem', { name: 'View Users' })).toBeVisible();
  await expect(viewEvent).toHaveCount(0);
});

test('a muted Scene Guide still shows as muted when the room is opened again', async ({ page }) => {
  await open(page, [{ ...group(A, 'Rock room', [say(A, PAT, 'Hello')]), genre: 'rock' }], {
    tables: { ai_scene_guide_room_prefs: [{ user_id: ME, room_id: A, mute_ai_guides: true }] },
  });
  await row(page, 'Rock room').click();
  await expect(page.getByRole('button', { name: 'Guides muted' })).toBeVisible();
});

test('the members page says when it cannot load or a request is not sent', async ({ page }) => {
  let down = true;
  const chats = [group(A, 'Trip one', [say(A, PAT, 'Hello')])];
  const members = fakeChatList(chats).chat_participants as (ctx: any) => unknown;
  await open(page, chats, {
    tables: { chat_participants: (ctx) => (down && ctx.url.search.includes('order=joined_at') ? fail() : members(ctx)) },
    rpcs: { create_friend_request: () => fail() },
  });
  await row(page, 'Trip one').click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'View Users' }).click();
  await expect(page.getByText('Could not load members')).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-members-failed.png' });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Add Pat Peer as a friend' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Request not sent. Please try again.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-members-add-failed.png' });
});

test("opening a community from another group's members page shows its messages", async ({ page }) => {
  await open(page, [group(A, 'Trip one', [say(A, PAT, 'Hello one')]), { ...group(B, 'Rock room', [say(B, PAT, 'Hello rock')]), genre: 'rock' }], {
    rpcs: { get_genre_chat_member_counts: () => [{ entity_id: 'rock', chat_id: B, member_count: 3 }] },
  });
  await row(page, 'Trip one').click();
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'View Users' }).click();
  await expect(page.getByText('Members', { exact: true })).toBeVisible();
  await page.getByRole('region', { name: 'Communities' }).getByRole('button', { name: 'Open' }).first().click();
  await expect(page.locator('#chat-thread-panel').getByText('Hello rock', { exact: true })).toBeVisible();
});

test('copying confirms, and a reaction that fails says so', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, [direct(A, PAT, 'Hi from Pat')], { tables: {
    message_reactions: ({ request }) => (request.method() === 'POST' ? fail() : []),
  } });
  await row(page, 'Pat Peer').click();
  const bubble = page.locator('#chat-thread-panel').getByText('Hi from Pat', { exact: true });
  await bubble.click({ button: 'right' });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Message copied.' })).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-copied.png' });

  await bubble.hover();
  await page.getByRole('button', { name: /add reaction/i }).first().click();
  await page.getByRole('menuitem', { name: 'React with 🔥' }).first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not add your reaction.' })).toBeVisible();
});

test('a message that fails after you left Messages is still there when you come back', async ({ page }) => {
  const chats = [direct(A, PAT, 'Hi from Pat')];
  const read = fakeChatList(chats).messages as (ctx: any) => unknown;
  await open(page, chats, { tables: { messages: async (ctx) => {
    if (ctx.request.method() !== 'POST') return read(ctx);
    await new Promise((r) => setTimeout(r, 2000));
    return fail();
  } } });
  await row(page, 'Pat Peer').click();
  await box(page).fill('see you at eight');
  await box(page).press('Enter');
  await page.getByRole('button', { name: /^(home|feed)\b/i }).first().click();
  await expect(page.locator('#chat-list-panel')).toHaveCount(0);
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /^(messages|chats?)\b/i }).first().click();
  await row(page, 'Pat Peer').click();
  await expect(box(page)).toHaveValue('see you at eight');
});
