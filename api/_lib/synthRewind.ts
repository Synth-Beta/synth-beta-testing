/**
 * Synth Rewind 2026 — one-off Setlist replacement for Monday 2026-12-07 only.
 * Regular personalized editions resume the following Monday (2026-12-14).
 */
import { SEND_TIME_ZONE, sendZoneParts } from "./newsletterSchedule.js";

export const SYNTH_REWIND_YEAR = 2026;
export const SYNTH_REWIND_EDITION_DATE = "2026-12-07";
/** Feature opens to users on this Eastern calendar date (same day as the email). */
export const SYNTH_REWIND_AVAILABLE_FROM = "2026-12-07";
export const SYNTH_REWIND_SUBJECT = "Your 2026 Synth Rewind is here!";
export const SYNTH_REWIND_PREHEADER = "Your year in live music deserves an encore.";
export const SYNTH_REWIND_MAILING_ADDRESS = "Synth · Washington, DC";
/** Hosted mobile-first experience (Safari / in-app browsers). No App Store update required. */
export const SYNTH_REWIND_APP_URL = `https://join.getsynth.app/rewind/${SYNTH_REWIND_YEAR}`;

export type SpecialNewsletterEdition = "synth-rewind-2026";

export const specialNewsletterEdition = (editionDate: string): SpecialNewsletterEdition | null =>
  editionDate === SYNTH_REWIND_EDITION_DATE ? "synth-rewind-2026" : null;

const ymdInZone = (now: Date, timeZone = SEND_TIME_ZONE) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((item) => item.type === type)?.value ?? "0";
  return `${get("year")}-${get("month")}-${get("day")}`;
};

/** True once Rewind is live for users (Eastern calendar date). */
export const isSynthRewindAvailable = (now = new Date()) =>
  ymdInZone(now) >= SYNTH_REWIND_AVAILABLE_FROM;

export const reviewInRewindYear = (eventDate: string | null | undefined, year = SYNTH_REWIND_YEAR) => {
  const value = String(eventDate ?? "").slice(0, 10);
  return value >= `${year}-01-01` && value < `${year + 1}-01-01`;
};

type Db = { from: (table: string) => any };

