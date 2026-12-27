import type { Page, WebSocketRoute } from '@playwright/test';

/** Pretend live updates: call after `fakeBackend`, then `insert(table, row)` tells the page a row was added. */
export async function fakeRealtime(page: Page) {
  type Binding = { id: number; event: string; table: string; filter?: string };
  const joined: { ws: WebSocketRoute; topic: string; bindings: Binding[] }[] = [];
  let nextId = 1;

  await page.routeWebSocket(/\/realtime\/v1\//, (ws) => {
    ws.onMessage((raw) => {
      if (typeof raw !== 'string') return; // "typing…" goes out as binary
      const [joinRef, ref, topic, event, payload] = JSON.parse(raw);
      let response = {};
      if (event === 'phx_join') {
        const bindings = (payload?.config?.postgres_changes ?? []).map((b: Omit<Binding, 'id'>) => ({ ...b, id: nextId++ }));
        joined.push({ ws, topic, bindings });
        response = { postgres_changes: bindings };
      }
      ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    });
  });

  const listening = (table: string) => joined.filter((j) => j.bindings.some((b) => b.table === table));
  return {
    listening: (table: string) => listening(table).length,
    insert: (table: string, row: Record<string, unknown>) => {
      for (const { ws, topic, bindings } of listening(table)) {
        const ids = bindings.filter((b) => b.table === table && ['*', 'INSERT'].includes(b.event) && (!b.filter || b.filter === `chat_id=eq.${row.chat_id}`)).map((b) => b.id);
        if (!ids.length) continue;
        const data = { type: 'INSERT', schema: 'public', table, commit_timestamp: new Date().toISOString(), columns: Object.keys(row).map((name) => ({ name, type: 'text' })), record: row, errors: null };
        ws.send(JSON.stringify([null, null, topic, 'postgres_changes', { ids, data }]));
      }
    },
  };
}
