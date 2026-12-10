-- onboarding_suggested_artists: make "playing near you" actually use the geo index.
--
-- 2026-12-10 EXPLAIN ANALYZE as the test account (after 20261207150000): 18.3s. The near-you arm
-- used events_event_date_idx and filtered 60,543 events by hand. Plan filter:
--   (latitude)::double precision >= (InitPlan 5).col1 ...
-- events.latitude/longitude are not double precision, and the bounds were, so Postgres cast the
-- COLUMN on every row and events_lat_lng_date_idx (latitude, longitude, event_date) was unusable.
--
-- Fix: cast the bounds to numeric. That works whether the columns are numeric (numeric = numeric)
-- or real (numeric casts implicitly to real), and the column is left alone so the index applies.
-- Everything else is copied verbatim from 20261207150000; same signature, same results.
--
-- Run in the Supabase SQL editor. Safe to re-run.
-- CHECK AFTER: re-run supabase/explain-onboarding-suggested-artists.sql after updating its copy of
--   the near CTE, or just time the app call. Expect "Index Cond: ((latitude >= ..." on
--   events_lat_lng_date_idx and well under 1s.
-- ROLLBACK: re-run the function block of 20261207150000_onboarding_suggested_artists_fast_nearby.sql.

CREATE OR REPLACE FUNCTION public.onboarding_suggested_artists(p_limit int DEFAULT 12)
RETURNS TABLE (id uuid, name text, image_url text, preselected boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH me AS (SELECT auth.uid() AS uid),
  loc AS (
    SELECT coalesce(bl.latitude, u.latitude) AS lat,
           coalesce(bl.longitude, u.longitude) AS lng,
           coalesce(bl.radius_miles, 50)::numeric AS radius,
           lower(trim(split_part(coalesce(u.location_city, ''), ',', 1))) AS city
    FROM me
    LEFT JOIN public.users u ON u.user_id = me.uid
    LEFT JOIN public.user_browse_locations bl ON bl.user_id = me.uid
    LIMIT 1
  ),
  followed AS (
    SELECT f.artist_id FROM public.artist_follows f, me WHERE f.user_id = me.uid
  ),
  streamed AS (
    SELECT lower(trim(t.x->>'name')) AS nm, min(t.ord) AS rnk
    FROM public.streaming_profiles sp
    CROSS JOIN me
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(sp.profile_data->'topArtists') = 'array'
           THEN sp.profile_data->'topArtists' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS t(x, ord)
    WHERE sp.user_id = me.uid AND nullif(trim(t.x->>'name'), '') IS NOT NULL
    GROUP BY 1
  ),
  near AS (
    -- CHANGED: events near them, by coordinates (scalar bounds, so the index applies) ...
    SELECT e.artist_id
    FROM public.events e
    WHERE (SELECT lat FROM loc) IS NOT NULL
      -- CHANGED (20261210140000): bounds cast to numeric. As double precision they forced
      -- latitude::double precision on every row, so events_lat_lng_date_idx could not be used.
      AND e.latitude BETWEEN (SELECT (lat - radius / 69.0)::numeric FROM loc) AND (SELECT (lat + radius / 69.0)::numeric FROM loc)
      AND e.longitude BETWEEN (SELECT (lng - radius / (69.0 * greatest(cos(radians(lat)), 0.2)))::numeric FROM loc)
                          AND (SELECT (lng + radius / (69.0 * greatest(cos(radians(lat)), 0.2)))::numeric FROM loc)
      AND e.event_date > now() AND e.event_date < now() + interval '120 days'
      AND public.miles_between((SELECT lat FROM loc), (SELECT lng FROM loc), e.latitude, e.longitude)
          <= (SELECT radius FROM loc)
    UNION ALL
    -- ... or by city when they have no coordinates (same rule as before).
    SELECT e.artist_id
    FROM public.events e
    WHERE (SELECT lat FROM loc) IS NULL
      AND (SELECT city FROM loc) <> ''
      AND lower(trim(e.venue_city)) = (SELECT city FROM loc)
      AND e.event_date > now() AND e.event_date < now() + interval '120 days'
  ),
  candidates AS (
    -- 1. Their own listening.
    SELECT a.id, a.name, a.image_url, 1 AS tier, s.rnk::numeric AS score
    FROM public.artists a JOIN streamed s ON lower(trim(a.name)) = s.nm
    UNION ALL
    -- 2. Artists playing near them soon.
    SELECT a.id, a.name, a.image_url, 2, -count(*)::numeric
    FROM near n
    JOIN public.artists a ON a.id = n.artist_id
    WHERE coalesce(a.num_upcoming_events, 0) < 100
      AND a.name !~* 'tribute'
      AND NOT ('tribute' = ANY (coalesce(a.genres, '{}')))
    GROUP BY a.id, a.name, a.image_url
    UNION ALL
    -- 3. Nationally busiest, with a photo.
    (SELECT a.id, a.name, a.image_url, 3, -coalesce(a.num_upcoming_events, 0)::numeric
     FROM public.artists a
     WHERE a.image_url IS NOT NULL
       AND nullif(trim(a.name), '') IS NOT NULL
       AND a.num_upcoming_events < 100
       AND a.name !~* 'tribute'
       AND NOT ('tribute' = ANY (coalesce(a.genres, '{}')))
     ORDER BY a.num_upcoming_events DESC NULLS LAST
     LIMIT 60)
  ),
  best AS (
    -- One row per artist name (the catalog has duplicate names), best source wins;
    -- among same-name duplicates prefer the one with a photo.
    SELECT DISTINCT ON (lower(trim(c.name))) c.*
    FROM candidates c
    WHERE nullif(trim(c.name), '') IS NOT NULL
      AND c.id NOT IN (SELECT artist_id FROM followed WHERE artist_id IS NOT NULL)
    ORDER BY lower(trim(c.name)), c.tier, c.score, (c.image_url IS NULL), c.id
  ),
  ordered AS (
    SELECT b.*, row_number() OVER (ORDER BY b.tier, b.score, b.name) AS rn FROM best b
  )
  SELECT o.id, o.name, o.image_url, (o.rn <= 3 AND o.tier = 1) AS preselected
  FROM ordered o
  ORDER BY o.rn
  LIMIT greatest(1, least(coalesce(p_limit, 12), 50));
$$;

REVOKE EXECUTE ON FUNCTION public.onboarding_suggested_artists(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.onboarding_suggested_artists(int) TO authenticated;
