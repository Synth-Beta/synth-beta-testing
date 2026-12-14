/**
 * Steps 4-6: score candidates, apply diversity constraints, build the plan.
 *
 * Relevance alone never decides selection. Every pick is scored on relevance,
 * novelty, timeliness and quality, then penalised for resembling anything already
 * chosen for this edition. Hard constraints (one artist per newsletter, one
 * category and purpose per newsletter, no topic repeats) are enforced here and
 * again, independently, by the validator.
 */
import { artistSightings, categoryRecencyPenalty, type HistoryView } from "./history";
import { topicsSimilar } from "./topics";
import { venueKey } from "./profile";
import { CATEGORY_META, type Candidate, type EditorialPlan, type EditorialPlanSection, type Familiarity, type RejectedCandidate } from "./types";

export const MIN_SECTIONS = 5;
export const MAX_SECTIONS = 7;
const HARD_FLOOR_SECTIONS = 4;

export interface SelectionState {
  sections: EditorialPlanSection[];
  usedArtists: Set<string>;
  usedSubjects: Set<string>;
  usedCategories: Set<string>;
  usedPurposes: Set<string>;
  usedSongs: Set<string>;
  usedAnecdotes: Set<string>;
}

export const emptyState = (): SelectionState => ({
  sections: [], usedArtists: new Set(), usedSubjects: new Set(), usedCategories: new Set(),
  usedPurposes: new Set(), usedSongs: new Set(), usedAnecdotes: new Set(),
});

export const stateFrom = (sections: EditorialPlanSection[]): SelectionState => {
  const state = emptyState();
  for (const section of sections) addToState(state, section);
  return state;
};

const addToState = (state: SelectionState, section: EditorialPlanSection) => {
  const c = section.candidate;
  state.sections.push(section);
  c.artistKeys.forEach((key) => state.usedArtists.add(key));
  state.usedSubjects.add(c.subjectKey);
  state.usedCategories.add(c.category);
  state.usedPurposes.add(c.purpose);
  c.songKeys.forEach((key) => state.usedSongs.add(key));
  if (c.anecdoteKey) state.usedAnecdotes.add(c.anecdoteKey);
};

/** Venues a section talks about, so a spotlight and a local-scene round-up never lean on the same room. */
const venuesOf = (candidate: Candidate): string[] =>
  candidate.category === "venue_spotlight" ? [candidate.subjectKey.replace(/^venue:/, "")]
    : candidate.category === "local_scene" ? (candidate.facts.venues ?? []).slice(0, 2).map((venue: { name: string }) => venueKey(venue.name))
    : [];

/** Reasons a candidate cannot join the sections already selected. Empty = compatible. */
export const conflictsWith = (candidate: Candidate, state: SelectionState): string[] => {
  const reasons: string[] = [];
  if (state.usedCategories.has(candidate.category)) reasons.push(`Category ${candidate.category} already used in this edition`);
  if (state.usedPurposes.has(candidate.purpose)) reasons.push(`Editorial purpose ${candidate.purpose} already used in this edition`);
  if (state.usedSubjects.has(candidate.subjectKey)) reasons.push(`Primary subject ${candidate.subjectKey} already used in this edition`);
  const artist = candidate.artistKeys.find((key) => state.usedArtists.has(key));
  if (artist) reasons.push(`Artist ${artist} already featured in another section`);
  const song = candidate.songKeys.find((key) => state.usedSongs.has(key));
  if (song) reasons.push(`Recording ${song} already used in this edition`);
  if (candidate.anecdoteKey && state.usedAnecdotes.has(candidate.anecdoteKey)) reasons.push("Anecdote already used in this edition");
  const venues = venuesOf(candidate);
  if (venues.length && state.sections.some((section) => venuesOf(section.candidate).some((key) => venues.includes(key)))) reasons.push("Venue already covered by another section");
  const similar = state.sections.find((section) => topicsSimilar(candidate.topic, section.candidate.topic));
  if (similar) reasons.push(`Topic overlaps with ${similar.candidate.category}`);
  return reasons;
};

