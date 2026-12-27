import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, signInWeb } from './helpers/fakeBackend';
import { fakeChat, type ChatState } from './helpers/fakeChat';

// Messages against a pretend backend: needs no account and messages nobody.
async function openMessages(page: Page, state: ChatState) {
  await fakeBackend(page, { tables: fakeChat(state) });
  await signInWeb(page);
  await page.getByRole('button', { name: /^(messages|chats?)\b/i }).first().click();
}

test('open a chat, read it, send a message, and see it arrive encrypted', async ({ page }) => {
  const state: ChatState = { sent: [] };
  await openMessages(page, state);
  await page.getByText('Pat Peer').first().click();
  await expect(page.getByLabel('Type a message')).toBeVisible();
  await expect(page.getByText('Going to the show?').last()).toBeVisible();
  await page.getByLabel('Type a message').fill('See you there');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('See you there').last()).toBeVisible();
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0].is_encrypted).toBe(true);
  expect(JSON.stringify(state.sent[0])).not.toContain('See you there');
});

test('a message that fails to send says so and keeps everything typed', async ({ page }) => {
  await openMessages(page, { sent: [], sendDown: true, sendDelayMs: 800 });
  await page.getByText('Pat Peer').first().click();
  const box = page.getByLabel('Type a message');
  await box.fill('first thought');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(box).toHaveValue('');
  await box.fill('second thought');
  await expect(page.getByRole('alert').filter({ hasText: 'Message not sent' })).toBeVisible();
  await expect(box).toHaveValue('first thought second thought');
  await page.screenshot({ path: 'test-results/chat-send-failed.png' });
});

test('a chat that fails to load offers a retry instead of looking empty', async ({ page }) => {
  const state: ChatState = { sent: [], threadDown: true };
  await openMessages(page, state);
  await page.getByText('Pat Peer').first().click();
  await expect(page.getByText('Could not load messages')).toBeVisible();
  await page.screenshot({ path: 'test-results/chat-thread-failed.png' });
  state.threadDown = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Could not load messages')).toHaveCount(0);
  await expect(page.getByText('Going to the show?').last()).toBeVisible();
});

test('a chat list that fails to load does not claim there are no conversations', async ({ page }) => {
  await openMessages(page, { sent: [], listDown: true });
  await expect(page.getByText('Could not load conversations')).toBeVisible();
  await expect(page.getByText('No conversations yet')).toHaveCount(0);
});
