import { loadEditionSource } from "../../../../../api/_lib/newsletterSource";
import {
  SYNTH_REWIND_PREHEADER,
  SYNTH_REWIND_SUBJECT,
  buildSynthRewind2026Html,
  specialNewsletterEdition,
  synthRewind2026ContentHash,
} from "../../../../../api/_lib/synthRewind";
import { isMusicRelatedStory } from "../../../../../supabase/functions/newsletter-send/news";
import { composeEdition } from "./compose";
import { ArtistRegistry, planEdition, type EditorialQualityReport, type HistoryEdition } from "./planner";
import { renderEditionHtml } from "./render";
import { contentHash } from "./gate";
import { editionCalendarDate, editionSendAt } from "./time";
import type { ComposedEdition, EditionEvent, EditionListen, EditionNews, EditionReader, EditionReview } from "./types";
import { excludesFromVetoes, type NewsletterContentVeto } from "./vetoes";

type Db = { from: (table: string) => any };

export interface GeneratedDraft {
  userId: string;
  email: string;
  name: string;
  subject: string;
  preheader: string;
  html: string;
  contentHash: string;
  sources: ComposedEdition["sources"];
  /** Mandatory-diversity report. Present on every planner-built draft. */
  editorialReport?: EditorialQualityReport;
}

/** A newsletter that failed mandatory editorial validation and was not drafted. */
export interface WithheldDraft {
  userId: string;
  email: string;
  report: EditorialQualityReport;
}

/** Songs from a logged setlist, whichever shape the setlist provider stored. */
const setlistSongsOf = (setlist: any): string[] => {
  if (!setlist || typeof setlist !== "object") return [];
  const raw: any[] = [
    ...(Array.isArray(setlist.songs) ? setlist.songs : []),
    ...((Array.isArray(setlist.sets?.set) ? setlist.sets.set : []).flatMap((set: any) => (Array.isArray(set?.song) ? set.song : []))),
  ];
  const names = raw.map((song) => String(typeof song === "string" ? song : song?.name ?? song?.title ?? "").trim()).filter(Boolean);
  return [...new Set(names)].slice(0, 40);
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean))] : [];

const httpUrl = (value?: string | null) => {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};

const RESALE_HOST = /stubhub|viagogo|vivid[-.]?seats|tickpick|gametime|seatgeek/i;

const unwrapTicketUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    const wrapped = parsed.searchParams.get("u") || parsed.searchParams.get("url") || parsed.searchParams.get("destination");
    const destination = wrapped ? httpUrl(wrapped) : null;
    if (destination) return destination;
  } catch {
    return value;
  }
  return value;
};

const ticketRank = (value: string) => {
  const host = new URL(value).host.toLowerCase();
  if (RESALE_HOST.test(host)) return 9;
  if (/ticketmaster|axs\.com|dice\.fm|eventbrite|etix|tixr|seetickets|universe\.com/.test(host)) return 0;
  return 1;
};

const firstTicketUrl = (value: unknown) => {
  const urls: string[] = [];
  const list = Array.isArray(value) ? value : value ? [value] : [];
  for (const item of list) {
    const url = httpUrl(typeof item === "string" ? item : typeof item === "object" && item && "url" in item ? String((item as { url?: string }).url ?? "") : null);
    if (url) urls.push(unwrapTicketUrl(url));
  }
  const official = urls.filter((url) => {
    try { return ticketRank(url) < 9; } catch { return false; }
  }).sort((left, right) => ticketRank(left) - ticketRank(right));
  return official[0] ?? null;
};

const toEvent = (row: any): EditionEvent | null => {
  const artistName = row.artist_name || row.artists?.name;
  const venueName = row.venue_name || row.venues?.name;
  const ticketUrl = firstTicketUrl(row.ticket_urls);
  const status = String(row.event_status ?? "");
  if (/cancel/i.test(status)) return null;
  if (!artistName || !venueName || !row.venue_city || !row.event_date) return null;
  const soldOut = /sold.?out/i.test(status);
  return {
    id: String(row.id),
    artistName: String(artistName),
    venueName: String(venueName),
    city: String(row.venue_city),
    state: row.venue_state ?? null,
    eventDate: String(row.event_date),
    doorsTime: row.doors_time ?? null,
    ticketAvailable: row.ticket_available === true ? true : soldOut ? false : null,
    ticketUrl,
    genres: Array.isArray(row.genres) ? row.genres.map(String) : [],
    latitude: coordinate(row.latitude),
    longitude: coordinate(row.longitude),
  };
};

