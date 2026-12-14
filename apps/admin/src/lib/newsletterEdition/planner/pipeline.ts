/**
 * The global editorial planner.
 *
 *  1. profile   build a taste and activity profile (reuses Rewind + home-feed signals)
 *  2. history   read delivered content (history view is passed in)
 *  3. pool      collect candidates from every content source
 *  4. score     relevance, novelty, timeliness, quality, with diversity penalties
 *  5. screen    hard history rules (artist, song, news, anecdote, topic, statistic)
 *  6. plan      one coherent, balanced plan with at least one verified concert if possible
 *  7. write     sections are written from the approved plan only
 *  8. validate  the finished newsletter is checked as the reader would see it
 *  9. repair    failing sections are replaced from the pool; unfixable editions are withheld
 * 10. persist   the result carries structured history for the delivery-side trigger
 */
import type { ComposedEdition, EditionSource } from "../types";
import { formatIssueDate } from "../time";
import { ArtistRegistry, shortHash } from "./artists";
import { collectCandidates, eventLink, screenCandidates, type CandidateContext } from "./candidates";
import { buildHistoryView, openingsSeen, categoriesByEdition } from "./history";
import { canonicalGenre, LIBRARY_ANNIVERSARIES, LIBRARY_CONNECTIONS, LIBRARY_PERFORMANCES, LIBRARY_RECORDINGS, LIBRARY_STORIES } from "./library";
import { buildTasteProfile } from "./profile";
import { REPORT_VERSION, type EditorialQualityReport, type PersistedHistory, type RegeneratedSection, summarizeViolations } from "./report";
import { buildPlan, conflictsWith, fillPlan, MAX_SECTIONS, scoreCandidate, stateFrom } from "./select";
import { openingFingerprint } from "./topics";
import { CATEGORY_META, type Candidate, type EditorialPlan, type EditorialPlanSection, type EditorialSection, type PlannerInput, type RejectedCandidate, type Violation } from "./types";
import { INTRO_UNIT, validateEdition, type ValidationResult } from "./validate";
import { writeIntro, writeSection, type IntroDraft, type WriteContext } from "./write";

const APP_URL = "https://join.getsynth.app/";
const PROFILE_EDIT_URL = "https://join.getsynth.app/profile-edit";
const DEFAULT_REPAIR_ATTEMPTS = 6;

export interface PlannerResult {
  /** Null when the newsletter failed mandatory validation and was withheld. */
  edition: ComposedEdition | null;
  report: EditorialQualityReport;
  history: PersistedHistory | null;
  plan: EditorialPlan;
}

const isConcert = (candidate: Candidate) => Boolean(CATEGORY_META[candidate.category].concert);

const registerKnownNames = (input: PlannerInput) => {
  const { registry, reader } = input;
  for (const event of input.events) registry.refs(event.artistName, event.artistId);
  for (const review of reader.reviews) registry.refs(review.artistName, review.artistId);
  for (const name of [
    ...(reader.topArtists ?? []), ...(reader.followedArtists ?? []), ...(reader.listenedArtists ?? []), ...(reader.onboardingArtists ?? []),
    ...(reader.shortTermArtists ?? []), ...(reader.longTermArtists ?? []), ...(reader.bucketListArtists ?? []), ...(reader.otherFiveStarArtists ?? []),
  ]) registry.refs(name);
  for (const rec of LIBRARY_RECORDINGS) registry.refs(rec.artist);
  for (const item of [...LIBRARY_PERFORMANCES, ...LIBRARY_ANNIVERSARIES, ...LIBRARY_STORIES, ...LIBRARY_CONNECTIONS]) item.artists.forEach((name) => registry.refs(name));
  for (const listen of input.listens) if (listen.artistName) registry.refs(listen.artistName);
};

