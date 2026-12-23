import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// The heart must never remove a 'going' RSVP (same as web). Writes one row on the test account and removes it.

const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
test.skip(!EMAIL || !PASSWORD || !URL || !ANON, 'needs E2E and Supabase env in .env.local');

test('un-hearting a going event keeps the RSVP', async ({ page }) => {
  test.setTimeout(420_000);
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
    await page.getByRole('button', { name: 'Continue with email' }).click();
    const submit = page.getByRole('button', { name: 'Sign in', exact: true });
    if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
    await page.getByPlaceholder('Email').fill(EMAIL!);
    await page.getByPlaceholder('Password').fill(PASSWORD!);
    await submit.click();
    await expect(page.getByText("I'm interested").first()).toBeVisible({ timeout: 40_000 });

    // Client-side navigation: a full reload on react-native-web trips the Supabase auth lock overlay.
    await page.evaluate((path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, `/event/${eventId}`);
    await page.getByRole('button', { name: "I'm Going" }).click({ timeout: 90_000 });
    await expect.poll(() => rsvpOn(eventId)).toBe('going');

    await page.getByText('Interested', { exact: true }).first().click();
    await page.waitForLoadState('networkidle');
    await expect(page.getByText('Interested', { exact: true }).first()).toBeVisible();
    expect(await rsvpOn(eventId)).toBe('going');
    expect([...horizons], 'feed horizon (FEED_HORIZON_DAYS)').toEqual([180]);

    // Report event stores a moderation row. Intercepted: nothing real is filed.
    let flag: Record<string, unknown> | undefined;
    await page.route('**/rest/v1/moderation_flags*', async (route) => {
      flag = route.request().postDataJSON();
      await route.fulfill({ status: 201, body: '' });
    });
    await page.getByRole('button', { name: 'Report event' }).click();
    await page.getByRole('button', { name: 'Spam' }).click();
    await expect.poll(() => flag).toMatchObject({ content_type: 'event', content_id: eventId, flag_reason: 'spam' });
  } finally {
    await db.rpc('set_event_rsvp', { p_event_id: eventId, p_target: null });
  }
});
