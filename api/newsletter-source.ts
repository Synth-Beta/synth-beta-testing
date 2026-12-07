import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { loadEditionSource } from "./_lib/newsletterSource.js";
import { deleteNewsletterEdition } from "./_lib/newsletterEdition.js";

// Also serves action "delete_edition" (was api/newsletter-edition.ts) to stay within the 12-function Hobby cap.

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      return res.status(500).json({ ok: false, error: "Newsletter source is not configured." });
    }

    const header = String(req.headers.authorization ?? "");
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
    if (!token) return res.status(401).json({ ok: false, error: "Sign in again before creating an edition." });

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ ok: false, error: "Sign in again before creating an edition." });
    const { data: profile } = await db.from("users").select("account_type").eq("user_id", data.user.id).maybeSingle();
    if (profile?.account_type !== "admin") {
      return res.status(403).json({ ok: false, error: "Only admins can load edition data." });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {});
    if (body.action === "delete_edition") {
      const result = await deleteNewsletterEdition(db, body.editionDate);
      return res.status(result.status).json(result.body);
    }

    const source = await loadEditionSource(db, new Date());
    return res.status(200).json({ ok: true, ...source });
  } catch (loadError) {
    const message = loadError instanceof Error ? loadError.message : "Could not load newsletter data.";
    return res.status(500).json({ ok: false, error: message });
  }
}