const buildArtistGenres = (input: PlannerInput) => {
  const map = new Map<string, string[]>();
  const add = (name: string, genres: string[] | undefined) => {
    for (const ref of input.registry.refs(name)) {
      const list = map.get(ref.key) ?? [];
      for (const genre of genres ?? []) { const canonical = canonicalGenre(genre); if (canonical && !list.includes(canonical)) list.push(canonical); }
      map.set(ref.key, list);
    }
  };
  for (const event of input.events) add(event.artistName, event.genres);
  for (const review of input.reader.reviews) add(review.artistName, review.genres);
  for (const rec of LIBRARY_RECORDINGS) add(rec.artist, rec.genres);
  for (const item of [...LIBRARY_PERFORMANCES, ...LIBRARY_ANNIVERSARIES, ...LIBRARY_STORIES]) item.artists.forEach((name) => add(name, item.genres));
  return map;
};

const discoveryCtaFor = (input: PlannerInput, hasPlace: boolean) => hasPlace
  ? {
    title: "Find a show worth the night out",
    body: `We don't have a verified upcoming concert that fits what you listen to${input.reader.city ? ` near ${input.reader.city}` : " near you"} this week, so rather than guess, browse what's on and mark the ones that interest you. Those become the shows we remind you about.`,
    ctaLabel: "Browse upcoming shows",
    ctaUrl: APP_URL,
  }
  : {
    title: "Tell us where you go out",
    body: "Add your city and we can match you with real upcoming concerts instead of guessing. Until then, you can browse what's on across Synth.",
    ctaLabel: "Set your city",
    ctaUrl: PROFILE_EDIT_URL,
  };

const orderSections = (sections: EditorialPlanSection[]) => {
  // The concert leads (it is the actionable section); the rest keep their score order.
  const concert = sections.filter((section) => isConcert(section.candidate));
  const rest = sections.filter((section) => !isConcert(section.candidate));
  return [...concert, ...rest.sort((a, b) => b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))];
};

