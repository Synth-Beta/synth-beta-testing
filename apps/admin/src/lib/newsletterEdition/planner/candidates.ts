/**
 * Step 3: collect a diverse pool of candidate content.
 *
 * Candidates carry their own evidence and identity (artist keys, song keys,
 * event ids, topic signature). Nothing here writes copy. Hard history rules are
 * applied later by `screenCandidates`, so the report can list every rejection.
 */
import { buildShareLandingUrl } from "../../../../../../packages/synth-shared/src/shareUrl";
import { eventWithinSavedLocation, milesBetween } from "../../../../../../supabase/functions/newsletter-send/nearby";
import { isMusicRelatedStory, meaningfulSummary } from "../../../../../../supabase/functions/newsletter-send/news";
import { storyTasteScore } from "../../../../../../supabase/functions/newsletter-send/editorial";
import { EDITORIAL_LISTENS } from "../../../../../../supabase/functions/newsletter-send/editorial";
import type { EditionEvent, EditionNews } from "../types";
import { formatEventWhen, isUpcoming } from "../time";
import { findArtistMentions, type ArtistRegistry } from "./artists";
import {
  adjacentGenres, canonicalGenre, LIBRARY_ANNIVERSARIES, LIBRARY_CONNECTIONS, LIBRARY_PERFORMANCES, LIBRARY_RECORDINGS,
  LIBRARY_STORIES, spotifySearch, wikipedia,
} from "./library";
import { anecdoteSeen, artistSightings, reminderSuppressed, newsSeen, normalizeTrack, songKey, songSeenRecently, statSeen, toTopicSig, type HistoryView, sectionsOf, RECENT_EDITIONS } from "./history";
import type { TasteProfile } from "./profile";
import { venueKey } from "./profile";
import { topicSignature, topicsSimilar } from "./topics";
import { CATEGORY_META, type Candidate, type Familiarity, type PlannerInput, type RejectedCandidate, type SectionCategory } from "./types";

const APP_ORIGIN = "https://join.getsynth.app";
const APP_URL = "https://join.getsynth.app/";
const DAY_MS = 86400000;
const NEWS_WINDOW_MS = 14 * DAY_MS;
export const REGIONAL_MILES = 200;