const readAll = async (makeQuery: () => any) => {
  const rows: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await makeQuery().range(offset, offset + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
};

/** Approved HTML for the Dec 7 announcement (not the weekly Setlist layout). */
export const buildSynthRewind2026Html = (input?: {
  rewindUrl?: string;
  mailingAddress?: string;
}) => {
  const rewindUrl = input?.rewindUrl ?? SYNTH_REWIND_APP_URL;
  const mailingAddress = input?.mailingAddress ?? SYNTH_REWIND_MAILING_ADDRESS;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>Your 2026 Synth Rewind is here!</title><style>body{margin:0;padding:0;font-family:Inter,Arial,sans-serif}table{border-spacing:0}a{color:#CC2486}@media(max-width:620px){.pad{padding-left:22px!important;padding-right:22px!important}.rewind{font-size:60px!important}.year{font-size:76px!important}}@media(prefers-color-scheme:dark){.outer{background:#171717!important}.header,.footer{background:#242424!important;color:#fff!important}.muted{color:#dedede!important}.closing{background:#351629!important;color:#fff!important}}</style></head><body><div style="display:none;max-height:0;overflow:hidden;opacity:0">${SYNTH_REWIND_PREHEADER}</div><table role="presentation" width="100%" class="outer" bgcolor="#F5F5F5"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" style="width:100%;max-width:600px;border-radius:10px;overflow:hidden;font-family:Inter,Arial,sans-serif"><tr><td class="header pad" bgcolor="#FCFCFC" style="padding:22px 32px;color:#0E0E0E"><table role="presentation" width="100%"><tr><td width="58"><img src="https://getsynth.app/Logos/Main%20logo%20black%20background.png" width="44" height="44" alt="Synth" style="display:block;border-radius:10px"></td><td><strong style="font-size:22px">Synth</strong><br><span class="muted" style="font-size:13px;color:#5D646F">Your year in live music</span></td><td align="right" style="font-size:11px;font-weight:bold;color:#CC2486">2026 EDITION</td></tr></table></td></tr><tr><td bgcolor="#CC2486" class="pad" style="padding:28px 32px 35px;background-color:#CC2486;background-image:repeating-radial-gradient(circle at 100% 42%,transparent 0,transparent 19px,#951A6D 20px,transparent 21px,transparent 29px);color:#fff"><table role="presentation" width="100%"><tr><td style="font-size:28px;line-height:1;color:#fff">&#9664;&#9664;</td><td align="right" style="font-size:12px;letter-spacing:2px;font-weight:bold;color:#fff">ANNUAL RECAP</td></tr></table><div style="padding-top:32px;font-size:46px;line-height:1;font-weight:700;letter-spacing:-2px;color:#fff">SYNTH</div><div class="rewind" style="font-size:88px;line-height:1;font-weight:900;letter-spacing:-4px;color:#fff">REWIND</div><div class="year" style="font-size:105px;line-height:1;font-weight:900;letter-spacing:-5px;color:#0E0E0E">2026.</div></td></tr><tr><td bgcolor="#0E0E0E" class="pad" align="center" style="padding:38px 32px;color:#fff"><h1 style="font-size:35px;line-height:1.15;margin:0 0 20px;color:#fff">Ready to relive it?</h1><p style="font-size:18px;line-height:1.5;margin:0 0 20px;color:#fff">The shows you saw. The artists you loved. The nights you wish you could do all over again.</p><p style="font-size:18px;line-height:1.5;font-weight:700;margin:0 0 24px;color:#fff">Your 2026 Synth Rewind is here.</p><table role="presentation" width="100%"><tr><td align="center" bgcolor="#CC2486" style="border-radius:10px;mso-padding-alt:16px 22px"><a href="${rewindUrl}" style="display:block;padding:16px 22px;color:#fff;text-decoration:none;font-size:18px;font-weight:bold;border-radius:10px">View My Rewind &nbsp; &rarr;</a></td></tr></table><p style="font-size:13px;color:#dedede;line-height:1.5;margin:16px 0 0">Open Synth to discover your year in live music.</p></td></tr><tr><td class="closing pad" bgcolor="#FDF2F7" align="center" style="padding:24px 32px;color:#951A6D;font-size:17px;font-weight:700">Here's to more live music in 2027.<br><span class="muted" style="font-size:14px;font-weight:400;color:#5D646F">The Synth Team</span></td></tr><tr><td class="footer pad" bgcolor="#FCFCFC" align="center" style="padding:24px 32px;color:#5D646F;font-size:12px;line-height:1.8">Discover &middot; Connect &middot; Share<br><a href="https://getsynth.app">getsynth.app</a> &middot; <a href="{{unsubscribe_url}}">Unsubscribe</a><br>${mailingAddress}</td></tr></table></td></tr></table></body></html>`;
};

/** SHA-256 via Web Crypto (Node 19+ / browsers) — keeps admin Vite builds free of node:crypto. */
export const synthRewind2026ContentHash = async (html = buildSynthRewind2026Html()) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${SYNTH_REWIND_SUBJECT}\n${html}`),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

export interface RewindAnnouncementDraft {
  userId: string;
  email: string;
  name: string;
  subject: string;
  preheader: string;
  html: string;
  contentHash: string;
  sources: [];
}

/**
 * Builds identical Rewind announcement drafts for every newsletter-eligible
 * recipient (subscribed, not unsubscribed). Does not use Setlist personalization.
 */
export const generateSynthRewind2026Drafts = async (
  db: Db,
  options: { userIds?: string[]; editionDate?: string } = {},
): Promise<{
  editionDate: string;
  retrievedAt: string;
  drafts: RewindAnnouncementDraft[];
  held: number;
  featureAvailable: boolean;
}> => {
  const editionDate = options.editionDate ?? SYNTH_REWIND_EDITION_DATE;
  if (specialNewsletterEdition(editionDate) !== "synth-rewind-2026") {
    throw new Error(`Not a Synth Rewind edition date: ${editionDate}`);
  }

  const retrievedAt = new Date().toISOString();
  const featureAvailable = isSynthRewindAvailable(new Date());

  const users = await readAll(() =>
    db
      .from("users")
      .select("user_id, email, name, username, account_status, is_bot, newsletter_subscription")
      .eq("account_status", "active")
      .eq("newsletter_subscription", "subscribed")
      .or("is_bot.is.false,is_bot.is.null")
      .not("email", "is", null)
      .order("user_id")
  );
  const unsubscribes = await readAll(() => db.from("newsletter_unsubscribes").select("email").order("email"));
  const blocked = new Set(unsubscribes.map((row) => String(row.email).trim().toLowerCase()));
  const onlyUsers = options.userIds?.length ? new Set(options.userIds) : null;

  const html = buildSynthRewind2026Html();
  const hash = await synthRewind2026ContentHash(html);
  const drafts: RewindAnnouncementDraft[] = [];
  const seenEmails = new Set<string>();

  for (const user of users) {
    const userId = String(user.user_id);
    const email = String(user.email ?? "").trim().toLowerCase();
    if (!userId || user.is_bot === true) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email) || blocked.has(email)) continue;
    if (onlyUsers && !onlyUsers.has(userId)) continue;
    seenEmails.add(email);
    drafts.push({
      userId,
      email,
      name: String(user.name || user.username || email),
      subject: SYNTH_REWIND_SUBJECT,
      preheader: SYNTH_REWIND_PREHEADER,
      html,
      contentHash: hash,
      sources: [],
    });
  }

  return { editionDate, retrievedAt, drafts, held: 0, featureAvailable };
};

/** Eastern calendar probe helper for tests. */
export const easternCalendarDate = (now: Date) => {
  const parts = sendZoneParts(now);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
};
