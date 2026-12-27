import { test, expect, type Page } from '@playwright/test';
import { ME, fakeBackend, inDays, signInMobile, uuid, type Source } from '../e2e/helpers/fakeBackend';
import { fakeRealtime } from '../e2e/helpers/fakeRealtime';
import { CHAT, PEER, fakeThread, message } from '../e2e/helpers/fakeThread';

// The chat thread. Sign-in, database and live updates are faked: no account, no live data.

async function open(page: Page, messages: Record<string, unknown>[], tables: Record<string, Source> = {}) {
  const calls = await fakeBackend(page, { tables: { ...fakeThread(messages), ...tables } });
  const live = await fakeRealtime(page);
  await signInMobile(page);
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
  await page.goto(`/chat/${CHAT}`);
  await expect.poll(() => live.listening('messages'), { timeout: 20_000 }).toBeGreaterThan(0);
  return { calls, live };
}

test('shared events are looked up once, not on every new message', async ({ page }) => {
  const events = [1, 2, 3].map((n) => ({ id: uuid(50 + n), title: `Show ${n}`, event_date: inDays(n), artist_id: null, venue_id: null }));
  const messages = events.map((e, i) => message(i + 1, PEER, { message_type: 'event_share', shared_event_id: e.id }));
  const { calls, live } = await open(page, messages, { events });
  const lookups = () => calls.filter((c) => c.name === 'events').length;
  await expect(page.getByText('Show 3').last()).toBeVisible();
  await page.waitForTimeout(1000);
  const before = lookups();
  expect(before).toBeGreaterThan(0);

  for (const n of [4, 5]) {
    messages.push(message(n, PEER));
    live.insert('messages', messages[n - 1]);
    await expect(page.getByText(`Message ${n}`, { exact: true })).toBeVisible();
  }
  await page.waitForTimeout(500);
  console.log(`event lookups after 2 new messages: ${lookups() - before}`);
  expect(lookups()).toBe(before);
  await expect(page.getByText('Show 3').last()).toBeVisible();
});

test('a new message does not pull someone away from older messages', async ({ page }) => {
  const messages = Array.from({ length: 40 }, (_, i) => message(i + 1, i % 2 ? ME : PEER));
  const { live } = await open(page, messages);
  const newest = page.getByText('Message 40', { exact: true });
  await expect(newest).toBeInViewport();
  await newest.hover();
  // The list is drawn upside down, so scrolling up is a negative wheel in either direction of travel.
  for (let i = 0; i < 6 && (await newest.isVisible().catch(() => false)) && (await newest.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })); i++) await page.mouse.wheel(0, -500);
  await expect(newest).not.toBeInViewport();
  await page.waitForTimeout(400);

  messages.push(message(41, PEER));
  live.insert('messages', messages[40]);
  await page.waitForTimeout(1500);
  await expect(page.getByText('Message 41', { exact: true })).not.toBeInViewport();
});

test('a photo that cannot be loaded says so instead of leaving a gap', async ({ page }) => {
  await page.route('**/storage/v1/**', (route) => route.fulfill({ status: 500, json: { message: 'down' } }));
  await open(page, [message(1, PEER, { message_type: 'image', content: '[Image]', metadata: { storage_path: `${PEER}/1.jpg` } })]);
  await expect(page.getByText('Photo could not be loaded')).toBeVisible();
  await page.screenshot({ path: 'test-results/m-chat-photo.png' });
});
