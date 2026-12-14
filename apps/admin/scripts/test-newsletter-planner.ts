/**
 * Acceptance tests for the editorial planner.
 * Run: npx tsx scripts/test-newsletter-planner.ts [--write]
 *
 * Six reader profiles, five consecutive simulated weekly editions each, with
 * delivery history carried forward in memory. Nothing touches a database,
 * Brevo or any production table. With --write, previews and quality reports are
 * saved under public/newsletter-demos/planner-simulation for review.
 *
 * The cross-checks below are independent of the planner's own validator: they
 * scan the rendered text with plain word-boundary matching.
 */
import assert from "node:assert/strict";
import { ArtistRegistry, findArtistMentions, historyEditionFromPersisted, normalizeArtistName, planEdition, sectionText, splitFeaturedArtists, validateEdition, type EditorialSection } from "../src/lib/newsletterEdition/planner";
import { topicSignature, topicsSimilar } from "../src/lib/newsletterEdition/planner/topics";
import { CATEGORY_META } from "../src/lib/newsletterEdition/planner/types";
import { EDITION_DATES, EVENTS, NEWS, PROFILES } from "./newsletter-sim/fixtures";
import { runAll, writeOutputs } from "./newsletter-sim/simulate";

let checks = 0;
const ok = (condition: unknown, message: string) => { checks += 1; assert.ok(condition, message); };

/* ----------------------------------------------------------- unit: identity */

{
  const registry = new ArtistRegistry();
  const a = registry.ref("Goose").key;
  assert.equal(registry.ref("GOOSE").key, a);
  assert.equal(registry.ref("  goose ").key, a);
  assert.equal(registry.keyOf("The Grateful Dead"), registry.keyOf("Grateful Dead"));
  assert.equal(registry.keyOf("Beyoncé"), registry.keyOf("Beyonce"));
  assert.equal(registry.keyOf("Sharon Jones & the Dap-Kings"), registry.keyOf("Sharon Jones and The Dap Kings"));
  assert.deepEqual(splitFeaturedArtists("Khruangbin feat. Leon Bridges").length, 2);
  const merged = new ArtistRegistry();
  const left = merged.ref("Trey Anastasio", "artist-1").key;
  const right = merged.ref("Trey Anastasio Band", "artist-1").key;
  assert.equal(left, right, "the same database id merges spelling variants");
  assert.ok(normalizeArtistName("The Black Keys").length > 0);
  checks += 6;
}

{
  const registry = new ArtistRegistry();
  registry.refs("Goose"); registry.refs("Khruangbin"); registry.refs("Leon Bridges");
  const goose = registry.keyOf("Goose");
  assert.ok(findArtistMentions("Goose play the Anthem", registry).includes(goose));
  assert.ok(!findArtistMentions("A goose crossed the road", registry).includes(goose), "common-word names must match as proper nouns");
  const featured = findArtistMentions("Khruangbin and Leon Bridges made two records", registry);
  assert.equal(featured.length, 2);
  checks += 3;
}

{
  const registry = new ArtistRegistry();
  const left = topicSignature("Goose announce a new live album and a winter tour", [registry.keyOf("Goose")]);
  const right = topicSignature("Goose reveal winter tour dates and a live album", [registry.keyOf("Goose")]);
  const other = topicSignature("Vinyl pressing plants report a busy holiday season", []);
  ok(topicsSimilar(left, right), "differently worded headlines about the same subject are caught");
  ok(!topicsSimilar(left, other), "unrelated topics are not flagged");
}

/* --------------------------------------------------- validator rejects bad drafts */