export const planEdition = (input: PlannerInput): PlannerResult => {
  const { reader, sendAt, editionDate } = input;
  const registry = input.registry;
  registerKnownNames(input);

  /* 1-2. Profile and history. */
  const artistGenres = buildArtistGenres(input);
  const profile = buildTasteProfile(reader, registry, { sendAt, events: input.events, artistGenres });
  const view = buildHistoryView(input.history, editionDate, sendAt);
  const ctx: CandidateContext = { input, profile, registry, view, artistGenres };

  /* 3-6. Pool, score, screen, plan. */
  const all = collectCandidates(ctx);
  const screened = screenCandidates(ctx, all);
  const plan = buildPlan(all, screened, view, { eventsInInventory: input.events.length, hasPlace: profile.has.location });
  const byId = new Map(all.map((candidate) => [candidate.id, candidate]));
  const concertEligible = screened.kept.some(isConcert);

  const writeContext: WriteContext = { input, view, usedVariants: openingsSeen(view).variants, taste: profile.tasteGenres.slice(0, 6) };
  const maxAttempts = input.maxRepairAttempts ?? DEFAULT_REPAIR_ATTEMPTS;
  const rejected: RejectedCandidate[] = [...plan.rejected];
  const regenerated: RegeneratedSection[] = [];
  const repaired: Violation[] = [];
  const blocked = new Set<string>();

  let planned = orderSections(plan.sections);
  let sections: EditorialSection[] = [];
  let intro: IntroDraft | null = null;
  let result: ValidationResult | null = null;
  let attempts = 0;
  let salt = 0;

  /* 7-9. Write, validate, repair. */
  for (; attempts <= maxAttempts; attempts += 1) {
    writeContext.salt = salt;
    sections = planned.map((item, index) => writeSection(item.candidate, writeContext, index));
    intro = writeIntro(planned, writeContext);
    const noConcert = !sections.some((section) => section.category === "upcoming_concert" || section.category === "interested_reminder");
    result = validateEdition({
      input, registry, view, sections, candidates: byId,
      envelope: { subject: intro.subject, preheader: intro.preheader, headline: intro.headline, intro: intro.intro, opening: intro.opening },
      concertEligible,
      discoveryCta: noConcert ? discoveryCtaFor(input, profile.has.location) : null,
    });
    if (result.passed || attempts === maxAttempts) break;

    const hard = result.violations.filter((violation) => violation.severity === "hard");
    repaired.push(...hard);
    const replaceIds = new Set<string>();
    let introFailed = false;
    for (const violation of hard) {
      for (const id of violation.sectionIds) {
        if (id === INTRO_UNIT) introFailed = true;
        else replaceIds.add(id);
      }
    }
    const needsConcert = hard.some((violation) => violation.code === "concert_missing" && concertEligible);
    const needsSections = hard.some((violation) => violation.code === "section_count");
    if (!replaceIds.size && !introFailed && !needsConcert && !needsSections) break; // nothing the planner can change

    if (introFailed) salt += 1;
    for (const id of replaceIds) {
      const index = sections.findIndex((section) => section.id === id);
      if (index < 0) continue;
      const failing = planned[index].candidate;
      blocked.add(failing.id);
      const reason = hard.filter((violation) => violation.sectionIds.includes(id)).map((violation) => violation.message).join("; ");
      regenerated.push({ attempt: attempts + 1, replacedSectionId: id, replacedCategory: failing.category, replacedCandidateId: failing.id, reason });
      rejected.push({ id: failing.id, category: failing.category, subject: failing.subjectKey, reasons: [`Failed final validation: ${reason}`] });
    }
    let remaining = planned.filter((_, index) => !replaceIds.has(sections[index].id));

    if (needsConcert && !remaining.some((item) => isConcert(item.candidate))) {
      // Make room for a verified concert, dropping whatever it conflicts with.
      const concerts = screened.kept.filter((candidate) => isConcert(candidate) && !blocked.has(candidate.id));
      const base = remaining;
      const best = concerts
        .map((candidate) => {
          const asSection = { candidate, score: 0, scoreParts: {} as EditorialPlanSection["scoreParts"] };
          const dropped = base.filter((item) => conflictsWith(item.candidate, stateFrom([asSection])).length > 0);
          return { candidate, dropped };
        })
        .sort((a, b) => a.dropped.length - b.dropped.length || Number(b.candidate.category === "interested_reminder") - Number(a.candidate.category === "interested_reminder") || a.candidate.id.localeCompare(b.candidate.id))[0];
      if (best) {
        for (const item of best.dropped) {
          regenerated.push({ attempt: attempts + 1, replacedSectionId: item.candidate.id, replacedCategory: item.candidate.category, replacedCandidateId: item.candidate.id, reason: `Removed to make room for the required concert ${best.candidate.id}` });
        }
        remaining = base.filter((item) => !best.dropped.includes(item));
        const state = stateFrom(remaining);
        remaining.push({ candidate: best.candidate, score: scoreCandidate(best.candidate, state, view).total, scoreParts: scoreCandidate(best.candidate, state, view) });
      }
    }
    const refill = fillPlan(screened.kept, view, remaining, { blocked, minScore: 0.1, requireConcert: true, maxSections: Math.min(MAX_SECTIONS, Math.max(remaining.length + replaceIds.size, 5)) });
    planned = orderSections(refill.sections);
  }

  const finalResult = result!;
  const finalIntro = intro!;
  const hardRemaining = finalResult.violations.filter((violation) => violation.severity === "hard");
  const withheld = hardRemaining.length > 0;
  const noConcert = !sections.some((section) => section.category === "upcoming_concert" || section.category === "interested_reminder");
  const discoveryCta = noConcert ? discoveryCtaFor(input, profile.has.location) : null;

  /* Report. */
  const plannedById = new Map(planned.map((item) => [item.candidate.id, item.candidate]));
  const concertSection = sections.find((section) => section.category === "upcoming_concert" || section.category === "interested_reminder");
  const concertCandidate = concertSection ? plannedById.get(concertSection.candidateId) : undefined;
  const concertLinkProblems = finalResult.violations.some((violation) => violation.code === "concert_link_invalid" && violation.severity === "hard");
  const kind: EditorialQualityReport["concert"]["kind"] = !concertCandidate ? "none"
    : concertCandidate.category === "interested_reminder" ? "interested" : concertCandidate.facts.scope === "regional" ? "regional" : "local";
  const personalizationEvidence = sections.map((section) => {
    const candidate = plannedById.get(section.candidateId);
    return { sectionId: section.id, category: section.category, personalized: Boolean(candidate?.personalized), evidence: candidate?.evidence ?? [] };
  });
  const report: EditorialQualityReport = {
    engine: "planner",
    version: REPORT_VERSION,
    mode: input.mode ?? "production",
    editionDate,
    dataStrength: profile.strength,
    uniqueArtists: finalResult.uniqueArtists,
    artistPlacements: Object.fromEntries(Object.entries(finalResult.artistUnits).map(([key, where]) => [registry.labelOf(key), where])),
    duplicateArtistViolations: summarizeViolations(hardRemaining, ["artist_duplicate"]),
    duplicateTopicViolations: summarizeViolations(hardRemaining, ["topic_duplicate", "subject_duplicate", "category_duplicate", "purpose_duplicate"]),
    historicalRepetitionViolations: summarizeViolations(hardRemaining, ["history_artist", "history_song", "history_news", "history_topic", "history_event", "history_anecdote", "history_opening", "history_statistic"]),
    categoriesSelected: sections.map((section) => section.category),
    previousCategories: categoriesByEdition(view),
    deliveredEditionsConsidered: view.editions.length,
    historyOrigins: [...new Set(view.editions.map((edition) => edition.origin))],
    recommendationRationales: sections.map((section) => ({ sectionId: section.id, category: section.category, title: section.title, rationale: plannedById.get(section.candidateId)?.rationale ?? "" })),
    personalizationEvidence,
    concert: {
      included: Boolean(concertSection),
      kind,
      eventId: concertCandidate?.eventIds[0] ?? null,
      synthLink: concertSection?.cta.url ?? null,
      ticketLink: concertSection?.links?.find((link) => /ticket/i.test(link.label))?.url ?? null,
      linkValidation: concertSection ? (concertLinkProblems ? "invalid" : "valid") : "not_applicable",
      eligibleInventory: concertEligible,
      reasonNoConcert: concertSection ? null : plan.noConcertReason ?? "No eligible concert",
      discoveryCtaUsed: Boolean(discoveryCta),
    },
    unsupportedClaims: summarizeViolations(finalResult.violations, ["unsupported_claim", "personalization_overclaim"]),
    rejectedCandidates: rejected.slice(0, 80),
    rejectedCandidateCount: rejected.length,
    regeneratedSections: regenerated,
    repairedViolations: repaired,
    finalValidation: {
      passed: !withheld,
      attempts: attempts + 1,
      hardViolations: hardRemaining,
      warnings: finalResult.violations.filter((violation) => violation.severity === "warning"),
    },
    withheld,
  };

  /* 10. Structured history for persistence. */
  const history: PersistedHistory = {
    version: 1,
    editionDate,
    mode: input.mode ?? "production",
    introOpening: finalIntro.opening,
    introVariant: finalIntro.variant,
    sections: sections.map((section, index) => {
      const candidate = plannedById.get(section.candidateId)!;
      const mentioned = Object.entries(finalResult.artistUnits).filter(([, where]) => where.includes(section.id)).map(([key]) => key);
      const artistKeys = [...new Set([...candidate.artistKeys, ...mentioned])];
      return {
        position: index + 1,
        title: section.title,
        category: section.category,
        artistKeys,
        artistIds: [...new Set(artistKeys.flatMap((key) => registry.idsOf(key)))],
        songKeys: candidate.songKeys,
        eventIds: candidate.eventIds,
        newsIds: candidate.newsIds,
        newsUrls: candidate.newsUrls,
        topicFingerprint: candidate.topic.fingerprint,
        topicTokens: candidate.topic.tokens,
        topicTheme: candidate.topic.theme,
        topicKey: candidate.topic.key,
        anecdoteKey: candidate.anecdoteKey,
        statKey: candidate.statKey,
        copyVariant: section.copyVariant,
        openingFingerprint: openingFingerprint(section.body),
        timeSensitive: candidate.timeSensitive,
        summary: `${section.title}. ${section.body.split(/(?<=[.!?])\s/)[0] ?? ""}`.slice(0, 280),
        rationale: candidate.rationale,
      };
    }),
  };

  if (withheld) return { edition: null, report, history: null, plan };

  /* Compose the edition. */
  const retrievedAt = input.retrievedAt;
  const sources: EditionSource[] = [];
  for (const section of sections) {
    const candidate = plannedById.get(section.candidateId)!;
    const event = candidate.facts.event ?? candidate.facts.localEvent;
    if (event && candidate.eventIds.length) {
      sources.push({ kind: "event", url: eventLink(event, reader.userId), retrievedAt, label: `Show ${event.id}` });
      sources.push({ kind: "event", url: eventLink(event, reader.userId), retrievedAt, label: `Artist ${event.artistName}` });
      if (candidate.links.some((link) => /ticket/i.test(link.label))) {
        const ticket = candidate.links.find((link) => /ticket/i.test(link.label))!;
        sources.push({ kind: "event", url: ticket.url, retrievedAt, label: `Tickets ${event.id}` });
      }
    }
    for (const url of candidate.newsUrls) sources.push({ kind: "news", url, retrievedAt, label: candidate.facts.item?.title ?? url });
    if (candidate.facts.rec) sources.push({ kind: "listen", url: candidate.facts.rec.url, retrievedAt, label: `${candidate.facts.rec.artist}, ${candidate.facts.rec.track}` });
    if (["historic_performance", "anniversary", "behind_the_music", "artist_connection"].includes(section.category) && candidate.links[0]) {
      sources.push({ kind: "editorial", url: candidate.links[0].url, retrievedAt, label: candidate.facts.item?.title ?? candidate.facts.item?.work ?? section.title });
    }
  }
  const legacyReport = {
    editorial: report,
    sections: ["introduction", ...sections.map((section) => section.category)],
    sourceCounts: {
      reviews: reader.reviews.length, fiveStarReviews: reader.fiveStarCount, streamingArtists: (reader.topArtists ?? []).length,
      candidateEvents: input.events.length, newsStories: input.news.length, personalListens: input.listens.filter((item) => !item.evergreen && item.trackName).length,
    },
    personalizationEvidence: [
      `Data strength: ${profile.strength}`,
      ...(profile.tasteGenres.length ? [`Taste genres: ${profile.tasteGenres.slice(0, 4).join(", ")}`] : []),
      ...personalizationEvidence.filter((item) => item.personalized).flatMap((item) => item.evidence.map((line) => `${item.category}: ${line}`)).slice(0, 14),
    ],
    missingData: [
      ...(!profile.has.reviews ? ["No concert history"] : []),
      ...(!profile.has.streaming ? ["No streaming artists in the source"] : []),
      ...(!profile.has.location ? ["No location; no local shows inferred"] : []),
      ...(!concertSection ? [`No concert included: ${plan.noConcertReason ?? "none eligible"}`] : []),
    ],
    warnings: finalResult.violations.filter((violation) => violation.severity === "warning").map((violation) => violation.message),
    featuredArtists: finalResult.uniqueArtists,
  };
  sources.push({ kind: "quality", url: APP_URL, retrievedAt, label: "Quality report", report: legacyReport });
  sources.push({ kind: "history", url: APP_URL, retrievedAt, label: "Editorial content history", history });

  const edition: ComposedEdition = {
    subject: finalIntro.subject,
    preheader: finalIntro.preheader,
    issueLabel: `${formatIssueDate(editionDate)} · Issue No. ${input.issueNumber}`,
    headline: finalIntro.headline,
    intro: finalIntro.intro,
    shows: [],
    updates: [],
    sections,
    discoveryCta: discoveryCta ?? undefined,
    locationPrompt: !profile.has.location ? { label: "Set your city to get upcoming concerts near you", url: PROFILE_EDIT_URL } : undefined,
    sources,
    qualityReport: legacyReport,
  };
  return { edition, report, history, plan };
};

export { ArtistRegistry, shortHash };
