/**
 * Paging rules for the Home feed, shared so web and Expo behave the same.
 */
import { calculateDistanceMiles } from './geo.ts';
import { weaveNaturally } from './naturalWeave.ts';

/** Spacing for shows friends saved, mixed into the ranked shows. */
export const FRIEND_EVENT_WEAVE = { firstAt: 3, minGap: 4, maxGap: 7 };

/**
 * Adds the next page under what is already on screen. Nothing shown moves or repeats, and friends'
 * shows that did not fit higher up are spaced into the new part (they used to be lost).
 */
export function appendFeedPage<T>(
  shown: T[],
  next: T[],
  friendShows: T[],
  getId: (item: T) => string,
  seed: string
): T[] {
  const seen = new Set(shown.map(getId));
  const unseen = (item: T) => {
    const id = getId(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  // Ranked shows claim their place first: the server's copy has the pictures and counts.
  const fresh = next.filter(unseen);
  const waiting = friendShows.filter(unseen);
  return [...shown, ...weaveNaturally(fresh, waiting, { seed, ...FRIEND_EVENT_WEAVE }).map((entry) => entry.item)];
}

/** Moving less than this is GPS drift, not a new place to browse. */
const SAME_AREA_MILES = 10;

export interface FeedArea {
  latitude: number;
  longitude: number;
  radiusMiles: number;
}

/** True when a feed loaded for `a` still answers "what is on near `b`". */
export function isSameFeedArea(a: FeedArea, b: FeedArea | null): boolean {
  if (!b || a.radiusMiles !== b.radiusMiles) return false;
  return calculateDistanceMiles(a.latitude, a.longitude, b.latitude, b.longitude) < SAME_AREA_MILES;
}
