-- Tests the 20261210140000 fix BEFORE you apply it (near-you bounds cast to numeric).
-- Previous run (old version): 18.3s, events_event_date_idx, 60,543 rows filtered.
-- Expect now: events_lat_lng_date_idx with "Index Cond: ((latitude >= ...", well under 1s.
--
-- Read-only: EXPLAIN ANALYZE of the function's own query (copied from 20261210140000, p_limit = 12),
-- with auth.uid() = the E2E test account. Inside begin/rollback, so it changes nothing.
-- Run the whole file in the Supabase SQL editor and send back the full "QUERY PLAN" output.

begin;
select set_config('request.jwt.claims', json_build_object('sub', '8e23eee7-91a4-476f-b16d-8b5289e79292', 'role', 'authenticated')::text, true);
set local statement_timeout = '60s';

explain (analyze, buffers, format text)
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
    -- One row per artist name (the catalog has duplicate names), best source wins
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
  LIMIT greatest(1, least(12, 50));

rollback;
