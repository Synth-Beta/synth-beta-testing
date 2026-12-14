import type { EditionEvent, EditionListen, EditionNews, EditionReader } from "../types";
import type { ArtistRegistry } from "./artists";
import type { TopicSig } from "./topics";

export type SectionCategory =
  | "upcoming_concert"
  | "interested_reminder"
  | "review_reminder"
  | "emerging_artist"
  | "deep_cut"
  | "historic_performance"
  | "artist_connection"
  | "music_news"
  | "local_scene"
  | "concert_memory"
  | "personality_insight"
  | "venue_spotlight"
  | "anniversary"
  | "behind_the_music"
  | "social_connection"
  | "outside_comfort_zone"
  | "milestone";

/** Every category has its own editorial purpose; a newsletter never repeats one. */
export const CATEGORY_META: Record<SectionCategory, { purpose: string; label: string; concert?: boolean }> = {
  upcoming_concert: { purpose: "plan_a_night", label: "Upcoming concert", concert: true },
  interested_reminder: { purpose: "follow_up_on_saved_show", label: "Interested-event reminder", concert: true },
  review_reminder: { purpose: "capture_a_memory", label: "Review reminder" },
  emerging_artist: { purpose: "meet_a_new_artist", label: "New artist recommendation" },
  deep_cut: { purpose: "revisit_a_recording", label: "Deep cut" },
  historic_performance: { purpose: "witness_live_history", label: "Historic live performance" },
  artist_connection: { purpose: "trace_a_connection", label: "Artist connection" },
  music_news: { purpose: "stay_informed", label: "Music news" },
  local_scene: { purpose: "know_the_local_scene", label: "Local scene" },
  concert_memory: { purpose: "look_back", label: "Personal concert memory" },
  personality_insight: { purpose: "learn_about_yourself", label: "Music personality insight" },
  venue_spotlight: { purpose: "explore_a_room", label: "Venue spotlight" },
  anniversary: { purpose: "mark_the_date", label: "Anniversary" },
  behind_the_music: { purpose: "learn_a_story", label: "Behind the music" },
  social_connection: { purpose: "find_your_people", label: "Social connection" },
  outside_comfort_zone: { purpose: "stretch_your_taste", label: "Outside your usual genres" },
  milestone: { purpose: "celebrate_a_milestone", label: "Personal milestone" },
};

/** How a candidate relates to the reader. Used to balance familiar and unexpected content. */
export type Familiarity = "familiar" | "adjacent" | "personal" | "timely" | "unexpected";

export interface CandidateLink {
  label: string;
  url: string;
}

/** Everything the writer needs, with the evidence that justifies it. */
export interface Candidate {
  id: string;
  category: SectionCategory;
  purpose: string;
  familiarity: Familiarity;
  /** Primary subject identity: "artist:<key>", "venue:<key>", "topic:<key>", "insight:<key>". */
  subjectKey: string;
  /** Every artist the section will mention, including collaborators and featured acts. */
  artistKeys: string[];
  topic: TopicSig;
  songKeys: string[];
  eventIds: string[];
  newsIds: string[];
  newsUrls: string[];
  /** Curated anecdote / historic-performance identity. */
  anecdoteKey?: string;
  /** Personal statistic identity (e.g. "stat:shows:25"), never reused. */
  statKey?: string;
  /** Genres, used for diversity penalties. */
  genres: string[];
  /** Raw signals, all 0..1. */
  relevance: number;
  timeliness: number;
  quality: number;
  /** True when copy may speak in the reader's voice ("you", "your"). Requires evidence. */
  personalized: boolean;
  evidence: string[];
  rationale: string;
  /** Time-sensitive event reminders may repeat across editions. */
  timeSensitive: boolean;
  /** Copy facts, by category. */
  facts: Record<string, any>;
  /** Source links: news URL, official ticket URL, library source. */
  links: CandidateLink[];
  /** Why this candidate cannot be used at all, if so. */
  ineligible?: string;
}

export interface EditorialSection {
  id: string;
  category: SectionCategory;
  purpose: string;
  eyebrow: string;
  title: string;
  /** Paragraphs separated by blank lines. */
  body: string;
  /** Optional short list (setlist excerpts, upcoming-date lines). */
  bullets?: string[];
  tone: "white" | "pink" | "yellow";
  cta: CandidateLink;
  links?: CandidateLink[];
  /** Short note under the body (ticket availability). */
  note?: string;
  /** Candidate this section was written from. */
  candidateId: string;
  /** Which copy variant was used, so later editions rotate. */
  copyVariant: string;
  /** Primary button for concert sections. */
  primary?: boolean;
}

export interface EditorialPlanSection {
  candidate: Candidate;
  score: number;
  scoreParts: { relevance: number; novelty: number; timeliness: number; quality: number; diversity: number; balance: number };
}

export interface EditorialPlan {
  sections: EditorialPlanSection[];
  concertKind: "interested" | "local" | "regional" | "none";
  noConcertReason?: string;
  rejected: RejectedCandidate[];
}

export interface RejectedCandidate {
  id: string;
  category: SectionCategory;
  subject: string;
  reasons: string[];
}

export type ViolationCode =
  | "artist_duplicate"
  | "purpose_duplicate"
  | "category_duplicate"
  | "subject_duplicate"
  | "topic_duplicate"
  | "history_artist"
  | "history_song"
  | "history_news"
  | "history_topic"
  | "history_event"
  | "history_anecdote"
  | "history_opening"
  | "history_statistic"
  | "section_count"
  | "concert_missing"
  | "concert_link_invalid"
  | "non_music_content"
  | "unsupported_claim"
  | "personalization_overclaim"
  | "user_base_statistic"
  | "placeholder_text"
  | "generic_phrase"
  | "link_invalid";

export interface Violation {
  code: ViolationCode;
  severity: "hard" | "warning";
  message: string;
  /** Section ids that must be replaced to clear this violation. */
  sectionIds: string[];
  /** Candidate ids to avoid when repairing. */
  candidateIds?: string[];
  /** Offending canonical artist key, when relevant. */
  artistKey?: string;
}

/** One persisted section of a previously delivered newsletter. */
export interface HistorySection {
  category: SectionCategory | string;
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
  newsletterId?: string | null;
  editionDate: string;
  deliveredAt?: string | null;
  /** "history_table" for structured rows; "legacy_sources" when reconstructed from sent drafts. */
  origin: "history_table" | "legacy_sources" | "simulation";
  introOpening?: string;
  sections: HistorySection[];
}

export interface PlannerInput {
  reader: EditionReader;
  events: EditionEvent[];
  news: EditionNews[];
  listens: EditionListen[];
  history: HistoryEdition[];
  registry: ArtistRegistry;
  sendAt: Date;
  editionDate: string;
  issueNumber: number;
  retrievedAt: string;
  excludedUrls?: string[];
  excludedListenKeys?: string[];
  excludedConnectArtists?: string[];
  /** "production" drafts may become history once delivered. */
  mode?: "production" | "preview" | "test";
  /** Cap on regeneration attempts. */
  maxRepairAttempts?: number;
}
