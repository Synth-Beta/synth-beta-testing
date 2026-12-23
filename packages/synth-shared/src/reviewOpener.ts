/**
 * One optional opening act on a review (3 and 5 minute reviews only). Shared so web and
 * Expo show the same extra step, save the same columns and list the same "opened for" cards.
 *
 * Rules:
 *  - The Opener page sits right after Artist performance (screen step 4) and pushes every
 *    later step back by one. The 1 minute review never has it.
 *  - Only a catalog artist (artists.id UUID) can be saved as the opener, never the headliner
 *    (reviews_opener_check rejects that), with a 0.5-5 score and at most 500 characters of notes.
 *  - The opener score never changes reviews.rating; on the opener's artist page it is that
 *    review's score.
 */

export type ReviewDuration = '1min' | '3min' | '5min' | null;

export interface OpenerStepInput {
  reviewDuration: ReviewDuration;
  selectedOpener: { id: string } | null;
}

export const OPENER_STEP = 4;
export const OPENER_FEEDBACK_MAX = 500;
export const OPENER_STEP_LABEL = 'Opener';

export const OPENER_SUGGESTIONS: Array<{ id: string; label: string; description: string; sentiment: 'positive' | 'negative' }> = [
  { id: 'o1', label: 'Stole the show', description: 'The opener stole the show.', sentiment: 'positive' },
  { id: 'o2', label: 'New favorite', description: 'Found a new favorite artist.', sentiment: 'positive' },
  { id: 'o3', label: 'Great warm-up', description: 'Got the crowd ready.', sentiment: 'positive' },
  { id: 'o4', label: 'Too long', description: 'The opening set ran long.', sentiment: 'negative' },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 1 min: 4 steps; 3 min: 6 (7 with opener); 5 min: 9 (10 with opener). */
export function reviewTotalSteps(duration: ReviewDuration, withOpener = false): number {
  switch (duration) {
    case '1min':
      return 4;
    case '3min':
      return withOpener ? 7 : 6;
    case '5min':
      return withOpener ? 10 : 9;
    default:
      return 1;
  }
}

export function hasOpenerStep(data: OpenerStepInput): boolean {
  return !!data.selectedOpener && (data.reviewDuration === '3min' || data.reviewDuration === '5min');
}

export function reviewTotalStepsFor(data: OpenerStepInput): number {
  return reviewTotalSteps(data.reviewDuration, hasOpenerStep(data));
}

/** Maps the on-screen step to the step number without an opener; 'opener' for the Opener page. */
export function toBaseStep(step: number, data: OpenerStepInput): number | 'opener' {
  if (!hasOpenerStep(data) || step < OPENER_STEP) return step;
  return step === OPENER_STEP ? 'opener' : step - 1;
}

/** Inserts the Opener label after Artist performance when the review has an opener. */
export function withOpenerStepLabel(labels: string[], data: OpenerStepInput): string[] {
  if (!hasOpenerStep(data)) return labels;
  const out = [...labels];
  out.splice(OPENER_STEP - 1, 0, OPENER_STEP_LABEL);
  return out;
}

export function openerRatingError(rating: number): string | null {
  return !rating || rating < 0.5 || rating > 5 ? 'Please rate the opener (0.5 - 5 stars)' : null;
}

export interface OpenerReviewFields {
  opener_artist_id: string | null;
  opener_rating: number | null;
  opener_feedback: string | null;
}

/** The three review columns to save. All null clears a removed opener on edit. */
export function openerReviewFields(input: {
  reviewDuration: ReviewDuration;
  openerId: string | null | undefined;
  headlinerId: string | null | undefined;
  rating: number;
  feedback: string;
}): OpenerReviewFields {
  const { reviewDuration, openerId, headlinerId, rating, feedback } = input;
  const ok =
    (reviewDuration === '3min' || reviewDuration === '5min') &&
    !!openerId &&
    UUID_RE.test(openerId) &&
    openerId !== headlinerId &&
    rating >= 0.5;
  if (!ok) return { opener_artist_id: null, opener_rating: null, opener_feedback: null };
  return {
    opener_artist_id: openerId,
    opener_rating: Number(Math.min(5, rating).toFixed(1)),
    opener_feedback: feedback.trim().slice(0, OPENER_FEEDBACK_MAX) || null,
  };
}

/** Card title on the opener's artist page. */
export function openedForLabel(openerName: string, headlinerName: string | null | undefined): string {
  return headlinerName ? `${openerName} · opened for ${headlinerName}` : openerName;
}

/**
 * A review row loaded by opener_artist_id, shown on the opener's artist page: its score is
 * the opener score, its text the opener notes (else the review text), other categories hidden.
 */
export function asOpenerReviewRow<
  T extends { opener_rating?: number | string | null; opener_feedback?: string | null; review_text?: string | null },
>(row: T, headlinerName: string | null | undefined) {
  const score = row.opener_rating != null ? Number(row.opener_rating) : null;
  return {
    ...row,
    rating: score,
    artist_performance_rating: score,
    production_rating: null,
    venue_rating: null,
    location_rating: null,
    value_rating: null,
    review_text: row.opener_feedback || row.review_text || null,
    opened_for: headlinerName ?? null,
  };
}

/** Review detail row "Opener · Name" placed right under Artist performance. */
export function withOpenerCategoryRow<R extends { key: string; label: string; score: number | null; note: string | null }>(
  rows: R[],
  opener: { name: string | null | undefined; rating: number | string | null | undefined; feedback?: string | null },
): Array<R | { key: 'opener'; label: string; score: number | null; note: string | null }> {
  if (!opener.name || opener.rating == null) return rows;
  const out: Array<R | { key: 'opener'; label: string; score: number | null; note: string | null }> = [...rows];
  const artistIdx = out.findIndex((r) => r.key === 'artist_performance');
  out.splice(artistIdx + 1, 0, {
    key: 'opener',
    label: `Opener · ${opener.name}`,
    score: Number(opener.rating),
    note: opener.feedback ?? null,
  });
  return out;
}
