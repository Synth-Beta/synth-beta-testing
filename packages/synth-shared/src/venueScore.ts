/** What a review says about the venue: its venue rating, or the overall one if that was skipped. */
export function venueScore(review: { venue_rating?: number | string | null; rating?: number | string | null }): number | null {
  const score = Number(review.venue_rating) || Number(review.rating);
  return score > 0 ? score : null;
}
