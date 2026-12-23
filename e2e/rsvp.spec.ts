import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// The heart must never remove a 'going' RSVP (same as mobile). Writes one row on the test account and removes it.

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const URL = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;
test.skip(!EMAIL || !PASSWORD || !URL || !ANON, 'needs E2E and Supabase env in .env.local');

test('un-hearting a going event keeps the RSVP', async ({ page }) => {
  test.setTimeout(90_000);
  const db = createClient(URL!, ANON!, { auth: { persistSession: false } });
  const { data: auth, error } = await db.auth.signInWithPassword({ email: EMAIL!, password: PASSWORD! });
  if (error) throw error;
  const userId = auth.user.id;
  const rsvpOn = async (eventId: string) =>
    (await db.from('user_event_relationships').select('relationship_type').eq('user_id', userId).eq('event_id', eventId).maybeSingle())
      .data?.relationship_type ?? null;

  const { data: mine } = await db.from('user_event_relationships').select('event_id').eq('user_id', userId);
  const taken = new Set((mine ?? []).map((r) => r.event_id));
  const soon = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const { data: events } = await db.from('events').select('id').gt('event_date', soon).limit(50);
  const eventId = events!.find((e) => !taken.has(e.id))!.id as string;

  const horizons = new Set<number>();
  page.on('request', (r) => {
    if (/rpc\/(get_or_refresh_feed_v5_cached|get_personalized_feed_v5)/.test(r.url())) horizons.add(r.postDataJSON().p_max_days_ahead);
  });

  try {
    await page.goto('/');
    const email = page.getByPlaceholder('Email');
    if (!(await email.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /sign in/i }).first().click();
    }
    await email.fill(EMAIL!);
    await page.getByPlaceholder('Password').fill(PASSWORD!);
    await page.getByRole('button', { name: /^sign in$/i }).last().click();
    await expect(page.getByPlaceholder('Try "Radiohead"').first()).toBeVisible({ timeout: 30_000 });

    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId: id } })), eventId);
    await page.getByRole('button', { name: "I'm going" }).click({ timeout: 30_000 });
    await expect.poll(() => rsvpOn(eventId)).toBe('going');

    const heart = page.getByRole('button', { name: /^Interested$/ }).first();
    await heart.click();
    await page.waitForLoadState('networkidle');
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    expect(await rsvpOn(eventId)).toBe('going');
    expect([...horizons], 'feed horizon (FEED_HORIZON_DAYS)').toEqual([180]);
  } finally {
    await db.rpc('set_event_rsvp', { p_event_id: eventId, p_target: null });
  }
});