{
  const profile = PROFILES[0];
  const registry = new ArtistRegistry();
  const sendAt = new Date("2026-12-14T15:00:00Z");
  const first = planEdition({ reader: profile.reader, events: EVENTS, news: NEWS, listens: [], history: [], registry, sendAt, editionDate: "2026-12-14", issueNumber: 1, retrievedAt: sendAt.toISOString(), mode: "test" });
  ok(first.edition, "first edition is produced");
  const sections = first.edition!.sections!;
  const candidates = new Map(first.plan.sections.map((item) => [item.candidate.id, item.candidate]));
  const view = { editions: [], recent: [], editionDate: "2026-12-14", sendAt };
  const base = { input: { reader: profile.reader, events: EVENTS, news: NEWS, listens: [], history: [], registry, sendAt, editionDate: "2026-12-14", issueNumber: 1, retrievedAt: "", mode: "test" as const }, registry, view, candidates, concertEligible: true, discoveryCta: null };
  const envelope = { subject: "s", preheader: "p", headline: "h", intro: "i", opening: "intro:0|x" };

  const duplicated: EditorialSection[] = sections.map((section, index) => index === 3 ? { ...section, body: `${section.body} Goose are also mentioned here.` } : section);
  const gooseCheck = validateEdition({ ...base, envelope, sections: duplicated });
  ok(gooseCheck.violations.some((violation) => violation.code === "artist_duplicate" && violation.severity === "hard"), "a second section naming an artist fails validation");

  const intro = validateEdition({ ...base, envelope: { ...envelope, intro: "Goose lead this issue." }, sections });
  ok(intro.violations.some((violation) => violation.code === "artist_duplicate"), "an artist in the introduction counts against the one-per-newsletter rule");

  const sports = validateEdition({ ...base, envelope, sections: sections.map((section, index) => index === 2 ? { ...section, body: "The NFL playoff race tightens." } : section) });
  ok(sports.violations.some((violation) => violation.code === "non_music_content"), "sports content is rejected");

  const stats = validateEdition({ ...base, envelope, sections: sections.map((section, index) => index === 2 ? { ...section, body: "Join 20,000 members on Synth." } : section) });
  ok(stats.violations.some((violation) => violation.code === "user_base_statistic"), "user-base statistics are rejected");

  const claims = validateEdition({ ...base, envelope, sections: sections.map((section, index) => index === 2 ? { ...section, body: "An emerging band everyone is talking about." } : section) });
  ok(claims.violations.some((violation) => violation.code === "unsupported_claim"), "unverifiable hype is rejected");

  const badLink = validateEdition({ ...base, envelope, sections: sections.map((section, index) => index === 0 ? { ...section, cta: { ...section.cta, url: "https://example.com/not-synth" } } : section) });
  ok(badLink.violations.some((violation) => violation.code === "concert_link_invalid"), "a concert link that is not a Synth event link is rejected");

  const noConcert = validateEdition({ ...base, envelope, sections: sections.filter((section) => section.category !== "upcoming_concert" && section.category !== "interested_reminder") });
  ok(noConcert.violations.some((violation) => violation.code === "concert_missing"), "dropping the concert fails when one is eligible");

  const repeated = validateEdition({ ...base, envelope, sections: [...sections, { ...sections[1], id: "dup" }] });
  ok(repeated.violations.some((violation) => violation.code === "category_duplicate"), "duplicate categories are rejected");
}

/* ------------------------------------------------------------- acceptance run */

const runs = runAll();
if (process.argv.includes("--write")) console.log(`Previews written to ${writeOutputs(runs)}`);

const allArtistNames = [...new Set([
  ...EVENTS.map((event) => event.artistName),
  ...PROFILES.flatMap((profile) => profile.reader.reviews.map((review) => review.artistName)),
  "Billy Strings", "Goose", "Khruangbin", "Wilco", "Big Thief", "Phish", "Grateful Dead", "Allman Brothers Band",
])];
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string) => allArtistNames.filter((name) => new RegExp(`(?:^|[^A-Za-z0-9])${escape(name)}(?:[^A-Za-z0-9]|$)`).test(text));
const unitsOf = (edition: NonNullable<ReturnType<typeof runAll>[number]["editions"][number]["result"]["edition"]>) => [
  { id: "intro", text: [edition.subject, edition.preheader, edition.headline, edition.intro].join("\n") },
  ...(edition.sections ?? []).map((section) => ({ id: section.id, text: sectionText(section) })),
];

