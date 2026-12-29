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

/** A save refused because another review of the user's holds that show. The message is safe to show as is. */
export class ReviewConflictError extends Error {}

/** Editing moved a review onto a night the user already reviewed. */
export class SameNightReviewError extends ReviewConflictError {
  constructor() {
    super('You already have a review of this artist at this venue on that date. Pick another date, or edit that review instead.');
    this.name = 'SameNightReviewError';
  }
}

export const isDuplicateReview = (error: unknown) => {
  const e = error as { code?: string; message?: string } | null;
  return e?.code === '23505' || /duplicate key/i.test(e?.message ?? '');
};

export const REVIEW_NOT_SAVED = 'Your review was not saved. Check your connection and try again.';

export const REVIEW_MAX_PHOTOS = 5;

/** What to say when some picked photos were left out; null when all of them made it. */
export function photosLeftOutMessage(left: { tooMany?: number; tooBig?: number; wrongType?: number; failed?: number }): string | null {
  const n = (count: number, one: string, many: string) => (count === 1 ? `1 photo ${one}` : `${count} photos ${many}`);
  const parts = [
    left.tooMany ? `${n(left.tooMany, 'was', 'were')} left out: a review holds up to ${REVIEW_MAX_PHOTOS}.` : '',
    left.tooBig ? `${n(left.tooBig, 'is', 'are')} over the 5 MB limit.` : '',
    left.wrongType ? `${n(left.wrongType, 'is', 'are')} not a JPG, PNG, WebP or HEIC.` : '',
    left.failed ? `${n(left.failed, 'did', 'did')} not upload. Check your connection and add ${left.failed === 1 ? 'it' : 'them'} again.` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : null;
}

/**
 * The database still allows only one review per artist and venue (until
 * 20261227130000_review_each_night.sql is run) and this show is on another night.
 * The earlier review is left alone and the user is told why.
 */
export class OtherNightReviewError extends ReviewConflictError {
  constructor(otherNight?: string | null) {
    const date = showLocalDate(otherNight?.slice(0, 10));
    const when = date ? ` from ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
    super(`You already reviewed this artist at this venue${when}. To change it, open that review and tap Edit.`);
    this.name = 'OtherNightReviewError';
  }
}
