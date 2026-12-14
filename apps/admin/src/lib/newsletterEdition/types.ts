export type Availability =
  | "available"
  | "sold_out"
  | "unverified";

export interface EditionEvent {
  id: string;
  artistName: string;
  /** artists.id when the event is linked to one. Used for canonical artist identity. */
  artistId?: string | null;
  venueId?: string | null;
  venueName: string;
  city: string;
  state?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  eventDate: string;
  doorsTime?: string | null;
  ticketAvailable?: boolean | null;
  ticketUrl?: string | null;
  genres?: string[];
}

export interface EditionNews {
  id: string;
  title: string;
  url: string;
  source?: string | null;
  publishedAt: string;
  /** First sentence from the feed, when the source included one. */
  summary?: string | null;
}

export interface EditionReview {
  artistName: string;
  artistId?: string | null;
  venueId?: string | null;
  venueCity?: string | null;
  venueState?: string | null;
  /** Genres of the artist or event, when known. */
  genres?: string[];
  /** The reader's own tags on the review. */
  tags?: string[];
  /** Songs from the reader's logged setlist. */
  setlistSongs?: string[];
  attendeeCount?: number;
  mediaCount?: number;
  /** False when the reader logged a plan, not attendance. */
  wasThere?: boolean | null;
  venueName?: string | null;
  eventDate?: string | null;
  eventId?: string | null;
  rating?: number | null;
  text?: string | null;
}

export interface EditionListen {
  artistName: string;
  /** A real recording title. Generic artist recommendations are not listens. */
  trackName?: string | null;
  url?: string | null;
  reason?: string | null;
  /** A sourced live recording that is not this week's news. */
  evergreen?: boolean;
  sourceUrl?: string | null;
  genres?: string[];
}

export interface EditionReader {
  userId: string;
  email: string;
  firstName?: string | null;
  city?: string | null;
  state?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  reviews: EditionReview[];
  lifetimeShowCount: number;
  fiveStarCount: number;
  topArtists: string[];
  genres: string[];
  /** Artists this reader follows on Synth. */
  followedArtists?: string[];
  /** Venues this reader follows on Synth. */
  followedVenues?: string[];
  /** Other public 5-star reviews of an artist this reader rated highly, excluding the reader. */
  otherFiveStarArtists: string[];
  interestedEventIds?: string[];
  goingEventIds?: string[];
  /** Past newsletter sources, used to avoid repeating URLs week after week. */
  recentSourceUrls?: string[];
  /** Past source labels (show IDs, action markers, headlines) for 56-day diversity. */
  recentSourceLabels?: string[];
  /** Already featured artist/track pairs, e.g. "Artist, Track". */
  recentListenKeys?: string[];
  /** Artists appearing in this reader's own recorded streaming tracks. */
  listenedArtists?: string[];
  /** Artists the reader picked during onboarding. */
  onboardingArtists?: string[];
  onboardingGenres?: string[];
  /** Streaming short-term vs long-term artists, to detect recent changes in taste. */
  shortTermArtists?: string[];
  longTermArtists?: string[];
  bucketListArtists?: string[];
  /** Accepted friends. A count only, never names. */
  friendCount?: number;
  /** How many of the reader's friends marked each event interested or going. */
  friendsInterestedByEvent?: Record<string, number>;
  accountCreatedAt?: string | null;
}

export interface EditionQualityReport {
  /** Mandatory-diversity planner report. Present on every planner-built edition. */
  editorial?: import("./planner/report").EditorialQualityReport;
  sections: string[];
  sourceCounts: {
    reviews: number;
    fiveStarReviews: number;
    streamingArtists: number;
    candidateEvents: number;
    newsStories: number;
    personalListens: number;
  };
  personalizationEvidence: string[];
  missingData: string[];
  warnings: string[];
  featuredArtists: string[];
}

export interface EditionSource {
  kind: "event" | "news" | "listen" | "account" | "editorial" | "quality" | "history";
  url: string;
  retrievedAt: string;
  label: string;
  report?: EditionQualityReport;
  /** Structured per-section history. A database trigger copies this into newsletter_content_history. */
  history?: import("./planner/report").PersistedHistory;
}

export interface ShowCard {
  eyebrow: string;
  title: string;
  body: string;
  availabilityNote?: string;
  ctaLabel: string;
  ctaUrl: string;
  caution: boolean;
  /** Secondary actions (official tickets, find people) when grounded in real data. */
  links?: Array<{ label: string; url: string }>;
}

export interface StoryCard {
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  tone: "white" | "pink" | "yellow";
  links?: Array<{ label: string; url: string }>;
}

export interface ComposedEdition {
  subject: string;
  preheader: string;
  issueLabel: string;
  headline: string;
  intro: string;
  yourSynth?: { headline: string; body: string };
  /** One-off product update: a bullet card right under the hero. */
  announcement?: { title: string; dek?: string; items: string[]; ctaLabel: string; ctaUrl: string };
  showsHeading?: string;
  showsDek?: string;
  /** Shown when the dates are general hub picks, not the reader's city. */
  locationPrompt?: { label: string; url: string };
  shows: ShowCard[];
  updates: StoryCard[];
  features?: StoryCard[];
  listen?: StoryCard; // Legacy shape, still supported by renderer
  listens?: StoryCard[]; // Two separate, actionable music recommendations
  history?: StoryCard;
  connect?: StoryCard;
  /** Planner-built sections, in order. When present the renderer uses these. */
  sections?: import("./planner/types").EditorialSection[];
  /** Honest fallback when no verified upcoming concert exists. */
  discoveryCta?: { title: string; body: string; ctaLabel: string; ctaUrl: string };
  sources: EditionSource[];
  editorialFlags?: string[];
  qualityReport: EditionQualityReport;
}
