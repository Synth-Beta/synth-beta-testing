/**
 * Step 2: retrieve what this reader has already been sent.
 *
 * Only DELIVERED newsletters count. Previews, test generations, failed sends and
 * drafts that were never sent are ignored, so an unsent regeneration can never
 * block content the reader has not actually seen.
 *
 * Sources, in order:
 *  1. `newsletter_content_history` (structured, written by a trigger when a draft is delivered)
 *  2. legacy `newsletter_drafts.sources` of SENT drafts, for editions that predate the table.
 *     These are real delivery records. Nothing is invented for editions with no data.
 */
import { ArtistRegistry, normalizeArtistName } from "./artists";
import { openingFingerprint, topicSignature, type TopicSig } from "./topics";
import type { HistoryEdition, HistorySection } from "./types";

type Db = { from: (table: string) => any };

export const RECENT_EDITIONS = 4;
export const ANECDOTE_EDITIONS = 12;
export const SONG_WINDOW_DAYS = 90;
const DAY_MS = 86400000;

export const normalizeTrack = (value: string) =>
  String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

export const songKey = (artistKey: string, track: string) => `${artistKey}|${normalizeTrack(track)}`;

export interface HistoryView {
  /** Delivered editions strictly before the target, newest first. */
  editions: HistoryEdition[];
  recent: HistoryEdition[];
  editionDate: string;
  sendAt: Date;
}

export const buildHistoryView = (editions: HistoryEdition[], editionDate: string, sendAt: Date): HistoryView => {
  const prior = editions
    .filter((edition) => edition.editionDate < editionDate)
    .sort((a, b) => b.editionDate.localeCompare(a.editionDate));
  // Collapse duplicate rows for the same edition date.
  const unique: HistoryEdition[] = [];
  for (const edition of prior) if (!unique.some((other) => other.editionDate === edition.editionDate)) unique.push(edition);
  return { editions: unique, recent: unique.slice(0, RECENT_EDITIONS), editionDate, sendAt };
};

export const sectionsOf = (editions: HistoryEdition[]) => editions.flatMap((edition) => edition.sections.map((section) => ({ edition, section })));

export interface ArtistSighting {
  editionsAgo: number;
  category: string;
  timeSensitive: boolean;
  eventIds: string[];
}

/** Where an artist appeared in the last four editions, newest first. */
export const artistSightings = (view: HistoryView, key: string): ArtistSighting[] => {
  const out: ArtistSighting[] = [];
  view.recent.forEach((edition, index) => {
    for (const section of edition.sections) {
      if (section.artistKeys.includes(key)) {
        out.push({ editionsAgo: index + 1, category: String(section.category), timeSensitive: Boolean(section.timeSensitive), eventIds: section.eventIds });
      }
    }
  });
  return out;
};

/**
 * Time-sensitive reminders may repeat an artist across editions, but not back to back
 * unless the date is imminent (within a week). Keeps a saved show from owning every issue.
 */
export const REMINDER_IMMINENT_DAYS = 7;
export const reminderSuppressed = (view: HistoryView, key: string, days: number | null | undefined) =>
  (days ?? Number.POSITIVE_INFINITY) > REMINDER_IMMINENT_DAYS && artistSightings(view, key).some((sighting) => sighting.editionsAgo === 1);

export const songSeenRecently = (view: HistoryView, key: string) => {
  const cutoff = view.sendAt.getTime() - SONG_WINDOW_DAYS * DAY_MS;
  return view.editions.some((edition) => {
    const when = Date.parse(edition.deliveredAt ?? `${edition.editionDate}T12:00:00Z`);
    return when >= cutoff && edition.sections.some((section) => section.songKeys.includes(key));
  });
};

/** A news story is never sent twice, by id, URL or by subject. */
export const newsSeen = (view: HistoryView, ids: string[], urls: string[]) =>
  sectionsOf(view.editions).some(({ section }) =>
    section.newsIds.some((id) => ids.includes(id)) || section.newsUrls.some((url) => urls.includes(url)));

export const anecdoteSeen = (view: HistoryView, key: string) =>
  sectionsOf(view.editions.slice(0, ANECDOTE_EDITIONS)).some(({ section }) => section.anecdoteKey === key);

export const statSeen = (view: HistoryView, key: string) =>
  sectionsOf(view.editions).some(({ section }) => section.statKey === key);

export const toTopicSig = (section: HistorySection): TopicSig => ({
  fingerprint: section.topicFingerprint,
  tokens: section.topicTokens,
  theme: section.topicTheme,
  artistKeys: section.artistKeys,
  key: section.topicKey,
});

export const categoriesByEdition = (view: HistoryView) =>
  view.recent.map((edition) => [...new Set(edition.sections.map((section) => String(section.category)))]);

