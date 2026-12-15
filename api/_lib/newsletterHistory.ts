/**
 * Delivered-newsletter history for the Vercel `/api/newsletter-source` function.
 *
 * Lives under api/ on purpose: importing `apps/admin/...` from this route crashes
 * the serverless function at load time (FUNCTION_INVOCATION_FAILED). The admin
 * planner keeps its own richer history module for client-side generation; this
 * copy only needs the JSON shape gather/planEdition already understand.
 */

type Db = { from: (table: string) => any };

export interface HistorySection {
  category: string;
  artistKeys: string[];
  artistIds?: string[];
  songKeys: string[];
  eventIds: string[];
  newsIds: string[];
  newsUrls: string[];
  topicFingerprint: string;
  topicTokens: string[];
  topicTheme: string;
  topicKey?: string;
  anecdoteKey?: string;
  statKey?: string;
  copyVariant?: string;
  openingFingerprint?: string;
  timeSensitive?: boolean;
  summary?: string;
  rationale?: string;
}

export interface HistoryEdition {
  newsletterId: string | null;
  editionDate: string;
  deliveredAt: string | null;
  origin: "history_table" | "legacy_sources" | "simulation";
  introOpening?: string;
  sections: HistorySection[];
}

export interface LoadedHistory {
  byUser: Map<string, HistoryEdition[]>;
  warnings: string[];
}

const missingTable = (error: any) =>
  /does not exist|schema cache|42P01|PGRST205/i.test(String(error?.message ?? error?.code ?? ""));

const chunk = <T,>(items: T[], size: number) => {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
};

const normalizeArtistName = (value: string) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019'`.]/g, "")
    .replace(/\s*[&+]\s*/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");

const normalizeTrack = (value: string) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const songKey = (artistKey: string, track: string) => `${artistKey}|${normalizeTrack(track)}`;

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

/** Reconstruct a delivered edition from legacy SENT draft sources. Never invents. */
const legacyHistoryFromSources = (
  sources: any[] | null | undefined,
  meta: { newsletterId?: string | null; editionDate: string; deliveredAt?: string | null },
): HistoryEdition | null => {
  const list = Array.isArray(sources) ? sources : [];
  const sections: HistorySection[] = [];
  const push = (partial: Partial<HistorySection> & { category: string; text: string; artistNames?: string[] }) => {
    const artistKeys = [...new Set((partial.artistNames ?? []).map(normalizeArtistName).filter(Boolean))];
    sections.push({
      category: partial.category,
      artistKeys,
      songKeys: partial.songKeys ?? [],
      eventIds: partial.eventIds ?? [],
      newsIds: partial.newsIds ?? [],
      newsUrls: partial.newsUrls ?? [],
      topicFingerprint: partial.topicFingerprint ?? "",
      topicTokens: partial.topicTokens ?? [],
      topicTheme: partial.topicTheme ?? "general",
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
      const key = normalizeArtistName(artist);
      push({ category: "deep_cut", text: label, artistNames: [artist], songKeys: key && track ? [songKey(key, track)] : [] });
    } else if (kind === "event") {
      const id = label.match(/^Show\s+(.+)$/i)?.[1]?.trim();
      if (id) push({ category: "upcoming_concert", text: label, eventIds: [id], timeSensitive: true });
    } else if (kind === "editorial") {
      const artist = label.match(/^Artist\s+(.+)$/i)?.[1]?.trim();
      const action = label.match(/^Action\s+(planning|review)\s+(.+)$/i);
      if (artist) push({ category: "upcoming_concert", text: label, artistNames: [artist] });
      else if (action) {
        push({
          category: action[1].toLowerCase() === "review" ? "review_reminder" : "interested_reminder",
          text: label,
          eventIds: [action[2].trim()],
          timeSensitive: true,
        });
      }
    } else if (kind === "account") {
      const artist = label.match(/^Other five-star fans of\s+(.+)$/i)?.[1]?.trim();
      if (artist) push({ category: "social_connection", text: label, artistNames: [artist] });
    } else if (kind === "quality") {
      const featured = source.report?.featuredArtists;
      if (Array.isArray(featured) && featured.length) {
        push({ category: "legacy_featured", text: `Featured artists ${featured.join(" ")}`, artistNames: featured.map(String) });
      }
    }
  }
  if (!sections.length) return null;
  return {
    newsletterId: meta.newsletterId ?? null,
    editionDate: meta.editionDate,
    deliveredAt: meta.deliveredAt ?? null,
    origin: "legacy_sources",
    sections,
  };
};

export const loadDeliveredHistory = async (
  db: Db,
  userIds: string[],
  targetEditionDate: string,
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
      if (missingTable(error)) {
        tableAvailable = false;
        break;
      }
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
  if (!tableAvailable) {
    warnings.push("newsletter_content_history is not available yet; using legacy sent-draft sources only.");
  }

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
        newsletterId: String(draft.id),
        editionDate: String(draft.edition_date).slice(0, 10),
        deliveredAt: draft.sent_at ?? null,
      });
      if (legacy) add(String(draft.user_id), legacy);
    }
  }
  return { byUser, warnings };
};