for (const run of runs) {
  const { profile, editions } = run;
  ok(editions.length >= 4, `${profile.id}: at least four consecutive editions`);

  const seenSongs = new Set<string>();
  const seenNews = new Set<string>();
  const seenAnecdotes = new Set<string>();
  const seenOpenings = new Set<string>();
  const seenTitles = new Set<string>();
  const recent: Array<{ editionDate: string; artists: Set<string>; reminderEvents: Set<string> }> = [];

  for (const { editionDate, result, html } of editions) {
    const label = `${profile.id} ${editionDate}`;
    const { report, edition, history } = result;
    ok(edition && html && history, `${label}: delivered (not withheld)`);
    ok(report.finalValidation.passed && report.finalValidation.hardViolations.length === 0, `${label}: final validation passed`);
    ok(!report.withheld, `${label}: not withheld`);
    const sections = edition!.sections!;
    ok(sections.length >= 5 && sections.length <= 7, `${label}: ${sections.length} sections (5 to 7)`);

    // Distinct category, purpose and primary subject.
    ok(new Set(sections.map((section) => section.category)).size === sections.length, `${label}: categories are unique`);
    ok(new Set(sections.map((section) => section.purpose)).size === sections.length, `${label}: purposes are unique`);
    for (const section of sections) ok(section.purpose === CATEGORY_META[section.category].purpose, `${label}: ${section.id} carries its category purpose`);
    const subjects = result.plan.sections.map((item) => item.candidate.subjectKey);
    ok(new Set(subjects).size === subjects.length, `${label}: primary subjects are unique`);

    // One artist per newsletter, including the introduction (independent scan).
    const units = unitsOf(edition!);
    const placements = new Map<string, string[]>();
    for (const unit of units) for (const name of mentions(unit.text)) placements.set(name, [...(placements.get(name) ?? []), unit.id]);
    for (const [name, where] of placements) ok(where.length === 1, `${label}: ${name} appears in ${where.length} places (${where.join(", ")})`);
    ok(Object.values(report.artistPlacements).every((where) => where.length === 1), `${label}: planner report agrees, one placement per artist`);
    if (profile.dominantArtist) {
      const count = units.filter((unit) => mentions(unit.text).includes(profile.dominantArtist!)).length;
      ok(count <= 1, `${label}: ${profile.dominantArtist} appears in at most one place (found ${count})`);
    }

    // Content rules on the finished HTML.
    ok(!/\b(nfl|nba|quarterback|super bowl)\b/i.test(html!), `${label}: no sports content`);
    ok(!/\b\d[\d,]*\s*(users|members|listeners)\b/i.test(html!), `${label}: no user-base statistics`);
    ok(!/\b(emerging|up-and-coming|rising star|breakout)\b/i.test(units.map((unit) => unit.text).join("\n")), `${label}: no unverifiable emerging claims`);
    ok(html!.includes("{{unsubscribe_url}}") || html!.includes("#unsubscribe-preview"), `${label}: unsubscribe link is present`);
    ok(/prefers-color-scheme|color-scheme/.test(html!), `${label}: dark-mode support is preserved`);
    ok(!/undefined|\bNaN\b|\[object/.test(html!), `${label}: no placeholder text in the HTML`);

    // Concert requirement.
    const concerts = sections.filter((section) => section.category === "upcoming_concert" || section.category === "interested_reminder");
    if (report.concert.eligibleInventory) ok(concerts.length >= 1, `${label}: includes a verified upcoming concert when eligible inventory exists`);
    if (concerts.length) {
      for (const concert of concerts) {
        const event = EVENTS.find((item) => concert.cta.url.includes(`event=${encodeURIComponent(item.id)}`));
        ok(event, `${label}: concert link points at a real event`);
        ok(/^https:\/\/join\.getsynth\.app\/share\?event=/.test(concert.cta.url), `${label}: Synth event link shape`);
        ok(event!.eventDate > editionDate, `${label}: ${event!.artistName} is upcoming`);
        const ticket = concert.links?.find((link) => /ticket/i.test(link.label));
        if (ticket) ok(ticket.url === event!.ticketUrl, `${label}: ticket link is the event's official URL`);
      }
      ok(report.concert.linkValidation === "valid", `${label}: concert link validation recorded`);
    } else {
      ok(edition!.discoveryCta, `${label}: honest discovery call to action when no concert`);
      ok(report.concert.reasonNoConcert, `${label}: reason for missing concert is logged`);
      ok(profile.expectConcert === false || !report.concert.eligibleInventory, `${label}: concert only missing when expected`);
    }

    // Quality report completeness.
    ok(report.categoriesSelected.length === sections.length, `${label}: report lists categories`);
    ok(report.recommendationRationales.every((item) => item.rationale.length > 10), `${label}: every section has a recommendation rationale`);
    ok(Array.isArray(report.rejectedCandidates), `${label}: report lists rejected candidates`);
    ok(report.previousCategories.length === Math.min(4, editions.indexOf(editions.find((item) => item.editionDate === editionDate)!)), `${label}: report lists previous categories`);

    // Persisted history matches what was sent.
    ok(history!.sections.length === sections.length, `${label}: history records every section`);

    // Cross-edition rules against the previous four deliveries.
    const artists = new Set(units.flatMap((unit) => mentions(unit.text)));
    const reminderEvents = new Set(concerts.map((section) => result.plan.sections.find((item) => item.candidate.id === section.candidateId)!.candidate.eventIds[0]));
    for (const prior of recent.slice(-4)) {
      for (const name of artists) {
        if (!prior.artists.has(name)) continue;
        // The only allowed repeat is a time-sensitive saved-event reminder for the same artist.
        const reminder = sections.find((section) => (section.category === "interested_reminder" || section.category === "upcoming_concert" || section.category === "review_reminder") && mentions(sectionText(section)).includes(name));
        ok(reminder, `${label}: ${name} repeats ${prior.editionDate} outside a time-sensitive reminder`);
      }
    }
    recent.push({ editionDate, artists, reminderEvents });

    for (const item of result.plan.sections) {
      for (const song of item.candidate.songKeys) { ok(!seenSongs.has(song), `${label}: ${song} was not recommended before`); seenSongs.add(song); }
      for (const url of item.candidate.newsUrls) { ok(!seenNews.has(url), `${label}: news story ${url} was not sent before`); seenNews.add(url); }
      if (item.candidate.anecdoteKey) { ok(!seenAnecdotes.has(item.candidate.anecdoteKey), `${label}: anecdote ${item.candidate.anecdoteKey} was not repeated`); seenAnecdotes.add(item.candidate.anecdoteKey); }
    }
    ok(!seenOpenings.has(history!.introOpening.split("|")[1]), `${label}: the introduction opening is new`);
    seenOpenings.add(history!.introOpening.split("|")[1]);
    ok(!seenTitles.has(edition!.subject), `${label}: the subject line is new`);
    seenTitles.add(edition!.subject);
    for (const section of sections) {
      ok(!seenTitles.has(`s:${section.title}`), `${label}: section title "${section.title}" is new`);
      seenTitles.add(`s:${section.title}`);
    }
  }

  // Across all editions, no two sections anywhere share a topic fingerprint within the same category.
  const fingerprints = editions.flatMap((edition) => edition.result.history!.sections.filter((section) => !section.timeSensitive).map((section) => `${section.category}:${section.topicFingerprint}`));
  ok(new Set(fingerprints).size === fingerprints.length, `${profile.id}: topic fingerprints are unique per category across all editions (time-sensitive reminders excepted)`);
}

/* ---------------------------------------------------- profile-specific checks */

const run = (id: string) => runs.find((item) => item.profile.id === id)!;

{
  const goose = run("goose-heavy");
  const withGoose = goose.editions.filter((edition) => edition.result.report.uniqueArtists.includes("Goose"));
  ok(withGoose.length < goose.editions.length, "Goose-heavy reader gets at least one edition without Goose");
  for (const edition of goose.editions) {
    const nonGoose = edition.result.edition!.sections!.filter((section) => !/Goose/.test(sectionText(section)));
    ok(nonGoose.length >= 4, `goose ${edition.editionDate}: at least four relevant sections are not about Goose`);
  }
  const categories = new Set(goose.editions.flatMap((edition) => edition.result.report.categoriesSelected));
  ok(categories.size >= 8, `goose-heavy: a wide mix of categories across editions (${categories.size})`);
}

{
  const broad = run("broad-taste");
  const artists = new Set(broad.editions.flatMap((edition) => edition.result.report.uniqueArtists));
  ok(artists.size >= 20, `broad: many different artists across four weeks (${artists.size})`);
}

{
  const quiet = run("no-recent-reviews");
  // The latest reviewed show (Wilco, August 2025) is never recycled as a personal memory.
  ok(!quiet.editions.some((edition) => edition.result.edition!.sections!.some((section) => section.category === "concert_memory" && /Wilco/.test(sectionText(section)))), "no-recent-reviews: the latest reviewed show is not recycled");
  for (const edition of quiet.editions) {
    ok(edition.result.edition!.sections!.length >= 5, `quiet ${edition.editionDate}: still a full newsletter`);
    ok(!edition.result.edition!.sections!.some((section) => /you (just )?(saw|went)|last (night|week)/i.test(section.body) && section.category !== "review_reminder"), `quiet ${edition.editionDate}: does not pretend the reader just went to a show`);
  }
}

{
  const limited = run("limited-onboarding");
  for (const edition of limited.editions) {
    const text = edition.result.edition!.sections!.map((section) => sectionText(section)).join("\n");
    ok(!/your (shows|history|log|concert habits)/i.test(text), `limited ${edition.editionDate}: no claims about history that does not exist`);
    ok(!edition.result.edition!.sections!.some((section) => ["concert_memory", "personality_insight", "milestone"].includes(section.category)), `limited ${edition.editionDate}: no history-based sections`);
    ok(edition.result.report.dataStrength === "limited" || edition.result.report.dataStrength === "minimal" || edition.result.report.dataStrength === "moderate", "limited: data strength recorded");
  }
}

{
  const planner = run("multiple-interested");
  const first = planner.editions[0].result.edition!.sections!;
  ok(first.some((section) => section.category === "interested_reminder"), "multiple-interested: interested events lead the concert slot");
  ok(first.some((section) => section.category === "review_reminder"), "multiple-interested: a recently passed unreviewed saved show gets a review reminder");
  const interestedEvents = new Set(planner.editions.flatMap((edition) => edition.result.plan.sections.filter((item) => item.candidate.category === "interested_reminder").map((item) => item.candidate.eventIds[0])));
  ok(interestedEvents.size >= 3, `multiple-interested: different saved events are reminded across editions (${interestedEvents.size})`);
}

{
  const none = run("no-local-concerts");
  for (const edition of none.editions) {
    const { report, edition: composed } = edition.result;
    ok(!report.concert.included, `no-local ${edition.editionDate}: no concert is invented`);
    ok(composed!.discoveryCta && /^https?:\/\//.test(composed!.discoveryCta.ctaUrl), `no-local ${edition.editionDate}: honest discovery call to action`);
    ok(report.concert.reasonNoConcert && /event|concert|location/i.test(report.concert.reasonNoConcert), `no-local ${edition.editionDate}: reason is logged (${report.concert.reasonNoConcert})`);
    ok(composed!.sections!.length >= 5, `no-local ${edition.editionDate}: still has five or more substantive sections`);
  }
}

/* -------------------------------------- history must come from delivered content */

{
  // Preview and test generations do not count as delivered. The simulator only carries
  // forward editions it chose to "deliver", so a history without them behaves like a fresh reader.
  const profile = PROFILES[0];
  const registry = new ArtistRegistry();
  const sendAt = new Date("2026-12-21T15:00:00Z");
  const withoutHistory = planEdition({ reader: profile.reader, events: EVENTS, news: NEWS, listens: [], history: [], registry, sendAt, editionDate: "2026-12-21", issueNumber: 2, retrievedAt: sendAt.toISOString(), mode: "preview" });
  ok(withoutHistory.report.deliveredEditionsConsidered === 0, "no fabricated history when none exists");
  ok(withoutHistory.report.previousCategories.length === 0, "no previous categories invented");
  const delivered = runAll([profile], EDITION_DATES.slice(0, 1))[0].editions[0].result.history!;
  const next = planEdition({
    reader: profile.reader, events: EVENTS, news: NEWS, listens: [], registry: new ArtistRegistry(), sendAt, editionDate: "2026-12-21", issueNumber: 2, retrievedAt: sendAt.toISOString(), mode: "test",
    history: [historyEditionFromPersisted(delivered, "2026-12-14T15:00:00Z")],
  });
  ok(next.report.deliveredEditionsConsidered === 1, "delivered history is read");
  ok(next.report.previousCategories.length === 1, "previous categories are reported");
}

console.log(`Editorial planner acceptance tests passed (${checks} checks, ${runs.length} profiles x ${EDITION_DATES.length} editions).`);
