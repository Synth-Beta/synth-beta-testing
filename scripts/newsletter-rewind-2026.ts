/**
 * Seeds the Monday 2026-12-07 Synth Rewind announcement into newsletter_drafts.
 * Uses the approved custom HTML (not the weekly Setlist layout).
 *
 *   npx tsx scripts/newsletter-rewind-2026.ts [preview.html]   write a preview only
 *   npx tsx scripts/newsletter-rewind-2026.ts --save           create drafts for 2026-12-07
 *
 * Then in admin > Newsletter Proofreader: pick 2026-12-07, preview, Approve all,
 * Send approved now (or wait for Monday 10:00 ET cron after Dec 7 feature unlock).
 * Regular personalized Setlist resumes automatically on 2026-12-14.
 */
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  SYNTH_REWIND_EDITION_DATE,
  SYNTH_REWIND_PREHEADER,
  SYNTH_REWIND_SUBJECT,
  buildSynthRewind2026Html,
  generateSynthRewind2026Drafts,
  isSynthRewindAvailable,
} from "../api/_lib/synthRewind";

const html = buildSynthRewind2026Html();
const arg = process.argv[2];

if (arg !== "--save") {
  const out = arg || "synth-rewind-2026-preview.html";
  fs.writeFileSync(out, html);
  console.log(`Preview written: ${out}`);
  console.log(`Subject: ${SYNTH_REWIND_SUBJECT}`);
  console.log(`Preheader: ${SYNTH_REWIND_PREHEADER}`);
  console.log(`Edition: ${SYNTH_REWIND_EDITION_DATE}`);
  process.exit(0);
}

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }),
);
const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const generated = await generateSynthRewind2026Drafts(db, { editionDate: SYNTH_REWIND_EDITION_DATE });
console.log(`Newsletter drafts: ${generated.drafts.length}`);
console.log(`Feature available now: ${isSynthRewindAvailable(new Date())}`);
if (!generated.drafts.length) throw new Error("No newsletter subscribers for the Rewind announcement.");

const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
let saved = 0;
for (let i = 0; i < generated.drafts.length; i += 15) {
  const batch = generated.drafts.slice(i, i + 15).map((r) => ({
    user_id: r.userId,
    email: r.email,
    subject: r.subject,
    html: r.html,
    preheader: r.preheader,
    content_hash: r.contentHash,
    sources: [],
  }));
  const res = await fetch(`${url}/rest/v1/rpc/regenerate_newsletter_drafts`, {
    method: "POST",
    headers,
    body: JSON.stringify({ p_edition_date: SYNTH_REWIND_EDITION_DATE, p_drafts: batch }),
  });
  if (!res.ok) throw new Error(`Batch ${i / 15 + 1} failed after ${saved} drafts: ${await res.text()}`);
  saved += batch.length;
}
console.log(`Saved ${saved} drafts for ${SYNTH_REWIND_EDITION_DATE} (needs approval). Nothing was sent.`);
