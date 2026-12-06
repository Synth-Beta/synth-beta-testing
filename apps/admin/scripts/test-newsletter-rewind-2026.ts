import assert from "node:assert/strict";
import {
  SYNTH_REWIND_EDITION_DATE,
  SYNTH_REWIND_APP_URL,
  SYNTH_REWIND_SUBJECT,
  SYNTH_REWIND_PREHEADER,
  buildSynthRewind2026Html,
  isSynthRewindAvailable,
  reviewInRewindYear,
  specialNewsletterEdition,
  synthRewind2026ContentHash,
} from "../../../api/_lib/synthRewind";
import { generateDraftsFromSource } from "../src/lib/newsletterEdition/gather";

assert.equal(specialNewsletterEdition("2026-12-07"), "synth-rewind-2026");
assert.equal(specialNewsletterEdition("2026-12-14"), null);
assert.equal(SYNTH_REWIND_EDITION_DATE, "2026-12-07");

assert.equal(reviewInRewindYear("2026-06-01"), true);
assert.equal(reviewInRewindYear("2025-12-31"), false);
assert.equal(reviewInRewindYear("2027-01-01"), false);

assert.equal(isSynthRewindAvailable(new Date("2026-12-07T15:00:00.000Z")), true);
assert.equal(isSynthRewindAvailable(new Date("2026-12-06T15:00:00.000Z")), false);

const html = buildSynthRewind2026Html();
assert.match(html, /SYNTH/);
assert.match(html, /REWIND/);
assert.match(html, /View My Rewind/);
assert.match(html, new RegExp(SYNTH_REWIND_APP_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(html, /\{\{unsubscribe_url\}\}/);
assert.match(html, /Synth · Washington, DC/);
assert.match(html, /prefers-color-scheme:dark/);
assert.match(html, /color-scheme" content="light dark"/);
assert.doesNotMatch(html, /\{\{REWIND_URL\}\}/);
assert.doesNotMatch(html, /\{\{MAILING_ADDRESS\}\}/);
assert.doesNotMatch(html, /The Synth Setlist/);
assert.equal(html.includes(SYNTH_REWIND_PREHEADER), true);

const hash = await synthRewind2026ContentHash(html);
assert.equal(hash.length, 64);
assert.equal(hash, await synthRewind2026ContentHash(buildSynthRewind2026Html()));

const generated = await generateDraftsFromSource(
  {
    users: [
      { user_id: "with-shows", email: "a@example.com", name: "A", account_status: "active", is_bot: false },
      { user_id: "no-shows", email: "b@example.com", name: "B", account_status: "active", is_bot: false },
    ],
    news: [],
    reviews: [
      { user_id: "with-shows", Event_date: "2026-04-02", is_draft: false, rating: 5, artistName: "Wilco", venueName: "Riv" },
    ],
    stats: [],
    events: [],
    publicFives: [],
  },
  new Date("2026-12-07T14:00:00.000Z"),
  "2026-12-07",
);

assert.equal(generated.drafts.length, 2);
assert.equal(generated.held, 0);
assert.equal(generated.drafts[0].subject, SYNTH_REWIND_SUBJECT);
assert.equal(generated.drafts[0].preheader, SYNTH_REWIND_PREHEADER);
assert.equal(generated.drafts[0].html, html);
assert.equal(generated.drafts[0].contentHash, hash);
assert.equal(generated.drafts[1].email, "b@example.com");

const nextWeek = await generateDraftsFromSource(
  {
    users: [{ user_id: "eligible", email: "a@example.com", name: "A", account_status: "active", is_bot: false }],
    news: [],
    reviews: [],
    stats: [],
    events: [],
    publicFives: [],
  },
  new Date("2026-12-14T14:00:00.000Z"),
  "2026-12-14",
);
// Dec 14 is not the special edition — empty personalization holds the user instead of Rewind HTML.
assert.equal(specialNewsletterEdition("2026-12-14"), null);
assert.equal(nextWeek.drafts.every((draft) => !draft.html.includes("SYNTH REWIND") && !draft.subject.includes("Rewind")), true);

console.log("newsletter-rewind-2026 checks passed");
