/** Rules both apps use when saving a review, so an edit or a second night never loses anything. */

import { showDate } from './showDate.ts';

/** The show's own day. A plain "2026-05-01" is that day everywhere, not UTC midnight (the evening before in the US). */
export const showLocalDate = (raw: string | Date | null | undefined): Date | null =>
  raw instanceof Date ? raw : showDate(raw); // a Date was already read as a local day

const TEXT_FIELDS = [
  'artist_performance_feedback', 'production_feedback', 'venue_feedback', 'location_feedback', 'value_feedback',
  'ticket_price_paid', 'recommend_at_price', 'custom_setlist',
];
const LIST_FIELDS = ['photos', 'videos', 'attendees'];

/** Editing: a field the user emptied must clear, not keep the old value. Ratings are left out on purpose. */
export function clearEmptiedReviewFields<T extends Record<string, unknown>>(update: T): T {
  const out: Record<string, unknown> = { ...update };
  for (const key of TEXT_FIELDS) out[key] ??= null;
  for (const key of LIST_FIELDS) out[key] ??= [];
  return out as T;
}

/**
 * The database still allows only one review per artist and venue (until
 * 20261227130000_review_each_night.sql is run) and this show is on another night.
 * The earlier review is left alone and the user is told why.
 */
export class OtherNightReviewError extends Error {
  constructor(otherNight?: string | null) {
    const date = showLocalDate(otherNight?.slice(0, 10));
    const when = date ? ` from ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
    super(`You already reviewed this artist at this venue${when}. To change it, open that review and tap Edit.`);
    this.name = 'OtherNightReviewError';
  }
}
