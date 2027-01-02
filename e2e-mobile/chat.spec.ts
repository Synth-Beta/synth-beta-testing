import { test, expect, type Page } from '@playwright/test';
import { fakeBackend, signInMobile } from '../e2e/helpers/fakeBackend';
import { fakeChat, type ChatState } from '../e2e/helpers/fakeChat';

// Messages against a pretend backend: needs no account and messages nobody.
async function openMessages(page: Page, state: ChatState) {
  await fakeBackend(page, { tables: fakeChat(state) });
  await signInMobile(page);
  await page.getByRole('button', { name: 'Messages', exact: true }).last().click({ timeout: 40_000 });
  await expect(page.getByText('New Chat +')).toBeVisible();
}
const box = (page: Page) => page.getByPlaceholder('Message...');
const send = (page: Page) => page.getByRole('button', { name: 'Send message' }).click();

test('open a chat, read it, send a message, and see it arrive encrypted', async ({ page }) => {
  const state: ChatState = { sent: [] };
  await openMessages(page, state);
  await page.getByText('Going to the show?').last().click();
  await expect(page.getByText('Going to the show?').last()).toBeVisible();
  await box(page).fill('See you there');
  await send(page);
  await expect(page.getByText('See you there').last()).toBeVisible();
  await expect(box(page)).toHaveValue('');
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0].is_encrypted).toBe(true);
  expect(JSON.stringify(state.sent[0])).not.toContain('See you there');
});

test('text typed while a message is sending is kept', async ({ page }) => {
  const state: ChatState = { sent: [], sendDelayMs: 1500 };
  await openMessages(page, state);
  await page.getByText('Going to the show?').last().click();
  await box(page).fill('first');
  await send(page);
  await box(page).fill('second');
  await expect.poll(() => state.sent.length).toBe(1);
  await expect(page.getByText('first', { exact: true }).last()).toBeVisible();
  await expect(box(page)).toHaveValue('second');
});

test('a message that fails to send says so and keeps everything typed', async ({ page }) => {
  await openMessages(page, { sent: [], sendDown: true, sendDelayMs: 800 });
  await page.getByText('Going to the show?').last().click();
  await box(page).fill('first thought');
  await send(page);
  await expect(box(page)).toHaveValue('');
  await box(page).fill('second thought');
  await expect(page.getByText('Message not sent')).toBeVisible();
  await expect(box(page)).toHaveValue('first thought second thought');
});

test('a chat that fails to load offers a retry instead of looking empty', async ({ page }, info) => {
  const state: ChatState = { sent: [], threadDown: true };
  await openMessages(page, state);
  await page.getByText('Going to the show?').last().click();
  await expect(page.getByText('Could not load messages')).toBeVisible();
  await page.screenshot({ path: info.outputPath('thread-failed.png') });
  state.threadDown = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Going to the show?').last()).toBeVisible();
});

test('a chat list that fails to load offers a retry instead of claiming there are none', async ({ page }, info) => {
  const state: ChatState = { sent: [], listDown: true };
  await openMessages(page, state);
  await expect(page.getByText('Could not load your chats.')).toBeVisible();
  await expect(page.getByText('No conversations yet.')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('list-failed.png') });
  state.listDown = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Going to the show?').last()).toBeVisible();
});
