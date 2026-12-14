/**
 * Step 1 of the pipeline: one comprehensive taste and activity profile.
 *
 * Reuses, rather than re-implements:
 *  - `rankArtists` (review ranking: repeats, ratings, substantive text)
 *  - `inferTasteGenres` (artist -> genre inference used by the old composer)
 *  - `buildRewind` (Synth Rewind's concert-personality engine)
 *  - the home feed's affinity idea: reviews > streaming > follows > saves
 */
import { buildRewind, type Show } from "../../../../../../src/features/synth-rewind/engine/rewind";
import { inferTasteGenres } from "../../../../../../supabase/functions/newsletter-send/editorial";
import { rankArtists } from "../../../../../../supabase/functions/newsletter-send/taste";
import type { EditionEvent, EditionReader, EditionReview } from "../types";
import { ArtistRegistry } from "./artists";
import { adjacentGenres, canonicalGenre } from "./library";

export interface AffinityEntry {
  key: string;
  label: string;
  /** 0..1 relative to the strongest artist. */
  score: number;
  sources: string[];
}

export interface VenueStat {
  key: string;
  name: string;
  city?: string | null;
  visits: number;
  lastDate: string | null;
}

export type DataStrength = "rich" | "moderate" | "limited" | "minimal";

export interface TasteProfile {
  strength: DataStrength;
  has: {
    reviews: boolean;
    streaming: boolean;
    follows: boolean;
    saved: boolean;
    onboarding: boolean;
    location: boolean;
    friends: boolean;
    setlists: boolean;
  };
  affinity: AffinityEntry[];
  affinityByKey: Map<string, AffinityEntry>;
  /** Share of total affinity held by the single strongest artist. */
  dominantShare: number;
  dominantKey: string | null;
  tasteGenres: string[];
  genreWeights: Map<string, number>;
  adjacentGenres: string[];
  /** Genres the reader sees live now, vs. genres they only used to see. */
  recentGenres: string[];
  rising: { artistKeys: string[]; genres: string[] };
  venues: VenueStat[];
  cities: Array<{ name: string; visits: number }>;
  concerts: {
    total: number;
    last12Months: number;
    first: string | null;
    last: string | null;
    daysSinceLast: number | null;
    weekdayCounts: number[];
    topWeekday: { day: number; share: number } | null;
    averageGapDays: number | null;
    distinctVenues: number;
    distinctArtists: number;
    distinctCities: number;
    ratedCount: number;
  };
  rewind: { name: string; why: string; year: number; shows: number } | null;
  /** The latest reviewed concert. Never recycled when the reader has gone quiet. */
  latestReview: EditionReview | null;
  /** Reviews that are old enough, and rated well enough, to be worth revisiting. */
  memoryPool: EditionReview[];
  friendCount: number;
}

