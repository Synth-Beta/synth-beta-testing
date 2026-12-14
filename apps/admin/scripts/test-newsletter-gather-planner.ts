/**
 * Integration checks for the planner inside the real generation path
 * (generateDraftsFromSource): history flows in, structured history and the
 * quality report flow out, and delivered history is read from the table.
 * Run: npx tsx scripts/test-newsletter-gather-planner.ts
 */
import assert from "node:assert/strict";
import { generateDraftsFromSource } from "../src/lib/newsletterEdition/gather";
import { ArtistRegistry, loadDeliveredHistory } from "../src/lib/newsletterEdition/planner";
import { historyEditionFromPersisted } from "../src/lib/newsletterEdition/planner/index";
import { editorialWithheld } from "../src/lib/newsletterEdition/gate";
import { editionSendAt, isCurrentOrFutureEditionDate } from "../src/lib/newsletterEdition/time";
import type { PersistedHistory } from "../src/lib/newsletterEdition/planner/report";

const now = new Date("2026-12-14T15:00:00Z");
const users = [{ user_id: "u1", email: "u1@example.com", name: "Sam", location_city: "Washington", location_state: "DC", latitude: 38.9072, longitude: -77.0369 }];
const events = ["Goose", "Big Thief", "Khruangbin", "Waxahatchee", "Japanese Breakfast"].map((artist, index) => ({
  id: `ev-${index}`,
  artists: { name: artist },
  venues: { name: ["The Anthem", "9:30 Club", "Lincoln Theatre", "Black Cat", "Union Stage"][index] },
  venue_city: "Washington",
  venue_state: "DC",
  event_date: `2027-01-${String(10 + index * 3).padStart(2, "0")}T00:00:00.000Z`,
  ticket_urls: [`https://www.ticketmaster.com/event/${index}`],
  ticket_available: true,
  latitude: 38.9072,
  longitude: -77.0369,
  genres: ["rock"],
}));
const reviews = Array.from({ length: 6 }, (_, index) => ({
  id: `r${index}`,
  user_id: "u1",
  event_id: `past-${index}`,
  artist_id: "artist-goose",
  rating: 5,
  review_text: "Unreal night.",
  Event_date: `2026-0${index + 1}-15`,
  setlist: { sets: { set: [{ song: [{ name: "Hungersite" }, { name: "Arcadia" }] }] } },
  genre_tags: ["jam"],
  attendees: [{ id: "x" }],
  artists: { id: "artist-goose", name: "Goose", genres: ["jam band"] },
  venues: { id: "v1", name: "The Anthem", city: "Washington", state: "DC" },
}));
const news = [
  { id: "n1", title: "Khruangbin announce a surprise live album", url: "https://news.example.com/khruangbin-live", created_at: "2026-12-12T12:00:00Z", source: "Example Music" },
  { id: "n2", title: "A new vinyl pressing plant opens in Baltimore", url: "https://news.example.com/vinyl", created_at: "2026-12-11T12:00:00Z", source: "Example Music" },
];
const source = { users, news, reviews, stats: [], events, publicFives: [] };

// 1. Default engine is the planner; drafts carry the report and persisted history.
const first = await generateDraftsFromSource(source, now, "2026-12-14");
assert.equal(first.drafts.length, 1, "planner builds a draft");
assert.equal(first.withheld.length, 0);
const draft = first.drafts[0];
assert.ok(draft.editorialReport, "report is attached");
assert.equal(draft.editorialReport!.finalValidation.passed, true);
assert.equal(draft.editorialReport!.withheld, false);
const historySource = draft.sources.find((item) => item.kind === "history");
assert.ok(historySource?.history, "structured history is persisted in sources");
assert.equal(historySource!.history!.mode, "production");
assert.ok(historySource!.history!.sections.length >= 4);
assert.equal(editorialWithheld(draft.sources), false, "a passing draft is not blocked at send time");
const qualitySource = draft.sources.find((item) => item.kind === "quality");
assert.ok(qualitySource?.report?.editorial, "the editorial report lives inside the quality source");
const keys = historySource!.history!.sections.flatMap((section) => section.artistKeys);
assert.equal(keys.filter((key) => key === "goose").length <= 1, true, "Goose at most once");

// 2. Preview and test modes are tagged so they never count as delivered history.
const preview = await generateDraftsFromSource(source, now, "2026-12-14", { mode: "preview" });
assert.equal(preview.drafts[0].sources.find((item) => item.kind === "history")!.history!.mode, "preview");

// 3. Carrying delivered history forward changes the next edition: no repeated news, songs or anecdotes.
const delivered = historyEditionFromPersisted(historySource!.history as PersistedHistory, "2026-12-14T15:05:00Z", "history_table");
const next = await generateDraftsFromSource({ ...source, history: new Map([["u1", [delivered]]]) }, now, "2026-12-21");
assert.equal(next.drafts.length, 1, "second edition builds");
const nextHistory = next.drafts[0].sources.find((item) => item.kind === "history")!.history!;
const seenNews = new Set(historySource!.history!.sections.flatMap((section) => [...section.newsIds, ...section.newsUrls]));
for (const section of nextHistory.sections) for (const id of [...section.newsIds, ...section.newsUrls]) assert.ok(!seenNews.has(id), `news ${id} must not repeat`);
const seenSongs = new Set(historySource!.history!.sections.flatMap((section) => section.songKeys));
for (const section of nextHistory.sections) for (const key of section.songKeys) assert.ok(!seenSongs.has(key), `song ${key} must not repeat`);
assert.notEqual(nextHistory.introOpening.split("|")[0], historySource!.history!.introOpening.split("|")[0], "intro opening rotates");

