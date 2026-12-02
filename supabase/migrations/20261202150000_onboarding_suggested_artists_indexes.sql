-- onboarding_suggested_artists (artist step, web + mobile) took 5.1s on a cold call and
-- returned HTTP 500 (statement timeout) during the Dec 2 E2E run. The app falls back to a
-- generic list, so new users lose their personalised artists instead of seeing an error.
--
-- Its slow parts have no index in migrations:
--   tier 2: events filtered by an event_date range (only (artist_id, event_date) and
--           (venue_id, event_date) exist, neither leads with event_date)
--   tier 3: artists sorted by num_upcoming_events
--
-- CHECK FIRST in the SQL editor (as any signed-in user's uid, or just read the plan):
--   EXPLAIN ANALYZE SELECT * FROM public.onboarding_suggested_artists(12);
-- A "Seq Scan on events" or "Seq Scan on artists" there means these indexes help.
--
-- ROLLBACK:
--   DROP INDEX IF EXISTS public.events_event_date_idx;
--   DROP INDEX IF EXISTS public.artists_upcoming_with_image_idx;

CREATE INDEX IF NOT EXISTS events_event_date_idx
  ON public.events (event_date);

CREATE INDEX IF NOT EXISTS artists_upcoming_with_image_idx
  ON public.artists (num_upcoming_events DESC NULLS LAST)
  WHERE image_url IS NOT NULL;
