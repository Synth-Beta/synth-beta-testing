import { expect, type Page, type Request } from '@playwright/test';

// A pretend sign-in and database for browser tests, web and mobile. Tests that use it need no
// account, run anywhere, and never touch live data. For real-server behaviour use the
// E2E_EMAIL specs; for who-can-see-what rules use db-tests/.

type Row = Record<string, unknown>;
type Failure = { status: number; body?: unknown };
type Answer = Row[] | unknown | Failure;
export type Source = Row[] | ((ctx: { url: URL; request: Request; body: any }) => Answer | undefined);

export const ME = '11111111-1111-4111-8111-111111111111';
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const fail = (status = 500, body: unknown = { code: 'XX000', message: 'server down' }) => ({ __fail: { status, body } });

export const person = (id: string, name: string): Row => ({
  id, user_id: id, name, username: name.toLowerCase().replace(/\W/g, ''), avatar_url: null, account_type: 'user',
  birthday: '1995-01-01', onboarding_completed: true, onboarding_skipped: false, tour_completed: true,
  created_at: '2025-01-01T00:00:00Z',
});

/** Local time `days` from now at `hour`, the way Postgres returns it. */
export const inDays = (days: number, hour = 20) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

/** Applies the PostgREST filters a query uses, for columns the rows actually have. */
export function matching(rows: Row[], url: URL): Row[] {
  let out = rows;
  for (const [col, raw] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(col)) continue;
    const m = raw.match(/^(eq|neq|gte|lte|gt|lt|in|not\.in)\.(.*)$/s);
    if (!m || !rows.some((r) => col in r)) continue;
    const [, op, value] = m;
    const list = op.endsWith('in') ? value.slice(1, -1).split(',').map((v) => v.replace(/^"|"$/g, '')) : [];
    out = out.filter((r) => {
      const v = String(r[col]);
      if (op === 'eq') return v === value;
      if (op === 'neq') return v !== value;
      if (op === 'in') return list.includes(v);
      if (op === 'not.in') return !list.includes(v);
      if (op === 'gte') return v >= value;
      if (op === 'lte') return v <= value;
      return op === 'gt' ? v > value : v < value;
    });
  }
  return out;
}

/** The page of matching rows a query asked for. */
export function applyFilters(rows: Row[], url: URL): Row[] {
  const out = matching(rows, url);
  const limit = Number(url.searchParams.get('limit'));
  return limit > 0 ? out.slice(0, limit) : out;
}

/**
 * Answers every Supabase call. `tables` and `rpcs` are looked up by name; anything not listed is
 * empty, so a screen shows its own empty state. Returns every call made, for asserting on.
 */
export async function fakeBackend(page: Page, { tables = {}, rpcs = {} }: { tables?: Record<string, Source>; rpcs?: Record<string, Source> }) {
  const now = new Date().toISOString();
  const user = {
    id: ME, aud: 'authenticated', role: 'authenticated', email: 'e2e@example.com', email_confirmed_at: now, confirmed_at: now,
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: now, updated_at: now,
  };
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: ME, role: 'authenticated', aud: 'authenticated', exp })}.x`;
  const sources: Record<string, Source> = { users: [person(ME, 'Me Tester')], ...tables };
  const calls: { method: string; name: string; search: string; body: any }[] = [];

  await page.route('**/auth/v1/**', (route) => route.fulfill({
    json: route.request().url().includes('/token')
      ? { access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user }
      : user,
  }));
  await page.route('**/functions/v1/**', (route) => route.fulfill({ json: {} }));
  // Realtime would otherwise retry against the live project for the whole test.
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const url = new URL(request.url());
    const name = url.pathname.split('/rest/v1/')[1];
    const isRpc = name.startsWith('rpc/');
    let body: any = null;
    try { body = request.postDataJSON(); } catch { /* no or non-JSON body */ }
    calls.push({ method: request.method(), name, search: decodeURIComponent(url.search), body });

    const source = isRpc ? rpcs[name.slice(4)] : sources[name];
    const found = typeof source === 'function' ? await source({ url, request, body }) : source;
    const failure = (found as { __fail?: Failure } | undefined)?.__fail;
    if (failure) return route.fulfill({ status: failure.status, json: failure.body });
    if (isRpc) return route.fulfill({ json: found ?? [] });

    if (!['GET', 'HEAD'].includes(request.method())) {
      const wantsRows = request.headers().prefer?.includes('return=representation');
      if (!wantsRows) return route.fulfill({ status: 201, body: '' });
      const rows = (found ?? (Array.isArray(body) ? body : [body])) as Row[];
      return route.fulfill({ status: 201, json: request.headers().accept?.includes('pgrst.object') ? rows[0] : rows });
    }
    const rows = applyFilters((found ?? []) as Row[], url);
    const headers = { 'content-range': `0-${Math.max(0, rows.length - 1)}/${matching((found ?? []) as Row[], url).length}`, 'access-control-expose-headers': 'content-range' };
    if (request.headers().accept?.includes('pgrst.object')) {
      return rows.length
        ? route.fulfill({ json: rows[0] })
        : route.fulfill({ status: 406, json: { code: 'PGRST116', details: 'The result contains 0 rows', message: 'JSON object requested, multiple (or no) rows returned' } });
    }
    return route.fulfill({ json: rows, headers });
  });
  return calls;
}

export async function signInWeb(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByPlaceholder('Email').fill('e2e@example.com');
  await page.getByPlaceholder('Password').fill('not-a-real-password');
  await page.getByRole('button', { name: /^sign in$/i }).last().click();
  await expect(page.getByPlaceholder('Password')).toBeHidden({ timeout: 30_000 });
}

export async function signInMobile(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (!(await submit.isVisible())) await page.getByText(/already have an account/i).click();
  await page.getByPlaceholder('Email').fill('e2e@example.com');
  await page.getByPlaceholder('Password').fill('not-a-real-password');
  await submit.click();
  // The push primer slides over the tab bar a few seconds after landing.
  await page.addLocatorHandler(page.getByText('Not now', { exact: true }), (b) => b.click());
}