export const openingsSeen = (view: HistoryView) => {
  const intro = new Set<string>();
  const variants = new Set<string>();
  for (const edition of view.recent) {
    if (edition.introOpening) {
      const [variant, fingerprint] = edition.introOpening.includes("|") ? edition.introOpening.split("|") : ["", edition.introOpening];
      if (fingerprint) intro.add(fingerprint);
      if (variant) variants.add(variant);
    }
    for (const section of edition.sections) {
      if (section.openingFingerprint) intro.add(section.openingFingerprint);
      if (section.copyVariant) variants.add(section.copyVariant);
    }
  }
  return { fingerprints: intro, variants };
};

/** How strongly a category was used lately. 1 = last edition, decays over four. */
export const categoryRecencyPenalty = (view: HistoryView, category: string) => {
  let penalty = 0;
  view.recent.forEach((edition, index) => {
    if (edition.sections.some((section) => section.category === category)) penalty = Math.max(penalty, 1 - index * 0.25);
  });
  return penalty;
};

/* ---------------------------------------------------------------- loading */

const missingTable = (error: any) => /does not exist|schema cache|42P01|PGRST205/i.test(String(error?.message ?? error?.code ?? ""));

const chunk = <T,>(items: T[], size: number) => {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
};

/**
 * Reconstruct a delivered edition from the `sources` of a legacy SENT draft.
 * Returns null when the draft recorded nothing usable. Never guesses.
 */
export const legacyHistoryFromSources = (
  sources: any[] | null | undefined,
  meta: { newsletterId?: string | null; editionDate: string; deliveredAt?: string | null },
  registry: ArtistRegistry,
): HistoryEdition | null => {
  const list = Array.isArray(sources) ? sources : [];
  const sections: HistorySection[] = [];
  const push = (partial: Partial<HistorySection> & { category: string; text: string; artistNames?: string[] }) => {
    const artistKeys = [...new Set((partial.artistNames ?? []).flatMap((name) => registry.refs(name).map((ref) => ref.key)).filter(Boolean))];
    const topic = topicSignature(partial.text, artistKeys, partial.topicKey);
    sections.push({
      category: partial.category,
      artistKeys,
      songKeys: partial.songKeys ?? [],
      eventIds: partial.eventIds ?? [],
      newsIds: partial.newsIds ?? [],
      newsUrls: partial.newsUrls ?? [],
      topicFingerprint: topic.fingerprint,
      topicTokens: topic.tokens,
      topicTheme: topic.theme,
      topicKey: partial.topicKey,
      timeSensitive: partial.timeSensitive,
      summary: partial.text,
    });
  };
  for (const source of list) {
    if (!source || typeof source !== "object") continue;
    const kind = String(source.kind ?? "");
    const label = String(source.label ?? "").trim();
    const url = String(source.url ?? "").trim();
    if (kind === "news" && url) push({ category: "music_news", text: label, newsUrls: [url], newsIds: [url] });
    else if (kind === "listen" && label.includes(",")) {
      const [artist, ...rest] = label.split(",");
      const track = rest.join(",").trim();
      const key = registry.keyOf(artist);
      push({ category: "deep_cut", text: label, artistNames: [artist], songKeys: key && track ? [songKey(key, track)] : [] });
    } else if (kind === "event") {
      const id = label.match(/^Show\s+(.+)$/i)?.[1]?.trim();
      if (id) push({ category: "upcoming_concert", text: label, eventIds: [id], timeSensitive: true });
    } else if (kind === "editorial") {
      const artist = label.match(/^Artist\s+(.+)$/i)?.[1]?.trim();
      const action = label.match(/^Action\s+(planning|review)\s+(.+)$/i);
      if (artist) push({ category: "upcoming_concert", text: label, artistNames: [artist] });
      else if (action) push({ category: action[1].toLowerCase() === "review" ? "review_reminder" : "interested_reminder", text: label, eventIds: [action[2].trim()], timeSensitive: true });
    } else if (kind === "account") {
      const artist = label.match(/^Other five-star fans of\s+(.+)$/i)?.[1]?.trim();
      if (artist) push({ category: "social_connection", text: label, artistNames: [artist] });
    } else if (kind === "quality") {
      const featured = source.report?.featuredArtists;
      if (Array.isArray(featured) && featured.length) push({ category: "legacy_featured", text: `Featured artists ${featured.join(" ")}`, artistNames: featured.map(String) });
    }
  }
  if (!sections.length) return null;
  return { newsletterId: meta.newsletterId ?? null, editionDate: meta.editionDate, deliveredAt: meta.deliveredAt ?? null, origin: "legacy_sources", sections };
};

