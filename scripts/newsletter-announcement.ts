/**
 * One-off product-update email in the Setlist layout, sent through the normal
 * newsletter pipeline (drafts -> admin approval -> "Send approved now").
 *
 * For the Monday 2026-12-07 Synth Rewind announcement (custom HTML, not Setlist),
 * use scripts/newsletter-rewind-2026.ts instead — generate/send crons also replace
 * that date automatically and resume personalized Setlist on 2026-12-14.
 *
 *   npx tsx scripts/newsletter-announcement.ts <preview.html>   write a preview only
 *   npx tsx scripts/newsletter-announcement.ts --save           create drafts for EDITION_DATE
 *
 * Then in admin > Newsletter Proofreader: pick EDITION_DATE, preview, Approve all, Send approved now.
 * EDITION_DATE is a Tuesday so the Monday cron never sends it on its own.
 * Undo before sending: Proofreader "Delete edition".
 */
import fs from "node:fs";
import { createHash } from "node:crypto";
import { renderEditionHtml } from "../apps/admin/src/lib/newsletterEdition/render";
import type { ComposedEdition } from "../apps/admin/src/lib/newsletterEdition/types";

const EDITION_DATE = "2026-12-01";
const APP_URL = "https://join.getsynth.app/";

const edition: ComposedEdition = {
  subject: "What's new in Synth",
  preheader: "A smarter calendar, dark mode, and a red dot that finally behaves.",
  issueLabel: "Product update · December 2026",
  headline: "What's new in Synth",
  intro: "We've been busy. Here's everything that changed in the latest update.",
  announcement: {
    title: "New features and fixes",
    items: [
      "Your calendar now puts the shows you'll love first when you tap a day",
      "Dark mode",
      "Log out right from the side menu",
      "The messages red dot now only shows for real unread chats",
      "Crash fixes, including opening events from the calendar",
      "Faster search and smoother animations",
    ],
    ctaLabel: "Open Synth",
    ctaUrl: APP_URL,
  },
  shows: [],
  updates: [],
  sources: [],
  qualityReport: {} as ComposedEdition["qualityReport"],
};

const html = renderEditionHtml(edition);

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }),
);
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };

const arg = process.argv[2];
if (arg !== "--save") {
  const out = arg || "announcement-preview.html";
  fs.writeFileSync(out, html);
  console.log(`Preview written: ${out}`);
  process.exit(0);
}

// Same audience as the newsletter: active, subscribed, not bots, not unsubscribed.
const users: Array<{ user_id: string; email: string | null }> = await (await fetch(
  `${url}/rest/v1/users?select=user_id,email&account_status=eq.active&newsletter_subscription=eq.subscribed&or=(is_bot.is.false,is_bot.is.null)&email=not.is.null&limit=10000`,
  { headers },
)).json();
const unsubs: Array<{ email: string }> = await (await fetch(`${url}/rest/v1/newsletter_unsubscribes?select=email&limit=10000`, { headers })).json();
const blocked = new Set(unsubs.map((u) => u.email.trim().toLowerCase()));
const recipients = users
  .map((u) => ({ userId: u.user_id, email: String(u.email).trim().toLowerCase() }))
  .filter((u) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email) && !blocked.has(u.email));

// Must match the edge function's hash (sha256 of "subject\nhtml") or approval won't match.
const contentHash = createHash("sha256").update(`${edition.subject}\n${html}`).digest("hex");
let saved = 0;
for (let i = 0; i < recipients.length; i += 15) {
  const batch = recipients.slice(i, i + 15).map((r) => ({
    user_id: r.userId, email: r.email, subject: edition.subject, html,
    preheader: edition.preheader, content_hash: contentHash, sources: [],
  }));
  const res = await fetch(`${url}/rest/v1/rpc/regenerate_newsletter_drafts`, {
    method: "POST", headers, body: JSON.stringify({ p_edition_date: EDITION_DATE, p_drafts: batch }),
  });
  if (!res.ok) throw new Error(`Batch ${i / 15 + 1} failed after ${saved} drafts: ${await res.text()}`);
  saved += batch.length;
}
console.log(`Saved ${saved} drafts for ${EDITION_DATE} (needs approval). Nothing was sent.`);