const DAY_MS = 86400000;
const ymd = (value?: string | null) => String(value ?? "").slice(0, 10);
const timeOf = (value?: string | null) => Date.parse(`${ymd(value)}T12:00:00Z`);
export const venueKey = (name?: string | null) =>
  String(name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const buildRewindSignal = (reader: EditionReader, registry: ArtistRegistry, sendAt: Date) => {
  const cutoff = sendAt.toISOString().slice(0, 10);
  const shows: Show[] = reader.reviews
    .filter((review) => review.wasThere !== false && ymd(review.eventDate))
    .map((review, index): Show => {
      const ref = registry.ref(review.artistName, review.artistId);
      const venue = review.venueName ? { id: venueKey(review.venueName), name: review.venueName } : undefined;
      return {
        id: review.eventId ?? `${ymd(review.eventDate)}:${ref.key}:${index}`,
        date: ymd(review.eventDate),
        artists: [{ id: ref.key, name: ref.label }],
        venue,
        city: review.venueCity ?? undefined,
        region: review.venueState ?? undefined,
        genres: review.genres ?? [],
        rating: review.rating ?? undefined,
        review: review.text ?? undefined,
        tagged: review.attendeeCount ?? 0,
        hasSetlist: Boolean(review.setlistSongs?.length),
        mediaCount: review.mediaCount ?? 0,
        festival: (review.genres ?? []).some((genre) => /festival/i.test(genre)),
      };
    });
  const year = sendAt.getUTCFullYear();
  for (const candidate of [year, year - 1]) {
    const slides = buildRewind({
      userId: reader.userId,
      year: candidate,
      cutoff: candidate === year ? cutoff : `${candidate}-12-31`,
      shows,
      followedArtists: (reader.followedArtists ?? []).map((name) => ({ id: registry.keyOf(name), name })),
    });
    const personality = slides?.find((slide) => slide.id === "personality");
    const summary = slides?.find((slide) => slide.id === "summary");
    const count = Number(summary?.stats?.find((stat) => stat.label === "Logged shows")?.value ?? 0);
    // "The Live Music Lover" is Rewind's default when data is thin. It is not an insight.
    if (personality && personality.headline !== "The Live Music Lover" && count >= 3) {
      return { name: personality.headline, why: personality.body, year: candidate, shows: count };
    }
  }
  return null;
};

export const buildTasteProfile = (
  reader: EditionReader,
  registry: ArtistRegistry,
  context: { sendAt: Date; events: EditionEvent[]; artistGenres: Map<string, string[]> },
): TasteProfile => {
  const { sendAt } = context;
  const reviews = reader.reviews.filter((review) => review.wasThere !== false);
  const pastReviews = reviews.filter((review) => {
    const t = timeOf(review.eventDate);
    return Number.isFinite(t) && t <= sendAt.getTime();
  });

  /* ---------- artist affinity (reviews > streaming > follows > saves > onboarding) ---------- */
  const raw = new Map<string, { label: string; score: number; sources: Set<string> }>();
  const bump = (name: string, amount: number, source: string, id?: string | null) => {
    for (const ref of registry.refs(name, id)) {
      const entry = raw.get(ref.key) ?? { label: ref.label, score: 0, sources: new Set<string>() };
      entry.score += amount;
      entry.sources.add(source);
      raw.set(ref.key, entry);
    }
  };
  for (const ranked of rankArtists(pastReviews)) bump(ranked.name, ranked.score + ranked.mentions * 2, "concert history");
  (reader.topArtists ?? []).forEach((name, index) => bump(name, index < 3 ? 4 : 2.5, "streaming"));
  (reader.listenedArtists ?? []).forEach((name) => bump(name, 1, "streaming"));
  (reader.shortTermArtists ?? []).forEach((name) => bump(name, 1.5, "recent streaming"));
  (reader.followedArtists ?? []).forEach((name) => bump(name, 3, "follows"));
  (reader.bucketListArtists ?? []).forEach((name) => bump(name, 2, "bucket list"));
  (reader.onboardingArtists ?? []).forEach((name) => bump(name, 2.5, "onboarding"));
  const savedEventArtists = new Set<string>();
  for (const event of context.events) {
    if (reader.interestedEventIds?.includes(event.id) || reader.goingEventIds?.includes(event.id)) {
      savedEventArtists.add(event.artistName);
      bump(event.artistName, 2, "saved events", event.artistId);
    }
  }
  const top = Math.max(1, ...[...raw.values()].map((entry) => entry.score));
  const affinity: AffinityEntry[] = [...raw.entries()]
    .map(([key, entry]) => ({ key, label: entry.label, score: entry.score / top, sources: [...entry.sources] }))
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  const affinityByKey = new Map(affinity.map((entry) => [entry.key, entry]));
  const totalScore = [...raw.values()].reduce((sum, entry) => sum + entry.score, 0) || 1;
  const dominantKey = affinity[0]?.key ?? null;
  const dominantShare = dominantKey ? (raw.get(dominantKey)!.score / totalScore) : 0;

  /* ---------- genres ---------- */
  const genreWeights = new Map<string, number>();
  const addGenre = (genre: string, weight: number) => {
    const key = canonicalGenre(genre);
    if (key) genreWeights.set(key, (genreWeights.get(key) ?? 0) + weight);
  };
  (reader.genres ?? []).forEach((genre, index) => addGenre(genre, 3 - Math.min(index, 2) * 0.5));
  (reader.onboardingGenres ?? []).forEach((genre) => addGenre(genre, 2));
  for (const genre of inferTasteGenres({ genres: [], topArtists: reader.topArtists, reviews: pastReviews })) addGenre(genre, 1.5);
  for (const entry of affinity.slice(0, 12)) {
    for (const genre of context.artistGenres.get(entry.key) ?? []) addGenre(genre, 1 + entry.score);
  }
  for (const review of pastReviews) for (const genre of review.genres ?? []) addGenre(genre, 0.75);
  const tasteGenres = [...genreWeights.entries()].sort((a, b) => b[1] - a[1]).map(([genre]) => genre);

  const yearAgo = sendAt.getTime() - 365 * DAY_MS;
  const recentCounts = new Map<string, number>();
  const olderCounts = new Map<string, number>();
  for (const review of pastReviews) {
    const bucket = timeOf(review.eventDate) >= yearAgo ? recentCounts : olderCounts;
    for (const genre of review.genres ?? []) bucket.set(canonicalGenre(genre), (bucket.get(canonicalGenre(genre)) ?? 0) + 1);
  }
  const recentGenres = [...recentCounts.entries()].sort((a, b) => b[1] - a[1]).map(([genre]) => genre);
  const longTermKeys = new Set((reader.longTermArtists ?? []).flatMap((name) => registry.refs(name).map((ref) => ref.key)));
  const risingArtistKeys = (reader.shortTermArtists ?? [])
    .flatMap((name) => registry.refs(name).map((ref) => ref.key))
    .filter((key) => !longTermKeys.has(key));
  const risingGenres = recentGenres.filter((genre) => !olderCounts.has(genre));

  /* ---------- concert-going patterns ---------- */
  const dates = pastReviews.map((review) => ymd(review.eventDate)).filter(Boolean).sort();
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const date of dates) weekdayCounts[new Date(`${date}T12:00:00Z`).getUTCDay()] += 1;
  const peak = Math.max(...weekdayCounts);
  const topDay = dates.length >= 5 && peak / dates.length >= 0.45 ? weekdayCounts.indexOf(peak) : -1;
  const gaps: number[] = [];
  for (let index = 1; index < dates.length; index += 1) gaps.push((timeOf(dates[index]) - timeOf(dates[index - 1])) / DAY_MS);
  const venueMap = new Map<string, VenueStat>();
  for (const review of pastReviews) {
    if (!review.venueName) continue;
    const key = venueKey(review.venueName);
    const prior = venueMap.get(key) ?? { key, name: review.venueName, city: review.venueCity, visits: 0, lastDate: null };
    prior.visits += 1;
    if (!prior.lastDate || ymd(review.eventDate) > prior.lastDate) prior.lastDate = ymd(review.eventDate);
    venueMap.set(key, prior);
  }
  const venues = [...venueMap.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
  const cityMap = new Map<string, number>();
  for (const review of pastReviews) if (review.venueCity) cityMap.set(review.venueCity, (cityMap.get(review.venueCity) ?? 0) + 1);
  const cities = [...cityMap.entries()].map(([name, visits]) => ({ name, visits })).sort((a, b) => b.visits - a.visits);
  const last = dates[dates.length - 1] ?? null;
  const distinctArtists = new Set(pastReviews.flatMap((review) => registry.refs(review.artistName, review.artistId).map((ref) => ref.key))).size;

  const sortedByDate = [...pastReviews].sort((a, b) => ymd(b.eventDate).localeCompare(ymd(a.eventDate)));
  const latestReview = sortedByDate[0] ?? null;
  const memoryPool = sortedByDate.filter((review) =>
    review !== latestReview &&
    (review.rating ?? 0) >= 4 &&
    sendAt.getTime() - timeOf(review.eventDate) >= 60 * DAY_MS);

  const has = {
    reviews: pastReviews.length > 0,
    streaming: (reader.topArtists ?? []).length > 0 || (reader.listenedArtists ?? []).length > 0,
    follows: (reader.followedArtists ?? []).length > 0,
    saved: (reader.interestedEventIds?.length ?? 0) + (reader.goingEventIds?.length ?? 0) > 0,
    onboarding: (reader.onboardingArtists?.length ?? 0) + (reader.onboardingGenres?.length ?? 0) + (reader.genres?.length ?? 0) > 0,
    location: Boolean(reader.city?.trim() || (reader.latitude != null && reader.longitude != null)),
    friends: (reader.friendCount ?? 0) > 0,
    setlists: pastReviews.some((review) => (review.setlistSongs?.length ?? 0) > 0),
  };
  const signalCount = [has.reviews, has.streaming, has.follows, has.saved, has.onboarding].filter(Boolean).length;
  const strength: DataStrength =
    pastReviews.length >= 5 && signalCount >= 3 ? "rich"
    : pastReviews.length >= 2 || signalCount >= 3 ? "moderate"
    : signalCount >= 1 || has.location ? "limited"
    : "minimal";

  return {
    strength,
    has,
    affinity,
    affinityByKey,
    dominantShare,
    dominantKey,
    tasteGenres,
    genreWeights,
    adjacentGenres: adjacentGenres(tasteGenres.slice(0, 5)),
    recentGenres,
    rising: { artistKeys: risingArtistKeys, genres: risingGenres },
    venues,
    cities,
    concerts: {
      total: pastReviews.length,
      last12Months: pastReviews.filter((review) => timeOf(review.eventDate) >= yearAgo).length,
      first: dates[0] ?? null,
      last,
      daysSinceLast: last ? Math.round((sendAt.getTime() - timeOf(last)) / DAY_MS) : null,
      weekdayCounts,
      topWeekday: topDay >= 0 ? { day: topDay, share: peak / dates.length } : null,
      averageGapDays: gaps.length >= 3 ? Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length) : null,
      distinctVenues: venues.length,
      distinctArtists,
      distinctCities: cities.length,
      ratedCount: pastReviews.filter((review) => (review.rating ?? 0) > 0).length,
    },
    rewind: buildRewindSignal({ ...reader, reviews: pastReviews }, registry, sendAt),
    latestReview,
    memoryPool,
    friendCount: reader.friendCount ?? 0,
  };
};