const rowToSection = (row: any): HistorySection => ({
  category: String(row.section_category),
  artistKeys: row.artist_keys ?? [],
  artistIds: row.artist_ids ?? [],
  songKeys: row.song_keys ?? [],
  eventIds: row.event_ids ?? [],
  newsIds: row.news_source_ids ?? [],
  newsUrls: row.news_urls ?? [],
  topicFingerprint: String(row.topic_fingerprint ?? ""),
  topicTokens: row.topic_tokens ?? [],
  topicTheme: String(row.topic_theme ?? "general"),
  topicKey: row.topic_key ?? undefined,
  anecdoteKey: row.anecdote_key ?? undefined,
  statKey: row.stat_key ?? undefined,
  copyVariant: row.copy_variant ?? undefined,
  openingFingerprint: row.opening_fingerprint ?? undefined,
  timeSensitive: Boolean(row.time_sensitive),
  summary: row.content_summary ?? undefined,
  rationale: row.recommendation_rationale ?? undefined,
});

export interface LoadedHistory {
  byUser: Map<string, HistoryEdition[]>;
  warnings: string[];
}

export const loadDeliveredHistory = async (
  db: Db,
  userIds: string[],
  targetEditionDate: string,
  registry: ArtistRegistry,
): Promise<LoadedHistory> => {
  const byUser = new Map<string, HistoryEdition[]>();
  const warnings: string[] = [];
  const coveredDrafts = new Set<string>();
  let tableAvailable = true;
  const add = (userId: string, edition: HistoryEdition) => {
    const list = byUser.get(userId) ?? [];
    list.push(edition);
    byUser.set(userId, list);
  };

  for (const ids of chunk(userIds, 40)) {
    const { data, error } = await db.from("newsletter_content_history")
      .select("*")
      .in("user_id", ids)
      .eq("delivery_status", "delivered")
      .eq("generation_mode", "production")
      .lt("edition_date", targetEditionDate)
      .order("edition_date", { ascending: false })
      .limit(5000);
    if (error) {
      if (missingTable(error)) { tableAvailable = false; break; }
      throw new Error(`Load newsletter content history: ${error.message}`);
    }
    const grouped = new Map<string, any[]>();
    for (const row of data ?? []) {
      const key = `${row.user_id}:${row.newsletter_draft_id}`;
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    for (const rows of grouped.values()) {
      rows.sort((a, b) => a.section_index - b.section_index);
      coveredDrafts.add(String(rows[0].newsletter_draft_id));
      add(String(rows[0].user_id), {
        newsletterId: String(rows[0].newsletter_draft_id),
        editionDate: String(rows[0].edition_date).slice(0, 10),
        deliveredAt: rows[0].delivered_at ?? null,
        origin: "history_table",
        introOpening: rows[0].intro_opening ?? undefined,
        sections: rows.map(rowToSection),
      });
    }
  }
  if (!tableAvailable) warnings.push("newsletter_content_history is not available yet; using legacy sent-draft sources only.");

  for (const ids of chunk(userIds, 40)) {
    const { data, error } = await db.from("newsletter_drafts")
      .select("id, user_id, edition_date, sent_at, sources")
      .in("user_id", ids)
      .eq("status", "sent")
      .lt("edition_date", targetEditionDate)
      .order("edition_date", { ascending: false })
      .limit(2000);
    if (error) throw new Error(`Load legacy newsletter history: ${error.message}`);
    for (const draft of data ?? []) {
      if (coveredDrafts.has(String(draft.id))) continue;
      const hasStructured = Array.isArray(draft.sources) && draft.sources.some((source: any) => source?.kind === "history");
      if (hasStructured) {
        const structured = draft.sources.find((source: any) => source?.kind === "history")?.history;
        const sections = Array.isArray(structured?.sections) ? structured.sections : [];
        if (sections.length) {
          add(String(draft.user_id), {
            newsletterId: String(draft.id),
            editionDate: String(draft.edition_date).slice(0, 10),
            deliveredAt: draft.sent_at ?? null,
            origin: "history_table",
            introOpening: structured.introOpening,
            sections,
          });
          continue;
        }
      }
      const legacy = legacyHistoryFromSources(draft.sources, {
        newsletterId: String(draft.id), editionDate: String(draft.edition_date).slice(0, 10), deliveredAt: draft.sent_at ?? null,
      }, registry);
      if (legacy) add(String(draft.user_id), legacy);
    }
  }
  return { byUser, warnings };
};

/** Used by the simulator: carry a generated edition forward as if it had been delivered. */
export const simulatedDelivery = (edition: HistoryEdition): HistoryEdition => ({ ...edition, origin: "simulation" });

export { normalizeArtistName, openingFingerprint };