export interface CandidateContext {
  input: PlannerInput;
  profile: TasteProfile;
  registry: ArtistRegistry;
  view: HistoryView;
  /** Canonical artist key -> genres, from events and the curated library. */
  artistGenres: Map<string, string[]>;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const validUrl = (input?: string | null): string | null => {
  if (!input) return null;
  try { const url = new URL(input); return /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; }
};
const genresOf = (list?: string[]) => [...new Set((list ?? []).map(canonicalGenre).filter(Boolean))];
const overlap = (left: string[], right: string[]) => left.filter((item) => right.includes(item)).length;

export const eventLink = (event: EditionEvent, referrerId?: string | null) =>
  buildShareLandingUrl(APP_ORIGIN, "event", event.id, referrerId);

const daysUntil = (event: EditionEvent, sendAt: Date) => {
  const t = Date.parse(`${event.eventDate.slice(0, 10)}T20:00:00Z`);
  return Number.isFinite(t) ? (t - sendAt.getTime()) / DAY_MS : Number.POSITIVE_INFINITY;
};

const distanceMiles = (reader: PlannerInput["reader"], event: EditionEvent) =>
  reader.latitude != null && reader.longitude != null && event.latitude != null && event.longitude != null
    ? milesBetween(reader.latitude, reader.longitude, event.latitude, event.longitude)
    : null;

/** Build a candidate with a topic signature and the category's purpose. */
const make = (
  ctx: CandidateContext,
  base: Omit<Candidate, "purpose" | "topic" | "songKeys" | "eventIds" | "newsIds" | "newsUrls" | "links" | "evidence" | "facts" | "genres" | "timeSensitive" | "personalized"> &
    Partial<Pick<Candidate, "songKeys" | "eventIds" | "newsIds" | "newsUrls" | "links" | "evidence" | "facts" | "genres" | "timeSensitive" | "personalized">> & {
      topicText: string; topicKey?: string;
    },
): Candidate => {
  const { topicText, topicKey, ...rest } = base;
  return {
    songKeys: [], eventIds: [], newsIds: [], newsUrls: [], links: [], evidence: [], facts: {}, genres: [], timeSensitive: false, personalized: false,
    ...rest,
    purpose: CATEGORY_META[rest.category].purpose,
    topic: topicSignature(topicText, rest.artistKeys, topicKey),
  };
};

/* ------------------------------------------------------------------ concerts */

const affinityOf = (ctx: CandidateContext, keys: string[]) => Math.max(0, ...keys.map((key) => ctx.profile.affinityByKey.get(key)?.score ?? 0));

const eventGenres = (ctx: CandidateContext, event: EditionEvent, keys: string[]) => {
  const direct = genresOf(event.genres);
  if (direct.length) return direct;
  return genresOf(keys.flatMap((key) => ctx.artistGenres.get(key) ?? []));
};

const concertCandidates = (ctx: CandidateContext): Candidate[] => {
  const { input, profile, registry } = ctx;
  const { reader, sendAt } = input;
  const out: Candidate[] = [];
  const bannedUrls = new Set((input.excludedUrls ?? []).map((url) => url.trim()));
  const interested = new Set(reader.interestedEventIds ?? []);
  const going = new Set(reader.goingEventIds ?? []);
  const reviewedEventIds = new Set(reader.reviews.map((review) => String(review.eventId ?? "")).filter(Boolean));

  for (const event of input.events) {
    if (!event.id || !event.artistName || !event.venueName || !event.city || !event.eventDate) continue;
    const refs = registry.refs(event.artistName, event.artistId);
    if (!refs.length) continue;
    const keys = refs.map((ref) => ref.key);
    const saved = interested.has(event.id) || going.has(event.id);
    const upcoming = isUpcoming(event.eventDate, sendAt, event.state);
    const out14 = -daysUntil(event, sendAt);
    const eventUrl = eventLink(event, reader.userId);
    const ticket = validUrl(event.ticketUrl);
    const ticketOk = Boolean(ticket && event.ticketAvailable !== false);
    const genres = eventGenres(ctx, event, keys);
    const affinity = affinityOf(ctx, keys);
    const genreFit = clamp(overlap(genres, profile.tasteGenres.slice(0, 6)) * 0.35 + overlap(genres, profile.adjacentGenres) * 0.15);
    const venueSeen = profile.venues.find((venue) => venue.key === venueKey(event.venueName));
    const venueFollowed = (reader.followedVenues ?? []).some((name) => venueKey(name) === venueKey(event.venueName));
    const friends = reader.friendsInterestedByEvent?.[event.id] ?? 0;
    const miles = distanceMiles(reader, event);
    const near = (reader.city || reader.latitude != null) ? eventWithinSavedLocation(reader, event) : false;
    const regional = !near && miles != null && miles <= REGIONAL_MILES;
    const days = daysUntil(event, sendAt);

    // Recently passed saved shows without a review become a review reminder.
    if (saved && !upcoming && out14 >= 0 && out14 <= 14 && !reviewedEventIds.has(event.id)) {
      out.push(make(ctx, {
        id: `review_reminder:${event.id}`, category: "review_reminder", familiarity: "personal", subjectKey: `artist:${keys[0]}`,
        artistKeys: keys, relevance: clamp(0.6 + affinity * 0.3), timeliness: clamp(1 - out14 / 16), quality: 0.8,
        topicText: `review reminder ${event.venueName} ${event.eventDate.slice(0, 10)}`, topicKey: `review:${event.id}`,
        eventIds: [event.id], timeSensitive: true, personalized: true,
        evidence: [`Marked ${going.has(event.id) ? "going" : "interested"} in the ${event.venueName} show on ${event.eventDate.slice(0, 10)} with no review logged`],
        rationale: "A saved show just passed and has no review yet; a prompt to log it while it is fresh.",
        genres, facts: { event, daysAgo: Math.round(out14), going: going.has(event.id) },
        links: [{ label: "Open the event on Synth", url: eventUrl }],
      }));
      continue;
    }
    if (!upcoming || days > 150) continue;

    if (saved) {
      const timeSensitive = days <= 21;
      out.push(make(ctx, {
        id: `interested_reminder:${event.id}`, category: "interested_reminder", familiarity: "personal", subjectKey: `artist:${keys[0]}`,
        artistKeys: keys, relevance: clamp(0.8 + affinity * 0.2), timeliness: days <= 7 ? 1 : days <= 21 ? 0.9 : days <= 45 ? 0.7 : 0.4,
        quality: clamp(0.5 + (ticketOk ? 0.3 : 0) + (friends ? 0.1 : 0) + 0.1),
        topicText: `${event.artistName} ${event.venueName} ${event.eventDate.slice(0, 10)}`, topicKey: `event:${event.id}`,
        eventIds: [event.id], timeSensitive, personalized: true,
        evidence: [`Marked ${going.has(event.id) ? "going" : "interested"} on Synth`, ...(ticketOk ? ["Official ticket link on file"] : []), ...(friends ? [`${friends} of your friends are going or interested`] : [])],
        rationale: `${going.has(event.id) ? "Going" : "Interested"} show ${Math.round(days)} days out; the reader already signalled intent.`,
        genres, facts: { event, days: Math.round(days), going: going.has(event.id), friends, ticket: ticketOk ? ticket : null },
        links: [{ label: "Find people to go with", url: eventUrl }, ...(ticketOk && ticket ? [{ label: "Official tickets", url: ticket }] : [])],
      }));
      continue;
    }
    if (bannedUrls.has(eventUrl) || (ticket && bannedUrls.has(ticket))) continue;
    if (!near && !regional) continue;

    const familiarity: Familiarity = affinity >= 0.3 ? "familiar" : genreFit >= 0.3 ? "adjacent" : "unexpected";
    const relevance = clamp(affinity * 0.5 + genreFit * 0.35 + (venueSeen ? 0.1 : 0) + (venueFollowed ? 0.12 : 0) + (friends ? 0.1 : 0) + (near ? 0.12 : 0));
    const evidence: string[] = [];
    if (affinity >= 0.3) evidence.push(`Artist affinity: ${profile.affinityByKey.get(keys.find((key) => profile.affinityByKey.has(key)) ?? "")?.sources.join(", ")}`);
    if (genreFit) evidence.push(`Genre overlap: ${genres.filter((genre) => profile.tasteGenres.includes(genre) || profile.adjacentGenres.includes(genre)).join(", ")}`);
    if (venueSeen) evidence.push(`Has seen ${venueSeen.visits} show${venueSeen.visits === 1 ? "" : "s"} at ${event.venueName}`);
    if (venueFollowed) evidence.push(`Follows ${event.venueName}`);
    if (friends) evidence.push(`${friends} friend${friends === 1 ? "" : "s"} interested`);
    evidence.push(near ? `Within the local radius${miles != null ? ` (${Math.round(miles)} mi)` : ""}` : `Regional, ${Math.round(miles ?? 0)} mi away`);
    const timeSensitive = days <= 14;
    out.push(make(ctx, {
      id: `upcoming_concert:${event.id}`, category: "upcoming_concert", familiarity, subjectKey: `artist:${keys[0]}`,
      artistKeys: keys, relevance: regional ? relevance * 0.8 : relevance,
      timeliness: days <= 7 ? 1 : days <= 21 ? 0.85 : days <= 45 ? 0.6 : 0.4,
      quality: clamp(0.4 + (ticketOk ? 0.3 : 0) + 0.15 + (event.doorsTime ? 0.05 : 0) + 0.1),
      topicText: `${event.artistName} ${event.venueName} ${event.eventDate.slice(0, 10)}`, topicKey: `event:${event.id}`,
      eventIds: [event.id], timeSensitive, personalized: evidence.length > 1,
      evidence, rationale: `${near ? "Local" : "Regional"} show with ${affinity >= 0.3 ? "an artist the reader already follows closely" : genreFit ? "a genre match" : "no strong taste match, but a verified date nearby"}.`,
      genres, facts: { event, days: Math.round(days), scope: near ? "local" : "regional", miles: miles != null ? Math.round(miles) : null, friends, ticket: ticketOk ? ticket : null, venueVisits: venueSeen?.visits ?? 0, venueFollowed },
      links: [{ label: "See the event on Synth", url: eventUrl }, ...(ticketOk && ticket ? [{ label: "Official tickets", url: ticket }] : [])],
    }));
  }
  return out;
};

/* ------------------------------------------------------------------ listening */

const recordingCandidates = (ctx: CandidateContext): Candidate[] => {
  const { input, profile, registry } = ctx;
  const out: Candidate[] = [];
  const bannedUrls = new Set((input.excludedUrls ?? []).map((url) => url.trim()));
  const bannedListens = new Set((input.excludedListenKeys ?? []).map((value) => value.trim().toLowerCase()));
  const known = new Set(profile.affinity.map((entry) => entry.key));
  const seenInReviews = new Set(input.reader.reviews.flatMap((review) => registry.refs(review.artistName, review.artistId).map((ref) => ref.key)));
  const taste = profile.tasteGenres.slice(0, 6);
  const comfortable = new Set([...taste, ...profile.adjacentGenres]);

  type Rec = { artist: string; track: string; album: string; year: number; genres: string[]; kind: "deep_cut" | "discovery"; note: string; url: string; sourceUrl: string };
  const pool: Rec[] = LIBRARY_RECORDINGS.map((rec) => ({ ...rec, url: spotifySearch(rec.artist, rec.track), sourceUrl: wikipedia(`${rec.album || rec.track} ${rec.artist}`) }));
  // Hand-edited picks that already ship in the Edge Function stay available.
  for (const pick of EDITORIAL_LISTENS) {
    if (pool.some((rec) => rec.artist.toLowerCase() === pick.artistName.toLowerCase() && rec.track.toLowerCase() === pick.trackName.toLowerCase())) continue;
    pool.push({ artist: pick.artistName, track: pick.trackName, album: pick.albumName, year: 0, genres: pick.genres, kind: "discovery", note: pick.reason, url: pick.url, sourceUrl: pick.sourceUrl });
  }

  for (const rec of pool) {
    const refs = registry.refs(rec.artist);
    const key = refs[0]?.key;
    if (!key) continue;
    const label = `${rec.artist}, ${rec.track}`.toLowerCase();
    if (bannedListens.has(label) || bannedUrls.has(rec.url)) continue;
    const genres = genresOf(rec.genres);
    const inTaste = overlap(genres, taste);
    const inAdjacent = overlap(genres, profile.adjacentGenres);
    const outside = genres.length > 0 && overlap(genres, [...comfortable]) === 0;
    const familiar = known.has(key);
    const affinity = profile.affinityByKey.get(key)?.score ?? 0;
    const sk = songKey(key, rec.track);
    const unknownTaste = taste.length === 0;

    // Deep cut: a recognised-quality album track by an artist near the reader's world.
    if (rec.kind === "deep_cut" && (inTaste || inAdjacent || familiar || unknownTaste)) {
      out.push(make(ctx, {
        id: `deep_cut:${sk}`, category: "deep_cut", familiarity: familiar ? "familiar" : "adjacent", subjectKey: `artist:${key}`, artistKeys: [key],
        relevance: clamp(0.35 + affinity * 0.35 + Math.min(inTaste, 2) * 0.12 + inAdjacent * 0.05), timeliness: 0.3, quality: 0.85,
        topicText: `deep cut ${rec.artist} ${rec.track}`, topicKey: `song:${sk}`, songKeys: [sk], genres,
        personalized: familiar || inTaste > 0,
        evidence: [familiar ? `Artist already in the reader's affinities (${profile.affinityByKey.get(key)?.sources.join(", ")})` : "", inTaste ? `Genre match: ${genres.filter((genre) => taste.includes(genre)).join(", ")}` : "", inAdjacent ? `Adjacent genre: ${genres.filter((genre) => profile.adjacentGenres.includes(genre)).join(", ")}` : ""].filter(Boolean),
        rationale: "A well-regarded album track rather than the single, near genres the reader already follows.",
        facts: { rec, mode: "deep_cut" }, links: [{ label: "Listen", url: rec.url }, { label: "Read more", url: rec.sourceUrl }],
      }));
    }
    // New to you: an unfamiliar artist in an adjacent or matching genre.
    if (!familiar && !seenInReviews.has(key) && (inAdjacent || inTaste || unknownTaste)) {
      out.push(make(ctx, {
        id: `emerging_artist:${sk}`, category: "emerging_artist", familiarity: inTaste ? "adjacent" : "adjacent", subjectKey: `artist:${key}`, artistKeys: [key],
        relevance: clamp(0.3 + Math.min(inTaste, 2) * 0.15 + Math.min(inAdjacent, 2) * 0.12 + (unknownTaste ? 0.1 : 0)), timeliness: 0.3, quality: 0.85,
        topicText: `new artist ${rec.artist} ${rec.track}`, topicKey: `song:${sk}`, songKeys: [sk], genres,
        personalized: inTaste > 0 || inAdjacent > 0,
        evidence: [inTaste ? `Genre match: ${genres.filter((genre) => taste.includes(genre)).join(", ")}` : "", inAdjacent ? `Adjacent genre: ${genres.filter((genre) => profile.adjacentGenres.includes(genre)).join(", ")}` : "", "Artist not in the reader's concert history, follows or streaming"].filter(Boolean),
        rationale: "An artist outside the reader's current rotation that sits next to genres they already follow.",
        facts: { rec, mode: "new_to_you", localEvent: ctx.input.events.find((event) => registry.refs(event.artistName, event.artistId).some((ref) => ref.key === key) && isUpcoming(event.eventDate, ctx.input.sendAt, event.state) && (ctx.input.reader.city || ctx.input.reader.latitude != null) && eventWithinSavedLocation(ctx.input.reader, event)) ?? null },
        links: [{ label: "Listen", url: rec.url }],
      }));
    }
    // Outside the usual: a recording with no genre overlap but a defined bridge.
    if (!familiar && outside && taste.length >= 2) {
      const bridge = genres.find((genre) => (adjacentGenres([genre]).some((next) => taste.includes(next))));
      out.push(make(ctx, {
        id: `outside_comfort_zone:${sk}`, category: "outside_comfort_zone", familiarity: "unexpected", subjectKey: `artist:${key}`, artistKeys: [key],
        relevance: bridge ? 0.5 : 0.25, timeliness: 0.3, quality: bridge ? 0.8 : 0.6,
        topicText: `outside ${genres.join(" ")} ${rec.artist} ${rec.track}`, topicKey: `song:${sk}`, songKeys: [sk], genres,
        personalized: Boolean(bridge),
        evidence: bridge ? [`Reader's top genres: ${taste.slice(0, 3).join(", ")}`, `${bridge} sits next to ${adjacentGenres([bridge]).filter((next) => taste.includes(next)).join(", ")}`] : [],
        rationale: "Deliberately outside the reader's usual genres, with a defined bridge to one they do follow.",
        facts: { rec, mode: "outside", bridge, taste: taste.slice(0, 3) }, links: [{ label: "Listen", url: rec.url }],
      }));
    }
  }
  return out;
};

/* ------------------------------------------------------------------ history & stories */

const monthDay = (isoDate: string) => ({ month: Number(isoDate.slice(5, 7)), day: Number(isoDate.slice(8, 10)) });
/** Days from `sendAt` to the nearest occurrence of the month/day. Negative = already passed. */
const daysToNextOccurrence = (isoDate: string, sendAt: Date) => {
  const { month, day } = monthDay(isoDate);
  const year = sendAt.getUTCFullYear();
  const options = [year - 1, year, year + 1].map((y) => (Date.UTC(y, month - 1, day, 12) - sendAt.getTime()) / DAY_MS);
  return options.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
};

const libraryRelevance = (ctx: CandidateContext, artists: string[], genresList: string[]) => {
  const keys = artists.flatMap((name) => ctx.registry.refs(name).map((ref) => ref.key));
  const genres = genresOf(genresList);
  const affinity = affinityOf(ctx, keys);
  const taste = overlap(genres, ctx.profile.tasteGenres.slice(0, 6));
  const adjacent = overlap(genres, ctx.profile.adjacentGenres);
  const knownTaste = ctx.profile.tasteGenres.length > 0;
  return {
    keys, genres, affinity,
    relevance: clamp(affinity * 0.5 + Math.min(taste, 2) * 0.2 + Math.min(adjacent, 2) * 0.1 + (knownTaste ? 0 : 0.2)),
    familiarity: (affinity >= 0.3 ? "familiar" : taste ? "adjacent" : adjacent ? "adjacent" : "unexpected") as Familiarity,
    taste, adjacent,
  };
};

const libraryCandidates = (ctx: CandidateContext): Candidate[] => {
  const out: Candidate[] = [];
  const { sendAt } = ctx.input;
  const yearOf = (date: string) => Number(date.slice(0, 4));
  const age = (date: string) => sendAt.getUTCFullYear() - yearOf(date);

  for (const item of LIBRARY_PERFORMANCES) {
    const rel = libraryRelevance(ctx, item.artists, item.genres);
    if (!rel.keys.length) continue;
    const dto = item.precision === "day" ? daysToNextOccurrence(item.date, sendAt) : null;
    const window = dto != null && Math.abs(dto) <= 10;
    out.push(make(ctx, {
      id: `historic_performance:${item.id}`, category: "historic_performance", familiarity: rel.familiarity, subjectKey: `artist:${rel.keys[0]}`,
      artistKeys: rel.keys, relevance: rel.relevance, timeliness: window ? 0.9 : 0.25, quality: 0.85,
      topicText: `historic performance ${item.artists.join(" ")} ${item.place}`, topicKey: `historic:${item.id}`, anecdoteKey: `historic:${item.id}`,
      genres: rel.genres, personalized: rel.taste > 0 || rel.affinity > 0.3,
      evidence: [rel.taste ? `Genre match: ${rel.genres.filter((genre) => ctx.profile.tasteGenres.includes(genre)).join(", ")}` : "", rel.affinity > 0.3 ? "Artist is already in the reader's affinities" : "", window ? "Falls within a week of the anniversary" : ""].filter(Boolean),
      rationale: window ? "A landmark live recording whose anniversary falls this week." : "A landmark live recording in a genre the reader follows.",
      facts: { item, age: age(item.date), window },
      links: [{ label: "Read the background", url: wikipedia(item.search) }],
    }));
  }

  for (const item of LIBRARY_ANNIVERSARIES) {
    const rel = libraryRelevance(ctx, item.artists, item.genres);
    if (!rel.keys.length) continue;
    const years = age(item.date);
    if (years < 5) continue;
    const dto = item.precision === "day" ? daysToNextOccurrence(item.date, sendAt) : null;
    const monthMatch = item.precision === "month" && monthDay(item.date).month === sendAt.getUTCMonth() + 1;
    const round = years % 5 === 0;
    const inWindow = dto != null && dto >= -12 && dto <= 12;
    if (!inWindow && !monthMatch && !(round && dto != null && Math.abs(dto) <= 30)) continue;
    out.push(make(ctx, {
      id: `anniversary:${item.id}`, category: "anniversary", familiarity: rel.familiarity, subjectKey: `artist:${rel.keys[0]}`,
      artistKeys: rel.keys, relevance: rel.relevance, timeliness: inWindow ? 0.95 : monthMatch ? 0.75 : 0.5, quality: 0.85,
      topicText: `anniversary ${item.artists.join(" ")} ${item.work}`, topicKey: `anniversary:${item.id}`, anecdoteKey: `anniversary:${item.id}`,
      genres: rel.genres, personalized: rel.taste > 0 || rel.affinity > 0.3,
      evidence: [`Date match: ${item.date}${inWindow ? " is within 12 days of this issue" : ""}`, rel.taste ? `Genre match: ${rel.genres.filter((genre) => ctx.profile.tasteGenres.includes(genre)).join(", ")}` : "", rel.affinity > 0.3 ? "Artist is already in the reader's affinities" : ""].filter(Boolean),
      rationale: inWindow ? "A real anniversary landing inside this issue's week." : "A round-number anniversary this month.",
      facts: { item, years, daysAway: dto != null ? Math.round(dto) : null },
      links: [{ label: "Read the background", url: wikipedia(item.search) }],
    }));
  }

  for (const item of LIBRARY_STORIES) {
    const rel = libraryRelevance(ctx, item.artists, item.genres);
    if (!rel.keys.length) continue;
    out.push(make(ctx, {
      id: `behind_the_music:${item.id}`, category: "behind_the_music", familiarity: rel.familiarity, subjectKey: `artist:${rel.keys[0]}`,
      artistKeys: rel.keys, relevance: rel.relevance, timeliness: 0.25, quality: 0.8,
      topicText: `story ${item.artists.join(" ")} ${item.title}`, topicKey: `story:${item.id}`, anecdoteKey: `story:${item.id}`,
      genres: rel.genres, personalized: rel.taste > 0 || rel.affinity > 0.3,
      evidence: [rel.taste ? `Genre match: ${rel.genres.filter((genre) => ctx.profile.tasteGenres.includes(genre)).join(", ")}` : "", rel.affinity > 0.3 ? "Artist is already in the reader's affinities" : ""].filter(Boolean),
      rationale: "A documented studio or career story from an artist near the reader's genres.",
      facts: { item }, links: [{ label: "Read the background", url: wikipedia(item.search) }],
    }));
  }

  for (const item of LIBRARY_CONNECTIONS) {
    const rel = libraryRelevance(ctx, item.artists, item.genres);
    if (rel.keys.length < 2) continue;
    out.push(make(ctx, {
      id: `artist_connection:${item.id}`, category: "artist_connection", familiarity: rel.familiarity, subjectKey: `connection:${item.id}`,
      artistKeys: rel.keys, relevance: rel.relevance, timeliness: 0.25, quality: 0.85,
      topicText: `connection ${item.artists.join(" ")} ${item.title}`, topicKey: `connection:${item.id}`, anecdoteKey: `connection:${item.id}`,
      genres: rel.genres, personalized: rel.taste > 0 || rel.affinity > 0.3,
      evidence: [rel.taste ? `Genre match: ${rel.genres.filter((genre) => ctx.profile.tasteGenres.includes(genre)).join(", ")}` : "", rel.affinity > 0.3 ? "At least one artist is already in the reader's affinities" : ""].filter(Boolean),
      rationale: "A documented collaboration or lineage linking artists the reader may already know.",
      facts: { item }, links: [{ label: "Read the background", url: wikipedia(item.search) }],
    }));
  }
  return out;
};

/* ------------------------------------------------------------------ news */

const LOCAL_STORY = (city: string, title: string) => city.length >= 4 && new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(title);

const newsCandidates = (ctx: CandidateContext): Candidate[] => {
  const { input, profile, registry } = ctx;
  const { reader, sendAt } = input;
  const banned = new Set((input.excludedUrls ?? []).map((url) => url.trim()));
  const taste = profile.tasteGenres.slice(0, 6);
  const out: Candidate[] = [];
  for (const item of input.news as EditionNews[]) {
    const url = validUrl(item.url);
    if (!url || banned.has(url) || !isMusicRelatedStory(item)) continue;
    const published = Date.parse(item.publishedAt);
    if (!Number.isFinite(published) || published > sendAt.getTime() || sendAt.getTime() - published > NEWS_WINDOW_MS) continue;
    const summary = meaningfulSummary(item.summary);
    if (!summary) continue;
    const text = `${item.title} ${summary}`;
    const mentioned = findArtistMentions(text, registry);
    const familiarKeys = mentioned.filter((key) => profile.affinityByKey.has(key));
    const affinity = Math.max(0, ...familiarKeys.map((key) => profile.affinityByKey.get(key)!.score));
    const local = Boolean(reader.city && LOCAL_STORY(reader.city, item.title));
    const taste_score = storyTasteScore(item as any, taste);
    const genreStory = taste_score >= 6 && storyTasteScore({ title: item.title }, taste) >= 3;
    if (!familiarKeys.length && !local && !genreStory) continue;
    const ageDays = (sendAt.getTime() - published) / DAY_MS;
    out.push(make(ctx, {
      id: `music_news:${url}`, category: "music_news", familiarity: familiarKeys.length ? "familiar" : local ? "timely" : "adjacent",
      subjectKey: mentioned.length ? `artist:${mentioned[0]}` : `topic:${url}`, artistKeys: mentioned,
      relevance: clamp((familiarKeys.length ? 0.55 + affinity * 0.4 : 0) + (local ? 0.65 : 0) + (genreStory && !familiarKeys.length ? 0.45 : 0)),
      timeliness: clamp(1 - ageDays / 15), quality: clamp(0.55 + (summary.length > 80 ? 0.2 : 0) + (item.source ? 0.15 : 0)),
      topicText: text, newsIds: [item.id, url], newsUrls: [url], genres: [], personalized: true,
      evidence: [familiarKeys.length ? `Story names ${familiarKeys.map((key) => registry.labelOf(key)).join(", ")}, an artist in the reader's affinities` : "", local ? `Story is about the reader's city (${reader.city})` : "", genreStory ? `Matches reader genres: ${taste.slice(0, 3).join(", ")}` : ""].filter(Boolean),
      rationale: familiarKeys.length ? "A fresh sourced story about an artist the reader follows." : local ? "A fresh sourced story about the reader's local scene." : "A fresh sourced story in a genre the reader follows.",
      facts: { item: { ...item, summary }, local, familiar: familiarKeys.length > 0, daysOld: Math.round(ageDays) },
      links: [{ label: "Read the story", url }],
    }));
  }
  return out;
};

/* ------------------------------------------------------------------ personal */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const personalCandidates = (ctx: CandidateContext): Candidate[] => {
  const { input, profile, registry } = ctx;
  const { reader, sendAt } = input;
  const out: Candidate[] = [];
  const c = profile.concerts;

  /* Personal concert memory. Never the latest show. */
  for (const review of profile.memoryPool) {
    const refs = registry.refs(review.artistName, review.artistId);
    const keys = refs.map((ref) => ref.key);
    if (!keys.length || !review.eventDate) continue;
    const date = review.eventDate.slice(0, 10);
    const dto = daysToNextOccurrence(date, sendAt);
    const years = Math.max(0, Math.round((sendAt.getTime() - Date.parse(`${date}T12:00:00Z`)) / (365.25 * DAY_MS)));
    const onThisDay = Math.abs(dto) <= 10 && years >= 1;
    const memoryKey = `memory:${review.eventId ?? `${date}:${keys[0]}`}`;
    const songs = (review.setlistSongs ?? []).slice(0, 3);
    out.push(make(ctx, {
      id: `concert_memory:${memoryKey}`, category: "concert_memory", familiarity: "personal", subjectKey: `artist:${keys[0]}`,
      artistKeys: keys, relevance: clamp(0.35 + (review.rating ?? 0) / 5 * 0.35 + (songs.length ? 0.1 : 0) + (review.text ? 0.05 : 0)),
      timeliness: onThisDay ? 0.95 : 0.3, quality: clamp(0.5 + (songs.length ? 0.2 : 0) + (review.venueName ? 0.15 : 0) + 0.1),
      topicText: `memory ${review.artistName} ${review.venueName ?? ""} ${date}`, topicKey: memoryKey, anecdoteKey: memoryKey,
      personalized: true, genres: genresOf(review.genres),
      evidence: [`Logged ${review.artistName}${review.venueName ? ` at ${review.venueName}` : ""} on ${date}${review.rating ? ` with a ${review.rating}/5 rating` : ""}`, ...(songs.length ? ["Setlist logged"] : []), ...(onThisDay ? ["Anniversary of the show falls this week"] : [])],
      rationale: onThisDay ? "A rated show whose anniversary falls this week." : "A well-rated show from the past, not the most recent one.",
      facts: { review, date, years, onThisDay, songs },
      links: [],
      eventIds: review.eventId ? [review.eventId] : [],
    }));
  }

  /* Music personality insights, only when the data supports them. */
  if (profile.rewind) {
    const { name, why, year, shows } = profile.rewind;
    out.push(make(ctx, {
      id: `personality_insight:rewind:${name}:${year}`, category: "personality_insight", familiarity: "personal", subjectKey: `insight:rewind`,
      artistKeys: [], relevance: 0.7, timeliness: 0.3, quality: 0.8, topicText: `personality insight ${name}`, topicKey: `insight:rewind:${name}`,
      statKey: `insight:rewind:${name}:${year}`, personalized: true, genres: [],
      evidence: [`Synth Rewind archetype from ${shows} logged shows in ${year}`], rationale: "Reuses the Synth Rewind personality engine on the reader's logged shows.",
      facts: { kind: "rewind", name, why, year, shows }, links: [],
    }));
  }
  if (c.topWeekday) {
    out.push(make(ctx, {
      id: `personality_insight:weekday:${c.topWeekday.day}`, category: "personality_insight", familiarity: "personal", subjectKey: "insight:weekday",
      artistKeys: [], relevance: 0.55, timeliness: 0.2, quality: 0.7, topicText: `weekday pattern ${WEEKDAYS[c.topWeekday.day]}`, topicKey: `insight:weekday:${c.topWeekday.day}`,
      statKey: `insight:weekday:${c.topWeekday.day}`, personalized: true, genres: [],
      evidence: [`${Math.round(c.topWeekday.share * 100)}% of ${c.total} logged shows fell on a ${WEEKDAYS[c.topWeekday.day]}`], rationale: "A real weekday pattern in logged shows.",
      facts: { kind: "weekday", day: WEEKDAYS[c.topWeekday.day], share: c.topWeekday.share, total: c.total }, links: [],
    }));
  }
  if (c.total >= 6 && c.distinctVenues >= 4 && c.distinctArtists >= 4) {
    out.push(make(ctx, {
      id: "personality_insight:range", category: "personality_insight", familiarity: "personal", subjectKey: "insight:range",
      artistKeys: [], relevance: 0.5, timeliness: 0.2, quality: 0.7, topicText: "range pattern venues artists variety", topicKey: "insight:range",
      statKey: `insight:range:${c.distinctArtists}:${c.distinctVenues}`, personalized: true, genres: [],
      evidence: [`${c.distinctArtists} distinct artists across ${c.distinctVenues} venues in ${c.total} logged shows`], rationale: "Breadth of artists and rooms in the reader's log.",
      facts: { kind: "range", artists: c.distinctArtists, venues: c.distinctVenues, total: c.total, cities: c.distinctCities }, links: [],
    }));
  }
  if (profile.rising.genres.length && c.last12Months >= 3) {
    out.push(make(ctx, {
      id: `personality_insight:shift:${profile.rising.genres[0]}`, category: "personality_insight", familiarity: "personal", subjectKey: "insight:shift",
      artistKeys: [], relevance: 0.6, timeliness: 0.4, quality: 0.7, topicText: `recent shift toward ${profile.rising.genres[0]}`, topicKey: `insight:shift:${profile.rising.genres[0]}`,
      statKey: `insight:shift:${profile.rising.genres[0]}`, personalized: true, genres: [profile.rising.genres[0]],
      evidence: [`${profile.rising.genres[0]} appears in the last 12 months of logged shows but not before`], rationale: "A recent change in what the reader goes to see.",
      facts: { kind: "shift", genre: profile.rising.genres[0] }, links: [],
    }));
  }

  /* Milestones. Each stat can be sent once. */
  const milestoneTotals = [10, 25, 50, 75, 100, 150, 200, 300];
  const hit = milestoneTotals.filter((n) => c.total >= n).pop();
  if (hit && c.total - hit <= 3) {
    out.push(make(ctx, {
      id: `milestone:shows:${hit}`, category: "milestone", familiarity: "personal", subjectKey: "milestone:shows", artistKeys: [],
      relevance: 0.7, timeliness: 0.6, quality: 0.8, topicText: `milestone ${hit} shows logged`, topicKey: `milestone:shows:${hit}`, statKey: `milestone:shows:${hit}`,
      personalized: true, genres: [], evidence: [`${c.total} shows logged on Synth`], rationale: "The reader just crossed a round number of logged shows.",
      facts: { kind: "shows", count: hit, total: c.total, first: c.first }, links: [],
    }));
  }
  if (c.first && c.total >= 3) {
    const dto = daysToNextOccurrence(c.first, sendAt);
    const years = sendAt.getUTCFullYear() - Number(c.first.slice(0, 4));
    if (years >= 1 && Math.abs(dto) <= 10) {
      const firstReview = reader.reviews.find((review) => review.eventDate?.slice(0, 10) === c.first);
      out.push(make(ctx, {
        id: `milestone:first:${years}`, category: "milestone", familiarity: "personal", subjectKey: "milestone:first", artistKeys: [],
        relevance: 0.65, timeliness: 0.9, quality: 0.75, topicText: `milestone ${years} years since first show`, topicKey: `milestone:first:${years}`, statKey: `milestone:first:${years}`,
        personalized: true, genres: [], evidence: [`First logged show on ${c.first}`], rationale: "Anniversary of the reader's first logged show falls this week.",
        facts: { kind: "first", years, date: c.first, venue: firstReview?.venueName ?? null }, links: [],
      }));
    }
  }
  if (c.distinctVenues >= 10 && c.distinctVenues % 5 === 0) {
    out.push(make(ctx, {
      id: `milestone:venues:${c.distinctVenues}`, category: "milestone", familiarity: "personal", subjectKey: "milestone:venues", artistKeys: [],
      relevance: 0.5, timeliness: 0.4, quality: 0.7, topicText: `milestone ${c.distinctVenues} venues`, topicKey: `milestone:venues:${c.distinctVenues}`, statKey: `milestone:venues:${c.distinctVenues}`,
      personalized: true, genres: [], evidence: [`${c.distinctVenues} distinct venues logged`], rationale: "A round number of different rooms.",
      facts: { kind: "venues", count: c.distinctVenues }, links: [],
    }));
  }

  /* Venue spotlights. Venues only; never name an artist. */
  const upcomingByVenue = new Map<string, { name: string; city: string; events: EditionEvent[] }>();
  for (const event of input.events) {
    if (!event.venueName || !isUpcoming(event.eventDate, sendAt, event.state)) continue;
    const near = (reader.city || reader.latitude != null) ? eventWithinSavedLocation(reader, event) : false;
    if (!near) continue;
    const key = venueKey(event.venueName);
    const entry = upcomingByVenue.get(key) ?? { name: event.venueName, city: event.city, events: [] };
    entry.events.push(event);
    upcomingByVenue.set(key, entry);
  }
  for (const venue of profile.venues.filter((item) => item.visits >= 2).slice(0, 2)) {
    const upcoming = upcomingByVenue.get(venue.key);
    out.push(make(ctx, {
      id: `venue_spotlight:${venue.key}:home`, category: "venue_spotlight", familiarity: "personal", subjectKey: `venue:${venue.key}`, artistKeys: [],
      relevance: clamp(0.4 + Math.min(venue.visits, 6) * 0.07 + ((reader.followedVenues ?? []).some((name) => venueKey(name) === venue.key) ? 0.1 : 0)),
      timeliness: upcoming ? 0.5 : 0.2, quality: clamp(0.55 + (upcoming ? 0.2 : 0)), topicText: `venue spotlight ${venue.name}`, topicKey: `venue:${venue.key}`, anecdoteKey: `venue:${venue.key}`,
      personalized: true, genres: [], evidence: [`${venue.visits} logged shows at ${venue.name}`, ...(upcoming ? [`${upcoming.events.length} upcoming dates at the venue`] : [])],
      rationale: "A room the reader keeps returning to.",
      facts: { mode: "home", venue, upcomingCount: upcoming?.events.length ?? 0, genreMix: genresOf(upcoming?.events.flatMap((event) => event.genres ?? [])).slice(0, 3), nextDate: upcoming ? [...upcoming.events].sort((a, b) => a.eventDate.localeCompare(b.eventDate))[0].eventDate : null },
      links: upcoming ? [{ label: "Browse shows at this venue on Synth", url: APP_URL }] : [],
    }));
  }
  for (const [key, venue] of [...upcomingByVenue.entries()].sort((a, b) => b[1].events.length - a[1].events.length).slice(0, 4)) {
    if (profile.venues.some((item) => item.key === key) || venue.events.length < 3) continue;
    const genres = genresOf(venue.events.flatMap((event) => event.genres ?? []));
    out.push(make(ctx, {
      id: `venue_spotlight:${key}:new`, category: "venue_spotlight", familiarity: "adjacent", subjectKey: `venue:${key}`, artistKeys: [],
      relevance: clamp(0.25 + Math.min(overlap(genres, profile.tasteGenres.slice(0, 6)), 2) * 0.15 + (reader.followedVenues ?? []).filter((name) => venueKey(name) === key).length * 0.2),
      timeliness: 0.45, quality: 0.7, topicText: `venue spotlight ${venue.name}`, topicKey: `venue:${key}`, anecdoteKey: `venue:${key}`,
      personalized: overlap(genres, profile.tasteGenres.slice(0, 6)) > 0, genres,
      evidence: [`${venue.events.length} upcoming dates near the reader`, ...(overlap(genres, profile.tasteGenres) ? [`Genre mix overlaps: ${genres.filter((genre) => profile.tasteGenres.includes(genre)).join(", ")}`] : [])],
      rationale: "A nearby room with a busy calendar the reader has not logged a show at.",
      facts: { mode: "new", venue: { key, name: venue.name, city: venue.city }, upcomingCount: venue.events.length, genreMix: genres.slice(0, 3), nextDate: [...venue.events].sort((a, b) => a.eventDate.localeCompare(b.eventDate))[0].eventDate },
      links: [{ label: "Browse shows at this venue on Synth", url: APP_URL }],
    }));
  }

  /* Local scene. Genres and rooms, never artists. */
  const localEvents = [...upcomingByVenue.values()].flatMap((venue) => venue.events);
  const within30 = localEvents.filter((event) => daysUntil(event, sendAt) <= 30);
  if (reader.city && within30.length >= 5 && upcomingByVenue.size >= 2) {
    const genreCounts = new Map<string, number>();
    within30.forEach((event) => genresOf(event.genres).forEach((genre) => genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1)));
    const topGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const topVenues = [...upcomingByVenue.values()].sort((a, b) => b.events.length - a.events.length).slice(0, 3);
    const month = sendAt.toISOString().slice(0, 7);
    out.push(make(ctx, {
      id: `local_scene:${reader.city.toLowerCase()}:${month}`, category: "local_scene", familiarity: "timely", subjectKey: `scene:${reader.city.toLowerCase()}`, artistKeys: [],
      relevance: clamp(0.35 + Math.min(overlap(topGenres.map(([genre]) => genre), profile.tasteGenres), 2) * 0.15), timeliness: 0.6, quality: 0.7,
      topicText: `local scene ${reader.city} ${topVenues.map((venue) => venue.name).join(" ")}`, topicKey: `scene:${reader.city.toLowerCase()}:${month}`, anecdoteKey: `scene:${reader.city.toLowerCase()}:${month}`,
      personalized: true, genres: topGenres.map(([genre]) => genre),
      evidence: [`${within30.length} upcoming shows within 30 days across ${upcomingByVenue.size} rooms near ${reader.city}`],
      rationale: "A read on what is actually on the calendar where the reader lives.",
      facts: { city: reader.city, total: within30.length, genres: topGenres, venues: topVenues.map((venue) => ({ name: venue.name, count: venue.events.filter((event) => daysUntil(event, sendAt) <= 30).length })) },
      links: [{ label: "Browse upcoming shows on Synth", url: APP_URL }],
    }));
  }

