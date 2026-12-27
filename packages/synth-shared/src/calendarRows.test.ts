import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchCalendarRows } from './calendarRows.ts';

const DC = { latitude: 38.9, longitude: -77.04, radiusMiles: 50 };
const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 0, minute)).toISOString().replace('Z', '+00:00');
/** Answers like get_calendar_events: from p_min_date, oldest first, at most p_limit. */
const client = (count: number, failOnPage = Infinity) => {
  const all = Array.from({ length: count }, (_, i) => ({ id: i, event_date: at(i) }));
  const calls: any[] = [];
  return {
    calls,
    rpc: async (_name: string, args: any) => {
      calls.push(args);
      if (calls.length > failOnPage) return { data: null, error: { message: 'timeout' } };
      return { data: all.filter((r) => Date.parse(r.event_date) >= Date.parse(args.p_min_date)).slice(0, args.p_limit), error: null };
    },
  };
};
const run = (c: ReturnType<typeof client>, over = {}) => fetchCalendarRows(c as any, { ...DC, minDate: at(0), until: at(100000), ...over });

test('pages past the 1000-row cap without repeats', async () => {
  const c = client(2500);
  const { rows, error } = await run(c);
  assert.equal(error, null);
  assert.equal(rows.length, 2500);
  assert.equal(new Set(rows.map((r) => r.id)).size, 2500);
});

test('stops once the window is covered', async () => {
  const c = client(2500);
  await run(c, { until: at(500) });
  assert.equal(c.calls.length, 1);
});

test('does not page nationwide, and sends no radius', async () => {
  const c = client(2500);
  await run(c, { latitude: null, longitude: null });
  assert.equal(c.calls.length, 1);
  assert.equal(c.calls[0].p_radius_miles, null);
});

test('keeps loaded pages when a later one fails', async () => {
  const { rows, error } = await run(client(2500, 1));
  assert.equal(rows.length, 1000);
  assert.equal(error?.message, 'timeout');
});
