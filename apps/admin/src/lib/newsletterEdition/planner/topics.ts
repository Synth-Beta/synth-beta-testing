/**
 * Topic fingerprints. Two headlines about the same subject ("Goose announces
 * winter tour" / "Goose adds dates to its winter run") must collide even though
 * the words differ. A fingerprint therefore combines:
 *  - normalized significant tokens (stop words dropped, light stemming)
 *  - a coarse theme class (tour, album, anniversary, collaboration, ...)
 *  - the canonical artist keys involved
 *  - an optional explicit stable key for curated content ("historic:cornell-77")
 */
import { shortHash } from "./artists";

export interface TopicSig {
  fingerprint: string;
  tokens: string[];
  theme: string;
  artistKeys: string[];
  /** Stable identifier for curated or id-backed content. Equal keys always collide. */
  key?: string;
}

const STOP = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "at", "for", "with", "from", "by", "is", "are", "was", "were",
  "be", "this", "that", "it", "its", "as", "after", "before", "new", "your", "you", "our", "we", "their", "his", "her",
  "says", "say", "said", "will", "has", "have", "had", "up", "out", "into", "about", "over", "more", "all", "one",
  "week", "weeks", "year", "years", "night", "nights", "show", "shows", "music", "live", "first", "last", "next",
]);

const THEMES: Array<[string, RegExp]> = [
  ["tour", /\b(tour|dates|run|residency|routing|on-?sale|announces? (?:dates|shows)|adds? (?:dates|shows)|headlin)/i],
  ["album", /\b(album|ep|lp|mixtape|record|reissue|deluxe|track ?list|single|debut|release[sd]?|drops?)\b/i],
  ["festival", /\b(festival|lineup|line-?up|fest)\b/i],
  ["collab", /\b(collab|collaborat|featuring|teams? up|joins?|duet|supergroup|guest)\w*/i],
  ["anniversary", /\b(anniversary|years? (?:ago|since)|turns? \d+|\d+(?:st|nd|rd|th) anniversary)\b/i],
  ["award", /\b(grammy|award|nominat|inducted|hall of fame|prize)\w*/i],
  ["film", /\b(documentary|film|movie|biopic|series|soundtrack)\b/i],
  ["history", /\b(history|historic|legendary|performance|recorded|archive|vault|bootleg|taper)\w*/i],
  ["venue", /\b(venue|club|theater|theatre|hall|ballroom|amphitheat\w+|arena|opening|closing|reopen\w*)\b/i],
  ["milestone", /\b(milestone|th show|your \d+)\b/i],
];

export const themeOf = (text: string) => {
  for (const [name, pattern] of THEMES) if (pattern.test(text)) return name;
  return "general";
};

const stem = (word: string) =>
  word.length > 5 && word.endsWith("ing") ? word.slice(0, -3)
  : word.length > 4 && word.endsWith("ed") ? word.slice(0, -2)
  : word.length > 4 && word.endsWith("es") ? word.slice(0, -2)
  : word.length > 3 && word.endsWith("s") ? word.slice(0, -1)
  : word;

export const topicTokens = (text: string): string[] => {
  const words = String(text ?? "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP.has(word));
  return [...new Set(words.map(stem))].sort();
};

export const topicSignature = (text: string, artistKeys: string[] = [], key?: string): TopicSig => {
  const tokens = topicTokens(text);
  const theme = themeOf(text);
  const keys = [...new Set(artistKeys)].sort();
  return {
    fingerprint: shortHash(`${keys.join(",")}|${theme}|${tokens.slice(0, 12).join(",")}`),
    tokens,
    theme,
    artistKeys: keys,
    key,
  };
};

export const jaccard = (left: string[], right: string[]) => {
  if (!left.length || !right.length) return 0;
  const a = new Set(left);
  const b = new Set(right);
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / (a.size + b.size - shared);
};

/** Same subject, even when the words differ. */
export const topicsSimilar = (left: TopicSig, right: TopicSig, threshold = 0.5) => {
  if (left.key && right.key && left.key === right.key) return true;
  if (left.fingerprint === right.fingerprint) return true;
  if (jaccard(left.tokens, right.tokens) >= threshold) return true;
  const sharedArtist = left.artistKeys.some((key) => right.artistKeys.includes(key));
  if (sharedArtist && left.theme !== "general" && left.theme === right.theme) return true;
  return false;
};

/** Cheap hash of the first words of a block, to catch recycled openings. */
export const openingFingerprint = (text: string, words = 5) =>
  shortHash(String(text ?? "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).slice(0, words).join(" "));