const genreSimilarity = (left: string[], right: string[]) => {
  if (!left.length || !right.length) return 0;
  const shared = left.filter((genre) => right.includes(genre)).length;
  return shared / new Set([...left, ...right]).size;
};

export const scoreCandidate = (candidate: Candidate, state: SelectionState, view: HistoryView): EditorialPlanSection["scoreParts"] & { total: number } => {
  // Novelty: penalise recent category use, and artists seen beyond the hard four-edition window.
  let novelty = 1 - categoryRecencyPenalty(view, candidate.category) * 0.35;
  const older = view.editions.slice(4, 12);
  for (const key of candidate.artistKeys) {
    const sightings = artistSightings(view, key);
    if (sightings.length) novelty -= 0.25; // only reachable for time-sensitive reminders
    if (older.some((edition) => edition.sections.some((section) => section.artistKeys.includes(key)))) novelty -= 0.15;
  }
  if (candidate.eventIds.length) {
    const repeats = view.editions.reduce((sum, edition) => sum + edition.sections.filter((section) => section.eventIds.some((id) => candidate.eventIds.includes(id))).length, 0);
    novelty -= repeats * 0.15;
  }
  novelty = Math.max(0, Math.min(1, novelty));

  // Diversity: resemble nothing already picked.
  let diversity = 0;
  for (const section of state.sections) diversity += genreSimilarity(candidate.genres, section.candidate.genres) * 0.18;
  diversity = Math.min(0.4, diversity);

  // Balance: reward under-represented kinds, discourage a pile of familiar picks.
  const counts = new Map<Familiarity, number>();
  for (const section of state.sections) counts.set(section.candidate.familiarity, (counts.get(section.candidate.familiarity) ?? 0) + 1);
  let balance = (counts.get(candidate.familiarity) ?? 0) === 0 ? 0.08 : 0;
  if (candidate.familiarity === "familiar" && (counts.get("familiar") ?? 0) >= 2) balance -= 0.2;
  if (candidate.familiarity === "personal" && (counts.get("personal") ?? 0) >= 3) balance -= 0.12;
  if (candidate.familiarity === "unexpected" && (counts.get("unexpected") ?? 0) >= 1) balance -= 0.15;

  const parts = { relevance: candidate.relevance, novelty, timeliness: candidate.timeliness, quality: candidate.quality, diversity, balance };
  const total = candidate.relevance * 0.38 + novelty * 0.22 + candidate.timeliness * 0.2 + candidate.quality * 0.12 + balance - diversity;
  return { ...parts, total };
};

const isConcert = (candidate: Candidate) => Boolean(CATEGORY_META[candidate.category].concert);

/** Interested events first, then local recommendations, then regional ones. */
const concertPriority = (candidate: Candidate) =>
  candidate.category === "interested_reminder" ? 0 : candidate.facts.scope === "regional" ? 2 : 1;

export interface FillOptions {
  minScore?: number;
  maxSections?: number;
  blocked?: Set<string>;
  requireConcert?: boolean;
}

