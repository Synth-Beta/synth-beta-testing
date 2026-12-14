/**
 * Canonical artist identity for editorial diversity checks.
 *
 * The planner and the validator both use this module, so "same artist" means the
 * same thing at selection time and at validation time:
 *  - spelling and punctuation variants ("Umphrey's McGee" / "Umphreys McGee")
 *  - "&" vs "and", leading "the", diacritics, "moe." vs "moe"
 *  - curated aliases ("Dead & Co." -> "Dead & Company")
 *  - featured / guest artists ("A feat. B" is two artists)
 *  - database ids (two spellings that share an artist id collapse to one key)
 */

export interface ArtistRef {
  /** Canonical key. Stable across spellings. Never display this. */
  key: string;
  /** Preferred display name. */
  label: string;
}

const strip = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** Lowercased, punctuation-free, "&" -> "and", no leading "the". */
export const normalizeArtistName = (value: string): string => {
  const base = strip(String(value ?? ""))
    .toLowerCase()
    .replace(/[\u2018\u2019'`.]/g, "")
    .replace(/\s*[&+]\s*/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return base.replace(/^the /, "");
};

/**
 * Curated identity groups. Left side is the canonical normalized form; every
 * right-side variant is normalized and resolves to it. Keep to genuine same-act
 * variants. Related-but-distinct acts belong in `RELATED_ARTISTS` below.
 */
const ALIAS_GROUPS: Array<[string, string[]]> = [
  ["dead and company", ["dead and co", "dead & company", "dead & co.", "dead company"]],
  ["grateful dead", ["grateful dead", "the grateful dead"]],
  ["umphreys mcgee", ["umphrey's mcgee", "umphrey mcgee"]],
  ["moe", ["moe.", "moe"]],
  ["sts9", ["sound tribe sector 9", "sts9", "sts 9"]],
  ["medeski martin and wood", ["mmw", "medeski martin & wood", "medeski, martin & wood"]],
  ["allman brothers band", ["allman brothers", "the allman brothers band", "the allman brothers"]],
  ["tedeschi trucks band", ["tedeschi trucks", "ttb"]],
  ["jason isbell", ["jason isbell and the 400 unit", "jason isbell & the 400 unit", "jason isbell and 400 unit"]],
  ["my morning jacket", ["mmj"]],
  ["king gizzard and the lizard wizard", ["king gizzard", "king gizzard & the lizard wizard"]],
  ["string cheese incident", ["the string cheese incident", "string cheese"]],
  ["phish", ["phish"]],
  ["goose", ["goose"]],
  ["billy strings", ["billy strings"]],
  ["wilco", ["wilco"]],
  ["lettuce", ["lettuce"]],
  ["khruangbin", ["khruangbin"]],
  ["circles around the sun", ["circles around the sun"]],
  ["widespread panic", ["widespread panic"]],
  ["lcd soundsystem", ["lcd soundsystem", "lcd"]],
  ["japanese breakfast", ["japanese breakfast"]],
  ["sylvan esso", ["sylvan esso"]],
  ["big thief", ["big thief"]],
  ["the war on drugs", ["war on drugs"]],
];

const aliasIndex = (() => {
  const map = new Map<string, string>();
  for (const [canonical, variants] of ALIAS_GROUPS) {
    const target = normalizeArtistName(canonical);
    map.set(target, target);
    for (const variant of variants) map.set(normalizeArtistName(variant), target);
  }
  return map;
})();

/** Acts that are distinct but editorially interchangeable. A section about one counts for both. */
const RELATED_GROUPS: string[][] = [
  ["phish", "trey anastasio"],
  ["grateful dead", "dead and company"],
  ["tedeschi trucks band", "derek trucks band"],
  ["wilco", "jeff tweedy"],
];

const relatedIndex = (() => {
  const map = new Map<string, string>();
  for (const group of RELATED_GROUPS) {
    const target = normalizeArtistName(group[0]);
    for (const member of group) map.set(normalizeArtistName(member), target);
  }
  return map;
})();

const FEATURE_SPLIT = /\s+(?:feat\.?|ft\.?|featuring|with|w\/|vs\.?|x)\s+|\s*[\/|]\s*/i;

/** Splits "A feat. B" / "A with B" / "A x B" into its parts. Plain "&" is NOT split (band names). */
export const splitFeaturedArtists = (value: string): string[] => {
  const cleaned = String(value ?? "").replace(/\(\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)]+)\)/gi, " feat. $1");
  return cleaned.split(FEATURE_SPLIT).map((part) => part.trim()).filter(Boolean);
};