// 4. Legacy engine is still available and produces no planner report.
const legacy = await generateDraftsFromSource(source, now, "2026-12-14", { engine: "legacy" });
assert.equal(legacy.drafts[0].editorialReport, undefined);

// 5. Extra per-user signals reach the planner reader (friends, bucket list).
const withSignals = await generateDraftsFromSource({ ...source, signals: { u1: { friendCount: 3, bucketListArtists: ["Khruangbin"], friendsInterestedByEvent: { "ev-2": 2 } } } }, now, "2026-12-14");
assert.equal(withSignals.drafts.length, 1);
assert.equal(withSignals.drafts[0].editorialReport!.finalValidation.passed, true);

// 6. History is read from the table: delivered production rows only, and a missing table falls back to legacy sent drafts.
const row = (index: number, extra: Record<string, unknown> = {}) => ({
  user_id: "u1", newsletter_draft_id: "d1", edition_date: "2026-12-07", delivered_at: "2026-12-07T15:05:00Z", delivery_status: "delivered",
  generation_mode: "production", section_index: index, section_category: "deep_cut", artist_keys: ["big thief"], artist_ids: [], song_keys: ["big thief|not"],
  event_ids: [], news_source_ids: [], news_urls: [], topic_fingerprint: "fp", topic_tokens: ["big"], topic_theme: "song", topic_key: null, anecdote_key: null,
  stat_key: null, copy_variant: "deep_cut:0", opening_fingerprint: null, time_sensitive: false, content_summary: "s", recommendation_rationale: "r",
  intro_opening: "intro:1|x", ...extra,
});
const fakeDb = (tables: Record<string, { rows?: any[]; error?: { message: string } }>) => ({
  from: (table: string) => {
    const state = tables[table] ?? { rows: [] };
    const builder: any = {
      select: () => builder, in: () => builder, eq: () => builder, lt: () => builder, order: () => builder, limit: () => builder,
      then: (resolve: (value: any) => void) => resolve(state.error ? { data: null, error: state.error } : { data: state.rows ?? [], error: null }),
    };
    return builder;
  },
});
const fromTable = await loadDeliveredHistory(fakeDb({ newsletter_content_history: { rows: [row(0), row(1, { section_category: "music_news", artist_keys: [], song_keys: [] })] }, newsletter_drafts: { rows: [] } }) as any, ["u1"], "2026-12-14", new ArtistRegistry());
const editions = fromTable.byUser.get("u1") ?? [];
assert.equal(editions.length, 1);
assert.equal(editions[0].origin, "history_table");
assert.equal(editions[0].sections.length, 2);
assert.deepEqual(editions[0].sections[0].songKeys, ["big thief|not"]);
assert.equal(editions[0].introOpening, "intro:1|x");

const fallback = await loadDeliveredHistory(fakeDb({
  newsletter_content_history: { error: { message: 'relation "newsletter_content_history" does not exist' } },
  newsletter_drafts: { rows: [{ id: "old", user_id: "u1", edition_date: "2026-12-07", sent_at: "2026-12-07T15:00:00Z", sources: [{ kind: "news", url: "https://news.example.com/vinyl", label: "A new vinyl pressing plant opens in Baltimore", retrievedAt: "x" }] }] },
}) as any, ["u1"], "2026-12-14", new ArtistRegistry());
assert.equal(fallback.warnings.length, 1, "missing table is reported, not fatal");
assert.equal((fallback.byUser.get("u1") ?? []).length, 1, "legacy sent drafts still count, reconstructed from real sources");
const afterFallback = await generateDraftsFromSource({ ...source, history: fallback.byUser }, now, "2026-12-14");
const usedNews = afterFallback.drafts[0].sources.find((item) => item.kind === "history")!.history!.sections.flatMap((section) => section.newsUrls);
assert.ok(!usedNews.includes("https://news.example.com/vinyl"), "a delivered legacy story is never repeated");

// 8. Editions are not tied to Mondays or 10 a.m.: any date today or later works.
assert.equal(editionSendAt("2026-12-16").toISOString(), "2026-12-16T15:00:00.000Z", "a Wednesday edition resolves (EST)");
assert.equal(editionSendAt("2027-07-04").toISOString(), "2027-07-04T14:00:00.000Z", "a Sunday edition resolves (EDT)");
assert.equal(isCurrentOrFutureEditionDate("2026-12-14", now), true, "today is allowed");
assert.equal(isCurrentOrFutureEditionDate("2026-12-13", now), false, "yesterday is not");
assert.equal(isCurrentOrFutureEditionDate("2027-03-03", now), true);
assert.equal(isCurrentOrFutureEditionDate("not-a-date", now), false);
const wednesday = await generateDraftsFromSource(source, now, "2026-12-16");
assert.equal(wednesday.drafts.length, 1, "a non-Monday edition builds");
assert.equal((await generateDraftsFromSource(source, now)).editionDate, "2026-12-14", "default edition date is today, not the next Monday");

// 7. Drafts that carry no history (legacy engine) produce no fabricated history.
assert.equal(legacy.drafts[0].sources.some((item) => item.kind === "history"), false);

console.log("PASS: planner is the default engine; report + history persisted in sources; preview mode tagged; history carries forward; legacy engine intact; table and legacy history loading.");