  /* Social: other fans of a rated-highly artist, or friends headed to a saved show. */
  for (const artist of reader.otherFiveStarArtists) {
    const refs = registry.refs(artist);
    const keys = refs.map((ref) => ref.key);
    if (!keys.length || (input.excludedConnectArtists ?? []).some((name) => registry.keyOf(name) === keys[0])) continue;
    out.push(make(ctx, {
      id: `social_connection:fans:${keys[0]}`, category: "social_connection", familiarity: "familiar", subjectKey: `artist:${keys[0]}`, artistKeys: keys,
      relevance: clamp(0.4 + (profile.affinityByKey.get(keys[0])?.score ?? 0) * 0.3), timeliness: 0.25, quality: 0.65,
      topicText: `fans of ${artist} on Synth`, topicKey: `social:fans:${keys[0]}`, personalized: true, genres: [],
      evidence: [`Reader gave ${artist} five stars`, "Other Synth reviewers also gave them five stars"], rationale: "Other reviewers share the reader's top rating for this artist.",
      facts: { mode: "fans", artist: refs[0].label }, links: [{ label: "Read fan reviews", url: APP_URL }],
    }));
  }
  for (const event of input.events) {
    const friends = reader.friendsInterestedByEvent?.[event.id] ?? 0;
    if (!friends || !isUpcoming(event.eventDate, sendAt, event.state)) continue;
    if (reader.interestedEventIds?.includes(event.id) || reader.goingEventIds?.includes(event.id)) continue;
    const keys = registry.refs(event.artistName, event.artistId).map((ref) => ref.key);
    if (!keys.length) continue;
    out.push(make(ctx, {
      id: `social_connection:friends:${event.id}`, category: "social_connection", familiarity: "personal", subjectKey: `artist:${keys[0]}`, artistKeys: keys,
      relevance: clamp(0.55 + Math.min(friends, 3) * 0.1), timeliness: clamp(1 - daysUntil(event, sendAt) / 60), quality: 0.7,
      topicText: `friends interested ${event.artistName} ${event.venueName}`, topicKey: `social:friends:${event.id}`, eventIds: [event.id],
      timeSensitive: daysUntil(event, sendAt) <= 21, personalized: true, genres: genresOf(event.genres),
      evidence: [`${friends} friend${friends === 1 ? "" : "s"} marked this show interested or going`], rationale: "Friends are already planning to be at this show.",
      facts: { mode: "friends", event, friends, days: Math.round(daysUntil(event, sendAt)) },
      links: [{ label: "See who's going", url: eventLink(event, reader.userId) }],
    }));
  }
  return out;
};