const coordinate = (value: unknown) => {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const firstNameOf = (name?: string | null, username?: string | null) => {
  const fromName = name?.trim().split(/\s+/)[0];
  if (fromName) return fromName;
  const handle = username?.trim();
  return handle || null;
};

export const generateDraftsFromSource = async (
  source: {
    users: any[];
    news: any[];
    reviews: any[];
    stats: any[];
    events: any[];
    publicFives: any[];
    listens?: EditionListen[];
    vetoes?: NewsletterContentVeto[];
    /** Delivered newsletter history by user id. Drives the planner's repetition rules. */
    history?: Map<string, HistoryEdition[]> | Record<string, HistoryEdition[]>;
    /** Extra per-user signals (onboarding, streaming terms, friends, bucket list). Optional. */
    signals?: Map<string, Partial<EditionReader>> | Record<string, Partial<EditionReader>>;
    /** Non-fatal loader notes, copied into the result. */
    warnings?: string[];
  },
  now = new Date(),
  targetEditionDate = editionCalendarDate(now),
  options: { userIds?: string[]; engine?: "planner" | "legacy"; mode?: "production" | "preview" | "test" } = {},
): Promise<{
  editionDate: string;
  retrievedAt: string;
  drafts: GeneratedDraft[];
  /** Users skipped because the edition could not be built or failed validation. */
  held: number;
  /** Planner editions that failed mandatory validation and were withheld. */
  withheld: WithheldDraft[];
  warnings: string[];
}> => {
  const engine = options.engine ?? "planner";
  const mode = options.mode ?? "production";
  const warnings = [...(source.warnings ?? [])];
  const lookup = <T>(table: Map<string, T> | Record<string, T> | undefined, userId: string): T | undefined =>
    table instanceof Map ? table.get(userId) : table?.[userId];
  const editionDate = targetEditionDate;
  const retrievedAt = now.toISOString();
  const onlyUsers = options.userIds?.length ? new Set(options.userIds) : null;

  // Monday 2026-12-07 only: replace Setlist with the Rewind announcement HTML.
  // Same audience as a normal Setlist send (subscribed, not unsubscribed) — no show-history gate.
  if (specialNewsletterEdition(editionDate) === "synth-rewind-2026") {
    const html = buildSynthRewind2026Html();
    const hash = await synthRewind2026ContentHash(html);
    const drafts: GeneratedDraft[] = [];
    const seenEmails = new Set<string>();
    for (const user of source.users ?? []) {
      const userId = user.userId ?? user.user_id;
      const email = String(user.email ?? "").trim().toLowerCase();
      if (!userId || user.is_bot === true || (user.account_status && user.account_status !== "active")
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email)) continue;
      if (onlyUsers && !onlyUsers.has(userId)) continue;
      seenEmails.add(email);
      drafts.push({
        userId,
        email,
        name: user.name || firstNameOf(user.name, user.username) || email,
        subject: SYNTH_REWIND_SUBJECT,
        preheader: SYNTH_REWIND_PREHEADER,
        html,
        contentHash: hash,
        sources: [],
      });
    }
    return { editionDate, retrievedAt, drafts, held: 0, withheld: [], warnings };
  }

  const vetoes = source.vetoes ?? [];
  const news: EditionNews[] = (source.news ?? [])
    .filter((row) => httpUrl(row.url) && row.title)
    .map((row) => ({
      id: String(row.id),
      title: String(row.title),
      url: String(row.url),
      source: row.source ?? null,
      publishedAt: String(row.publishedAt ?? row.created_at),
      summary: row.summary ?? row.seo_description ?? null,
    }))
    .filter((row) => isMusicRelatedStory(row));
  const reviewsByUser = new Map<string, EditionReview[]>();
  for (const row of source.reviews ?? []) {
    const artistName = row.artistName ?? row.artists?.name ?? row.user_created_artists?.name ?? row.setlist?.artist?.name;
    const userId = row.userId ?? row.user_id;
    if (!artistName || !userId) continue;
    const list = reviewsByUser.get(userId) ?? [];
    const artistId = row.artistId ?? row.artist_id ?? row.artists?.id ?? null;
    const venueId = row.venueId ?? row.venue_id ?? row.venues?.id ?? null;
    const tags = stringList(row.tags ?? row.genre_tags);
    const genres = stringList([...(row.genres ?? []), ...(row.artists?.genres ?? []), ...(row.events?.genres ?? [])]);
    const attendees = Array.isArray(row.attendees) ? row.attendees.length : null;
    const media = (Array.isArray(row.photos) ? row.photos.length : 0) + (Array.isArray(row.videos) ? row.videos.length : 0);
    list.push({
      artistName,
      artistId: artistId ? String(artistId) : null,
      venueId: venueId ? String(venueId) : null,
      venueCity: row.venueCity ?? row.venues?.city ?? row.events?.venue_city ?? null,
      venueState: row.venueState ?? row.venues?.state ?? row.events?.venue_state ?? null,
      genres,
      tags,
      setlistSongs: row.setlistSongs ?? setlistSongsOf(row.setlist),
      attendeeCount: row.attendeeCount ?? attendees ?? undefined,
      mediaCount: row.mediaCount ?? (media || undefined),
      wasThere: typeof row.wasThere === "boolean" ? row.wasThere : typeof row.was_there === "boolean" ? row.was_there : null,
      venueName: row.venueName ?? row.venues?.name ?? row.setlist?.venue?.name ?? null,
      eventDate: row.eventDate ?? row.Event_date ?? row.setlist?.eventDate ?? null,
      eventId: (row.eventId ?? row.event_id) ? String(row.eventId ?? row.event_id) : null,
      rating: row.rating ?? null,
      text: row.text ?? (row.review_text && row.review_text !== "ATTENDANCE_ONLY" ? row.review_text : null),
    });
    reviewsByUser.set(userId, list);
  }
  const artistsByUser = new Map<string, string[]>();
  const genresByUser = new Map<string, string[]>();
  const listensByUser = new Map<string, EditionListen[]>();
  for (const row of source.stats ?? []) {
    const userId = row.userId ?? row.user_id;
    const artists = Array.isArray(row.topArtists)
      ? row.topArtists.map(String)
      : Array.isArray(row.top_artists)
        ? row.top_artists.map((artist: any) => String(typeof artist === "string" ? artist : artist.name || "")).filter(Boolean)
        : [];
    const genres = Array.isArray(row.genres)
      ? row.genres.map(String)
      : Array.isArray(row.top_genres)
        ? row.top_genres.map((genre: any) => String(typeof genre === "string" ? genre : genre.genre || genre.name || "")).filter(Boolean)
        : [];
    artistsByUser.set(userId, [...new Set([...(artistsByUser.get(userId) ?? []), ...artists])].slice(0, 8));
    genresByUser.set(userId, [...new Set([...(genresByUser.get(userId) ?? []), ...genres])].slice(0, 6));
    listensByUser.set(userId, [...(listensByUser.get(userId) ?? []), ...(row.listens ?? [])]);
  }
  const events: EditionEvent[] = [];
  const seen = new Set<string>();
  for (const row of source.events ?? []) {
    const mapped = row.artistName ? (row as EditionEvent) : toEvent(row);
    if (!mapped || seen.has(mapped.id)) continue;
    seen.add(mapped.id);
    events.push(mapped);
  }
  const fiveStarArtists = new Map<string, Set<string>>();
  for (const row of source.publicFives ?? []) {
    const artistName = row.artistName ?? row.artists?.name ?? row.user_created_artists?.name ?? row.setlist?.artist?.name;
    const userId = row.userId ?? row.user_id;
    if (!artistName || !userId) continue;
    const set = fiveStarArtists.get(String(artistName).toLowerCase()) ?? new Set<string>();
    set.add(userId);
    fiveStarArtists.set(String(artistName).toLowerCase(), set);
  }

  const drafts: GeneratedDraft[] = [];
  const withheld: WithheldDraft[] = [];
  let held = 0;
  const seenEmails = new Set<string>();
  for (const user of source.users ?? []) {
    const userId = user.userId ?? user.user_id;
    const email = String(user.email ?? "").trim().toLowerCase();
    if (!userId || user.is_bot === true || (user.account_status && user.account_status !== "active")
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email)) continue;
    if (onlyUsers && !onlyUsers.has(userId)) continue;
    seenEmails.add(email);
    const excludes = excludesFromVetoes(vetoes, userId);
    const reviews = reviewsByUser.get(userId) ?? [];
    const reader: EditionReader = {
      userId,
      email,
      firstName: firstNameOf(user.name, user.username),
      city: user.city ?? user.location_city ?? null,
      state: user.state ?? user.location_state ?? null,
      latitude: coordinate(user.latitude),
      longitude: coordinate(user.longitude),
      reviews,
      lifetimeShowCount: reviews.length,
      fiveStarCount: reviews.filter((review) => (review.rating ?? 0) >= 5).length,
      topArtists: [...new Set(artistsByUser.get(userId) ?? [])].slice(0, 8),
      genres: genresByUser.get(userId) ?? [],
      followedArtists: [...new Set(((user.followedArtists as string[] | undefined) ?? []).map(String).filter(Boolean))],
      followedVenues: [...new Set(((user.followedVenues as string[] | undefined) ?? []).map(String).filter(Boolean))],
      otherFiveStarArtists: reviews
        .filter((review) => (review.rating ?? 0) >= 5)
        .map((review) => review.artistName)
        .filter((artist) => {
          const set = fiveStarArtists.get(artist.toLowerCase());
          return Boolean(set && [...set].some((id) => id !== userId));
        }),
      interestedEventIds: Array.isArray(user.interestedEventIds) ? user.interestedEventIds.map(String) : [],
      goingEventIds: Array.isArray(user.goingEventIds) ? user.goingEventIds.map(String) : [],
      recentSourceUrls: Array.isArray(user.recentSourceUrls) ? user.recentSourceUrls.map(String) : [],
      recentSourceLabels: Array.isArray(user.recentSourceLabels) ? user.recentSourceLabels.map(String) : [],
      recentListenKeys: Array.isArray(user.recentListenKeys) ? user.recentListenKeys.map(String) : [],
      listenedArtists: [...new Set((listensByUser.get(userId) ?? []).map((track) => track.artistName).filter(Boolean))],
      ...(lookup(source.signals, userId) ?? {}),
    };
    const listens = [...(listensByUser.get(userId) ?? []), ...(source.listens ?? [])];
    let composed: ComposedEdition | null;
    let editorialReport: EditorialQualityReport | undefined;
    if (engine === "legacy") {
      composed = composeEdition({
        reader,
        events,
        news,
        listens,
        sendAt: editionSendAt(editionDate),
        editionDate,
        issueNumber: 1,
        retrievedAt,
        excludedUrls: excludes.urls,
        excludedListenKeys: excludes.listenKeys,
        excludedConnectArtists: excludes.connectArtists,
      });
    } else {
      const result = planEdition({
        reader,
        events,
        news,
        listens,
        history: lookup(source.history, userId) ?? [],
        registry: new ArtistRegistry(),
        sendAt: editionSendAt(editionDate),
        editionDate,
        issueNumber: 1,
        retrievedAt,
        excludedUrls: excludes.urls,
        excludedListenKeys: excludes.listenKeys,
        excludedConnectArtists: excludes.connectArtists,
        mode,
      });
      composed = result.edition;
      editorialReport = result.report;
      if (!composed) {
        // Failed mandatory validation after repair. Never send it unchanged.
        withheld.push({ userId, email, report: result.report });
      }
    }
    if (!composed) {
      held += 1;
      continue;
    }
    const html = renderEditionHtml(composed);
    drafts.push({
      userId,
      email,
      name: user.name || reader.firstName || email,
      subject: composed.subject,
      preheader: composed.preheader,
      html,
      contentHash: await contentHash(composed.subject, html),
      sources: composed.sources,
      editorialReport,
    });
  }
  return { editionDate, retrievedAt, drafts, held, withheld, warnings };
};

export { loadEditionSource };

export const generateEditionDrafts = async (db: Db, now = new Date()) =>
  generateDraftsFromSource(await loadEditionSource(db, now), now);
