/**
 * Step 8: validate the complete rendered newsletter.
 *
 * Everything here checks the final text and links, not the plan. A plan can be
 * clean while the copy still names a second artist, so each mandatory rule is
 * re-checked against what the reader would actually see.
 *
 * "hard" violations block delivery. "warning" violations are reported only.
 */
import { findArtistMentions, type ArtistRegistry } from "./artists";
import { CATEGORY_META, type Candidate, type EditorialSection, type PlannerInput, type Violation } from "./types";
import { anecdoteSeen, artistSightings, newsSeen, reminderSuppressed, openingsSeen, songSeenRecently, statSeen, toTopicSig, type HistoryView } from "./history";
import { topicsSimilar } from "./topics";
import { MAX_SECTIONS, hasMinimum } from "./select";
import { clean } from "./write";

export const INTRO_UNIT = "intro";

export interface Envelope { subject: string; preheader: string; headline: string; intro: string; opening: string }

export interface ValidationContext {
  input: PlannerInput;
  registry: ArtistRegistry;
  view: HistoryView;
  envelope: Envelope;
  sections: EditorialSection[];
  candidates: Map<string, Candidate>;
  /** True when at least one eligible, unscreened-by-history concert exists. */
  concertEligible: boolean;
  discoveryCta?: { title: string; body: string; ctaLabel: string; ctaUrl: string } | null;
}

export interface ValidationResult {
  passed: boolean;
  violations: Violation[];
  /** Canonical artist key -> units (intro or section ids) that mention them. */
  artistUnits: Record<string, string[]>;
  uniqueArtists: string[];
}