/**
 * Words that are also ordinary English. A bare mention of one only counts when
 * it is capitalised exactly like the artist name, so "goose" in prose is ignored.
 */
const COMMON_WORD_ARTISTS = new Set([
  "goose", "band", "muse", "jungle", "lettuce", "train", "yes", "live", "boston", "kansas", "chicago", "heart",
  "queen", "journey", "cream", "free", "air", "moe", "phish", "panic", "um", "lcd", "dead", "cake", "garbage",
  "beck", "blur", "bush", "poison", "asia", "europe", "fall", "grouplove", "hum", "love", "mono", "radio",
]);

export class ArtistRegistry {
  private labels = new Map<string, string>();
  private ids = new Map<string, Set<string>>();
  private idToKey = new Map<string, string>();
  private variants = new Map<string, Set<string>>();

  /** Resolve a name (and optional database id) to its canonical key, registering it. */
  ref(name: string, id?: string | null): ArtistRef {
    const normalized = normalizeArtistName(name);
    let key = aliasIndex.get(normalized) ?? normalized;
    key = relatedIndex.get(key) ?? key;
    const cleanId = id ? String(id).trim() : "";
    if (cleanId) {
      const owner = this.idToKey.get(cleanId);
      if (owner) key = owner;
      else this.idToKey.set(cleanId, key);
      const set = this.ids.get(key) ?? new Set<string>();
      set.add(cleanId);
      this.ids.set(key, set);
    }
    if (!key) return { key: "", label: String(name ?? "").trim() };
    const display = String(name ?? "").trim();
    if (!this.labels.has(key)) this.labels.set(key, display);
    const set = this.variants.get(key) ?? new Set<string>();
    if (display) set.add(display);
    this.variants.set(key, set);
    return { key, label: this.labels.get(key) ?? display };
  }

  /** All canonical artists referenced by a raw name, including featured acts. */
  refs(name: string, id?: string | null): ArtistRef[] {
    const parts = splitFeaturedArtists(name);
    const out: ArtistRef[] = [];
    const seen = new Set<string>();
    (parts.length ? parts : [name]).forEach((part, index) => {
      const ref = this.ref(part, index === 0 ? id : null);
      if (ref.key && !seen.has(ref.key)) { seen.add(ref.key); out.push(ref); }
    });
    return out;
  }

  keyOf(name: string): string {
    return this.ref(name).key;
  }

  labelOf(key: string): string {
    return this.labels.get(key) ?? key;
  }

  idsOf(key: string): string[] {
    return [...(this.ids.get(key) ?? [])];
  }

  keys(): string[] {
    return [...this.labels.keys()];
  }

  /** Every raw spelling seen for the artist, plus its canonical label. */
  variantsOf(key: string): string[] {
    return [...(this.variants.get(key) ?? [])];
  }
}

const textForMatch = (value: string) =>
  ` ${strip(String(value ?? "")).toLowerCase().replace(/[\u2018\u2019'`.]/g, "").replace(/\s*[&+]\s*/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim()} `;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Find which known artists a block of text mentions. Names are matched on
 * normalized word boundaries; ordinary-word names must match in original case.
 */
export const findArtistMentions = (text: string, registry: ArtistRegistry): string[] => {
  if (!text) return [];
  const haystack = textForMatch(text);
  const raw = String(text);
  const found: string[] = [];
  for (const key of registry.keys()) {
    const names = new Set<string>([registry.labelOf(key), ...registry.variantsOf(key)]);
    // Add the canonical normalized form and any curated alias spelled out in the alias table.
    names.add(key);
    for (const [alias, canonical] of aliasIndex) if (canonical === key && alias.length >= 4 && !COMMON_WORD_ARTISTS.has(alias)) names.add(alias);
    let hit = false;
    for (const name of names) {
      const normalized = normalizeArtistName(name);
      if (normalized.length < 3) continue;
      if (haystack.includes(` ${normalized} `)) {
        const single = !normalized.includes(" ");
        if (single && COMMON_WORD_ARTISTS.has(normalized)) {
          // Must appear capitalised as a proper noun, e.g. "Goose" not "goose".
          const display = registry.labelOf(key);
          const proper = new RegExp(`(?:^|[^A-Za-z0-9])${escapeRegex(display)}(?:[^A-Za-z0-9]|$)`).test(raw);
          if (!proper) continue;
        }
        hit = true;
        break;
      }
    }
    if (hit) found.push(key);
  }
  return found;
};

/** Stable hash for ids and fingerprints. */
export const shortHash = (value: string) => {
  let h = 2166136261;
  for (const char of value) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
};
