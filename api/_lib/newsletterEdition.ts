import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Admin-only: removes every unsent draft for an edition date.
 * Refuses editions with any send history. Served by api/newsletter-source.ts
 * (action "delete_edition") so the project stays at the Vercel Hobby 12-function cap.
 */
export async function deleteNewsletterEdition(
  db: SupabaseClient,
  editionDateRaw: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const editionDate = String(editionDateRaw ?? "").trim();
  if (!editionDate) return { status: 400, body: { ok: false, error: "editionDate is required." } };

  const existing = await db
    .from("newsletter_drafts")
    .select("id, status, sent_at, brevo_message_id, delivery_state, send_claimed_at")
    .eq("edition_date", editionDate);
  if (existing.error) return { status: 500, body: { ok: false, error: existing.error.message } };
  const rows = existing.data ?? [];
  if (!rows.length) return { status: 404, body: { ok: false, error: "No drafts found for that edition." } };

  const locked = rows.filter((row) =>
    row.status === "sent"
    || Boolean(row.sent_at)
    || Boolean(row.brevo_message_id)
    || Boolean(row.send_claimed_at)
    || row.delivery_state === "uncertain"
  );
  if (locked.length) {
    return {
      status: 409,
      body: {
        ok: false,
        error: `${locked.length} draft${locked.length === 1 ? " was" : "s were"} already sent or claimed. Editions with delivery history cannot be deleted.`,
      },
    };
  }

  const { data: deletedRows, error: deleteError } = await db
    .from("newsletter_drafts")
    .delete()
    .eq("edition_date", editionDate)
    .neq("status", "sent")
    .is("sent_at", null)
    .is("brevo_message_id", null)
    .is("send_claimed_at", null)
    .select("id");
  if (deleteError) return { status: 500, body: { ok: false, error: deleteError.message } };

  const deleted = deletedRows?.length ?? 0;
  if (deleted !== rows.length) {
    return {
      status: 409,
      body: { ok: false, error: `Only deleted ${deleted} of ${rows.length} drafts. Reload and try again if a send started.` },
    };
  }

  return { status: 200, body: { ok: true, editionDate, deleted } };
}