const SPORTS = /\b(nfl|nba|mlb|nhl|mls|ncaa|wnba|playoffs?|touchdowns?|quarterbacks?|super ?bowl|world series|stanley cup|march madness|fantasy football|sportsbook|betting odds|point spread|football game|basketball game|baseball game|hockey game|soccer match|world cup|olympics?)\b/i;
const UNSUPPORTED = /\b(emerging|up[- ]and[- ]coming|rising (star|artist)|breakout|buzzing|going viral|goes viral|trending|critics (say|agree|love)|everyone(?:'s| is) talking|selling fast|going fast|almost sold out|best (band|album|show|live act) (ever|in the world)|greatest of all time|biggest (band|tour) in)\b/i;
const USER_BASE = /(\b\d[\d,.]*\s*\+?\s*(k|m)?\s*(synth\s+)?(users|members|listeners|music lovers|concert-?goers|other fans|fans)\b|\b(thousands|millions|hundreds) of (users|members|fans|people|listeners)\b|\b(synth'?s?|our) (community|user base|users|members)\b|\bjoin (the )?(thousands|millions|hundreds)\b)/i;
const PLACEHOLDER = /(\bundefined\b|\bnull\b|\bNaN\b|\[object|\{\{|\}\}|\$\{|\bTODO\b|\blorem\b|%s)/i;
const GENERIC = /\b(buckle up|dive (in|into)|delve|get ready (for|to)|don'?t miss out|you won'?t want to miss|sure to (delight|impress)|electrifying|unforgettable|vibrant (scene|tapestry)|tapestry|in the world of music|look no further|take your .{0,24} to the next level|stay tuned|rock your world|whether you'?re a|your ultimate|ultimate guide|can'?t-miss|a must[- ]see|mark your calendars)\b/i;
/** Claims about the reader that need evidence behind them. */
const PERSONAL_CLAIM = /\b(your (shows?|history|log|favou?rites?|usual|calendar|rotation|taste|top|concerts?|reviews?)|you (go|went|follow|logged|rated|gave|saved|marked|keep|listen|love|like|always|usually|tend)|you'?ve (been|logged|started|rated|reviewed|listened|seen|saved))\b/i;

const concertCategory = (section: EditorialSection) => section.category === "upcoming_concert" || section.category === "interested_reminder";

export const sectionText = (section: EditorialSection) => [
  section.eyebrow, section.title, section.body, ...(section.bullets ?? []), section.note ?? "", section.cta.label,
  ...(section.links ?? []).map((link) => link.label),
].join("\n");

const envelopeText = (envelope: Envelope) => [envelope.subject, envelope.preheader, envelope.headline, envelope.intro].join("\n");

const validHttp = (value?: string | null) => {
  if (!value) return null;
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url : null; } catch { return null; }
};

const sameUrl = (left?: string | null, right?: string | null) => {
  const a = validHttp(left); const b = validHttp(right);
  return Boolean(a && b && a.href === b.href);
};

/** A concert section is valid only when its event exists, is upcoming, and its links are real. */
const concertViolations = (section: EditorialSection, candidate: Candidate | undefined, input: PlannerInput): Violation[] => {
  const out: Violation[] = [];
  const fail = (message: string) => out.push({ code: "concert_link_invalid", severity: "hard", message: `${section.id}: ${message}`, sectionIds: [section.id], candidateIds: candidate ? [candidate.id] : undefined });
  const eventId = candidate?.eventIds[0];
  const event = eventId ? input.events.find((item) => item.id === eventId) : undefined;
  if (!candidate || !event) { fail("section does not reference a known event"); return out; }
  const cta = validHttp(section.cta.url);
  if (!cta) { fail("primary link is not a valid URL"); return out; }
  const idParam = [...cta.searchParams.values()].includes(event.id) || cta.href.includes(encodeURIComponent(event.id));
  if (!idParam || !/getsynth\.app$/.test(cta.hostname)) fail("primary link is not a Synth event link for this event");
  const ticket = (section.links ?? []).find((link) => /ticket/i.test(link.label));
  if (ticket) {
    if (!validHttp(ticket.url) || !sameUrl(ticket.url, event.ticketUrl)) fail("ticket link does not match the event's official ticket URL");
    if (event.ticketAvailable === false) fail("ticket link is shown for an event marked unavailable");
  }
  if (!ticket && event.ticketUrl && event.ticketAvailable !== false && validHttp(event.ticketUrl) && !section.note) {
    out.push({ code: "concert_link_invalid", severity: "warning", message: `${section.id}: an official ticket link exists but was not included`, sectionIds: [section.id] });
  }
  const body = sectionText(section);
  if (!body.toLowerCase().includes(event.venueName.toLowerCase().split(/[,(]/)[0].trim())) fail("section does not name the event venue");
  return out;
};

export const validateEdition = (ctx: ValidationContext): ValidationResult => {
  const { input, registry, view, envelope, sections, candidates } = ctx;
  const violations: Violation[] = [];
  const hard = (code: Violation["code"], message: string, sectionIds: string[], extra: Partial<Violation> = {}) =>
    violations.push({ code, severity: "hard", message, sectionIds, ...extra });
  const warn = (code: Violation["code"], message: string, sectionIds: string[]) =>
    violations.push({ code, severity: "warning", message, sectionIds });

  /* Section count. */
  if (sections.length > MAX_SECTIONS) hard("section_count", `${sections.length} sections exceeds the maximum of ${MAX_SECTIONS}`, sections.slice(MAX_SECTIONS).map((section) => section.id));
  if (!hasMinimum(sections.length)) hard("section_count", `Only ${sections.length} substantive sections could be built`, []);

  /* Category, purpose and subject uniqueness. */
  const seen = { category: new Map<string, string>(), purpose: new Map<string, string>(), subject: new Map<string, string>(), title: new Map<string, string>() };
  for (const section of sections) {
    const candidate = candidates.get(section.candidateId);
    const check = (map: Map<string, string>, key: string | undefined, code: Violation["code"], label: string) => {
      if (!key) return;
      const prior = map.get(key);
      if (prior) hard(code, `${label} "${key}" is used by both ${prior} and ${section.id}`, [section.id], { candidateIds: candidate ? [candidate.id] : undefined });
      else map.set(key, section.id);
    };
    check(seen.category, section.category, "category_duplicate", "Category");
    check(seen.purpose, section.purpose, "purpose_duplicate", "Editorial purpose");
    check(seen.subject, candidate?.subjectKey, "subject_duplicate", "Primary subject");
    check(seen.title, section.title.toLowerCase(), "topic_duplicate", "Title");
    if (!section.title.trim() || !section.body.trim() || !section.cta?.label?.trim() || !validHttp(section.cta?.url)) {
      hard("placeholder_text", `${section.id} has an empty title, body or call to action`, [section.id]);
    }
    if (section.purpose !== CATEGORY_META[section.category]?.purpose) hard("purpose_duplicate", `${section.id} does not carry its category's purpose`, [section.id]);
  }

  /* Topic overlap between sections (declared fingerprints and event ids). */
  const withCandidates = sections.map((section) => ({ section, candidate: candidates.get(section.candidateId) })).filter((item): item is { section: EditorialSection; candidate: Candidate } => Boolean(item.candidate));
  for (let i = 0; i < withCandidates.length; i += 1) {
    for (let j = i + 1; j < withCandidates.length; j += 1) {
      const left = withCandidates[i]; const right = withCandidates[j];
      const sharedEvent = left.candidate.eventIds.find((id) => right.candidate.eventIds.includes(id));
      if (sharedEvent || topicsSimilar(left.candidate.topic, right.candidate.topic)) {
        hard("topic_duplicate", `${left.section.id} and ${right.section.id} cover the same topic`, [right.section.id], { candidateIds: [right.candidate.id] });
      }
    }
  }

  /* One artist per newsletter, including the introduction. */
  const units: Array<{ id: string; text: string; declared: string[] }> = [
    { id: INTRO_UNIT, text: envelopeText(envelope), declared: [] },
    ...sections.map((section) => ({ id: section.id, text: sectionText(section), declared: candidates.get(section.candidateId)?.artistKeys ?? [] })),
  ];
  const artistUnits: Record<string, string[]> = {};
  for (const unit of units) {
    const keys = new Set([...unit.declared, ...findArtistMentions(unit.text, registry)]);
    for (const key of keys) (artistUnits[key] ??= []).push(unit.id);
  }
  for (const [key, where] of Object.entries(artistUnits)) {
    if (where.length > 1) {
      const priority = (id: string) => id === INTRO_UNIT ? -1 : sections.findIndex((section) => section.id === id);
      const concertIds = sections.filter(concertCategory).map((section) => section.id);
      // Keep the concert section (or the earliest section); replace the others.
      const keeper = where.find((id) => concertIds.includes(id)) ?? [...where].sort((a, b) => priority(a) - priority(b)).find((id) => id !== INTRO_UNIT) ?? where[0];
      const drop = where.filter((id) => id !== keeper);
      hard("artist_duplicate", `${registry.labelOf(key)} appears in ${where.length} places (${where.join(", ")})`, drop, {
        artistKey: key, candidateIds: drop.map((id) => sections.find((section) => section.id === id)?.candidateId).filter(Boolean) as string[],
      });
    }
  }

  /* Historical repetition, checked against the delivered history only. */
  const openings = openingsSeen(view);
  if (envelope.opening) {
    const [variant, fingerprint] = envelope.opening.includes("|") ? envelope.opening.split("|") : ["", envelope.opening];
    if ((fingerprint && openings.fingerprints.has(fingerprint)) || (variant && openings.variants.has(variant))) {
      hard("history_opening", "The introduction repeats a recent opening", [INTRO_UNIT]);
    }
  }
  for (const section of sections) {
    const candidate = candidates.get(section.candidateId);
    if (!candidate) continue;
    const reminder = candidate.timeSensitive && (concertCategory(section) || candidate.category === "review_reminder" || candidate.category === "social_connection");
    const extra = { candidateIds: [candidate.id] };
    if (reminder) {
      for (const key of candidate.artistKeys) {
        if (reminderSuppressed(view, key, candidate.facts.days)) hard("history_artist", `${registry.labelOf(key)} was in the previous edition and this reminder is not within a week`, [section.id], { ...extra, artistKey: key });
      }
    }
    if (!reminder) {
      for (const key of candidate.artistKeys) {
        const sightings = artistSightings(view, key);
        if (sightings.length) hard("history_artist", `${registry.labelOf(key)} was covered ${sightings[0].editionsAgo} edition(s) ago`, [section.id], { ...extra, artistKey: key });
      }
      for (const key of Object.keys(artistUnits).filter((item) => artistUnits[item].includes(section.id) && !candidate.artistKeys.includes(item))) {
        if (artistSightings(view, key).length) warn("history_artist", `${section.id} mentions ${registry.labelOf(key)}, who appeared in a recent edition`, [section.id]);
      }
      for (const old of view.recent.flatMap((edition) => edition.sections)) {
        if (String(old.category) === candidate.category && topicsSimilar(candidate.topic, toTopicSig(old))) {
          hard("history_topic", `${section.id} repeats a topic from a recent edition`, [section.id], extra);
          break;
        }
      }
    }
    for (const key of candidate.songKeys) if (songSeenRecently(view, key)) hard("history_song", `${key} was delivered within 90 days`, [section.id], extra);
    if ((candidate.newsIds.length || candidate.newsUrls.length) && newsSeen(view, candidate.newsIds, candidate.newsUrls)) hard("history_news", `${section.id} repeats a delivered news story`, [section.id], extra);
    if (candidate.anecdoteKey && anecdoteSeen(view, candidate.anecdoteKey)) hard("history_anecdote", `${section.id} repeats a delivered anecdote`, [section.id], extra);
    if (candidate.statKey && statSeen(view, candidate.statKey)) hard("history_statistic", `${section.id} repeats a delivered personal statistic`, [section.id], extra);
    if (!reminder && candidate.eventIds.length && view.recent.some((edition) => edition.sections.some((old) => old.eventIds.some((id) => candidate.eventIds.includes(id))))) {
      hard("history_event", `${section.id} features an event covered in a recent edition`, [section.id], extra);
    }
    if (openings.variants.has(section.copyVariant) && candidates.size) {
      warn("history_opening", `${section.id} reuses copy variant ${section.copyVariant} from a recent edition`, [section.id]);
    }
  }

  /* Text-level rules, applied to the introduction and every section. */
  for (const unit of units) {
    const section = sections.find((item) => item.id === unit.id);
    const candidate = section ? candidates.get(section.candidateId) : undefined;
    const ids = section ? [section.id] : [INTRO_UNIT];
    const extra = candidate ? { candidateIds: [candidate.id] } : {};
    // A reported headline and summary are sourced text. Only our own words are checked for claims.
    let own = unit.text;
    if (section?.category === "music_news" && candidate?.facts.item) {
      const reported = clean(String(candidate.facts.item.summary ?? ""));
      own = [section.cta.label, section.body.startsWith(reported) ? section.body.slice(reported.length) : ""].join("\n");
    }
    if (SPORTS.test(unit.text)) hard("non_music_content", `${unit.id} contains sports or other non-music content`, ids, extra);
    if (PLACEHOLDER.test(unit.text)) hard("placeholder_text", `${unit.id} contains placeholder or broken text`, ids, extra);
    if (USER_BASE.test(own)) hard("user_base_statistic", `${unit.id} refers to the size of the user base`, ids, extra);
    if (UNSUPPORTED.test(own)) hard("unsupported_claim", `${unit.id} makes a claim that cannot be verified from the data ("${own.match(UNSUPPORTED)?.[0]}")`, ids, extra);
    if (GENERIC.test(own)) hard("generic_phrase", `${unit.id} uses generic promotional phrasing ("${own.match(GENERIC)?.[0]}")`, ids, extra);
    if (candidate) {
      if (!candidate.personalized && PERSONAL_CLAIM.test(own)) hard("personalization_overclaim", `${unit.id} speaks about the reader without supporting data`, ids, extra);
      if (candidate.personalized && candidate.category !== "music_news" && candidate.evidence.length === 0) warn("personalization_overclaim", `${unit.id} is marked personalized but has no recorded evidence`, ids);
    }
  }

  /* Concert requirement, links and event verification. */
  const concerts = sections.filter(concertCategory);
  if (ctx.concertEligible && !concerts.length) hard("concert_missing", "An eligible upcoming concert exists but none is included", []);
  if (!concerts.length && !ctx.discoveryCta) hard("concert_missing", "No concert is included and no honest discovery call to action was provided", []);
  for (const section of sections) {
    if (concertCategory(section) || section.category === "review_reminder" || (section.category === "social_connection" && candidates.get(section.candidateId)?.eventIds.length)) {
      violations.push(...concertViolations(section, candidates.get(section.candidateId), input));
    }
    for (const link of [section.cta, ...(section.links ?? [])]) {
      if (!validHttp(link.url)) hard("link_invalid", `${section.id} has an invalid link (${link.label})`, [section.id]);
    }
  }
  if (!concerts.length && ctx.discoveryCta && !validHttp(ctx.discoveryCta.ctaUrl)) hard("link_invalid", "Discovery call to action has an invalid link", []);

  const uniqueArtists = Object.keys(artistUnits).filter((key) => artistUnits[key].length >= 1).map((key) => registry.labelOf(key));
  return { passed: !violations.some((violation) => violation.severity === "hard"), violations, artistUnits, uniqueArtists };
};
