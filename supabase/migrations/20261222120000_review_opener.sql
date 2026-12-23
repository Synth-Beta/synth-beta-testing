-- Optional opening act on a review (3 and 5 minute reviews in the app).
-- One opener per review for now. The opener's own score lives here and shows on the
-- opener's artist page next to their headline reviews. It never changes reviews.rating.

ALTER TABLE public.reviews
  -- No foreign key on purpose: a second reviews -> artists FK makes every PostgREST
  -- `artists(...)` embed on reviews ambiguous (PGRST201). A deleted artist just stops matching.
  ADD COLUMN IF NOT EXISTS opener_artist_id uuid,
  ADD COLUMN IF NOT EXISTS opener_rating numeric,
  ADD COLUMN IF NOT EXISTS opener_feedback text;

ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_opener_check;
ALTER TABLE public.reviews ADD CONSTRAINT reviews_opener_check CHECK (
  (opener_rating IS NULL OR (opener_rating >= 0.5 AND opener_rating <= 5))
  AND (opener_feedback IS NULL OR char_length(opener_feedback) <= 500)
  AND (opener_artist_id IS NULL OR opener_artist_id IS DISTINCT FROM artist_id)
);

-- Artist pages look reviews up by opener as well as by headliner.
CREATE INDEX IF NOT EXISTS idx_reviews_opener_artist_id
  ON public.reviews (opener_artist_id)
  WHERE opener_artist_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