/** Greedily add compatible, high-scoring candidates to an existing selection. */
export const fillPlan = (
  pool: Candidate[],
  view: HistoryView,
  existing: EditorialPlanSection[] = [],
  options: FillOptions = {},
): { sections: EditorialPlanSection[]; leftovers: RejectedCandidate[] } => {
  const max = options.maxSections ?? MAX_SECTIONS;
  const blocked = options.blocked ?? new Set<string>();
  const state = stateFrom(existing);
  const usable = pool.filter((candidate) => !blocked.has(candidate.id));
  const take = (candidate: Candidate) => {
    const scored = scoreCandidate(candidate, state, view);
    addToState(state, { candidate, score: scored.total, scoreParts: scored });
  };

  if ((options.requireConcert ?? true) && !state.sections.some((section) => isConcert(section.candidate))) {
    const concerts = usable.filter(isConcert).filter((candidate) => conflictsWith(candidate, state).length === 0);
    const best = concerts
      .map((candidate) => ({ candidate, priority: concertPriority(candidate), score: scoreCandidate(candidate, state, view).total }))
      .sort((a, b) => a.priority - b.priority || b.score - a.score || a.candidate.id.localeCompare(b.candidate.id))[0];
    if (best) take(best.candidate);
  }

  // An artist with a saved, imminent show is spoken for. Other sections do not take
  // that artist, so the saved date is not crowded out by a deep cut or a news item.
  const claimed = new Set(usable.filter((candidate) => candidate.category === "interested_reminder" && (candidate.facts.days ?? 99) <= 10).flatMap((candidate) => candidate.artistKeys));
  const minScore = options.minScore ?? 0.38;
  while (state.sections.length < max) {
    const ranked = usable
      .filter((candidate) => !state.sections.some((section) => section.candidate.id === candidate.id))
      .filter((candidate) => conflictsWith(candidate, state).length === 0)
      .filter((candidate) => isConcert(candidate) || candidate.category === "review_reminder" || !candidate.artistKeys.some((key) => claimed.has(key)))
      .map((candidate) => ({ candidate, scored: scoreCandidate(candidate, state, view) }))
      .sort((a, b) => b.scored.total - a.scored.total || a.candidate.id.localeCompare(b.candidate.id));
    const best = ranked[0];
    if (!best) break;
    // Past the minimum count, stop once the next-best pick is weak rather than filling with noise.
    const threshold = state.sections.length >= MIN_SECTIONS ? Math.max(minScore, 0.5) : minScore;
    if (best.scored.total < threshold) break;
    take(best.candidate);
  }

  const leftovers: RejectedCandidate[] = [];
  const chosen = new Set(state.sections.map((section) => section.candidate.id));
  const finalState = stateFrom(state.sections);
  for (const candidate of usable) {
    if (chosen.has(candidate.id)) continue;
    const conflicts = conflictsWith(candidate, finalState);
    const score = scoreCandidate(candidate, finalState, view).total;
    leftovers.push({
      id: candidate.id, category: candidate.category, subject: candidate.subjectKey,
      reasons: conflicts.length ? conflicts : [`Outranked (score ${score.toFixed(2)})`],
    });
  }
  return { sections: state.sections, leftovers };
};

export const noConcertExplanation = (all: Candidate[], screened: Candidate[], eventsInInventory: number, hasPlace: boolean) => {
  const concerts = all.filter(isConcert);
  if (!eventsInInventory) return "No upcoming events were available in the inventory loaded for this edition.";
  if (!concerts.length) return hasPlace
    ? "No upcoming event within the local radius, regional range, or saved by the reader passed eligibility (date, venue, link)."
    : "No saved location and no saved interested events, so no concert could be matched honestly.";
  if (!screened.some(isConcert)) return "Every eligible concert was filtered by the history rules (same artist or event delivered in the last four editions).";
  return "Eligible concerts conflicted with other mandatory constraints.";
};

export const buildPlan = (
  allCandidates: Candidate[],
  screened: { kept: Candidate[]; rejected: RejectedCandidate[] },
  view: HistoryView,
  context: { eventsInInventory: number; hasPlace: boolean },
  options: FillOptions = {},
): EditorialPlan => {
  const first = fillPlan(screened.kept, view, [], options);
  let sections = first.sections;
  let leftovers = first.leftovers;
  // Fewer than the target: relax the quality threshold, never the hard constraints.
  if (sections.length < MIN_SECTIONS) {
    const relaxed = fillPlan(screened.kept, view, sections, { ...options, minScore: 0.12, requireConcert: false });
    sections = relaxed.sections;
    leftovers = relaxed.leftovers;
  }
  const concert = sections.find((section) => isConcert(section.candidate))?.candidate;
  return {
    sections,
    concertKind: concert ? (concert.category === "interested_reminder" ? "interested" : concert.facts.scope === "regional" ? "regional" : "local") : "none",
    noConcertReason: concert ? undefined : noConcertExplanation(allCandidates, screened.kept, context.eventsInInventory, context.hasPlace),
    rejected: [...screened.rejected, ...leftovers.slice(0, 40)],
  };
};

export const hasMinimum = (count: number) => count >= HARD_FLOOR_SECTIONS;