/* ------------------------------------------------------------------ screening */

const concertOnly = (category: SectionCategory) => category === "upcoming_concert" || category === "interested_reminder" || category === "review_reminder";

/**
 * Apply the hard history rules. Returns the candidates that pass and a rejection
 * record for each one that does not. This is code, not prompt guidance.
 */
export const screenCandidates = (ctx: CandidateContext, candidates: Candidate[]) => {
  const { view } = ctx;
  const kept: Candidate[] = [];
  const rejected: RejectedCandidate[] = [];
  const recentSections = sectionsOf(view.recent);
  const reminderCounts = new Map<string, number>();
  for (const { section } of sectionsOf(view.editions)) {
    if (section.category === "interested_reminder" || section.category === "upcoming_concert") {
      for (const id of section.eventIds) reminderCounts.set(id, (reminderCounts.get(id) ?? 0) + 1);
    }
  }

  for (const candidate of candidates) {
    const reasons: string[] = [];
    if (candidate.ineligible) reasons.push(candidate.ineligible);
    const reminder = concertOnly(candidate.category) && candidate.timeSensitive;

    for (const key of candidate.artistKeys) {
      if (reminder) {
        if (reminderSuppressed(view, key, candidate.facts.days)) reasons.push(`Reminder for ${ctx.registry.labelOf(key)} held back: the artist was in the previous edition and the date is more than a week away`);
        continue;
      }
      const sightings = artistSightings(view, key);
      if (sightings.length) reasons.push(`Artist ${ctx.registry.labelOf(key)} appeared ${sightings[0].editionsAgo} edition${sightings[0].editionsAgo === 1 ? "" : "s"} ago (${sightings[0].category}); four-edition rule`);
    }
    for (const key of candidate.songKeys) {
      if (songSeenRecently(view, key)) reasons.push(`Recording ${key} was sent within 90 days`);
    }
    if ((candidate.newsIds.length || candidate.newsUrls.length) && newsSeen(view, candidate.newsIds, candidate.newsUrls)) reasons.push("News story was already delivered");
    if (candidate.anecdoteKey && anecdoteSeen(view, candidate.anecdoteKey)) reasons.push(`Anecdote ${candidate.anecdoteKey} already delivered`);
    if (candidate.statKey && statSeen(view, candidate.statKey)) reasons.push(`Statistic ${candidate.statKey} already delivered`);
    if (candidate.category === "review_reminder" && candidate.eventIds.some((id) => sectionsOf(view.editions).some(({ section }) => section.category === "review_reminder" && section.eventIds.includes(id)))) {
      reasons.push("Review reminder for this event was already sent");
    }
    if (reminder) {
      const prior = Math.max(0, ...candidate.eventIds.map((id) => reminderCounts.get(id) ?? 0));
      if (prior >= 3) reasons.push("Event reminder already sent three times");
    } else if (candidate.eventIds.length) {
      if (recentSections.some(({ section }) => section.eventIds.some((id) => candidate.eventIds.includes(id)))) reasons.push("Event was featured in the last four editions");
    }
    if (!reminder || !candidate.eventIds.length) {
      for (const { section } of recentSections) {
        if (section.category === candidate.category && topicsSimilar(candidate.topic, toTopicSig(section))) {
          reasons.push("Topic is too similar to a section in the last four editions");
          break;
        }
      }
    }
    if (reasons.length) rejected.push({ id: candidate.id, category: candidate.category, subject: candidate.subjectKey, reasons });
    else kept.push(candidate);
  }
  return { kept, rejected };
};

export const collectCandidates = (ctx: CandidateContext): Candidate[] => [
  ...concertCandidates(ctx),
  ...recordingCandidates(ctx),
  ...libraryCandidates(ctx),
  ...newsCandidates(ctx),
  ...personalCandidates(ctx),
];

export { RECENT_EDITIONS, normalizeTrack, formatEventWhen };
