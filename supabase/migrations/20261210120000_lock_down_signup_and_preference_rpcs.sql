-- Lock down two SECURITY DEFINER functions any signed-in user could call for ANY user.
-- Found in the 2026-12-10 onboarding sweep.
--
-- 1. refresh_user_preferences_v5(p_user_id): no ownership check. A signed-in user could
--    rebuild someone else's preferences, or pass NULL and recompute EVERY user (expensive).
--    Fix: an app user may only refresh themselves. Cron / SQL editor / service role have
--    auth.uid() = NULL, so they keep full access, NULL included.
--    Body below is copied verbatim from 20260909000000 (the latest definition); only the
--    guard after BEGIN is new.
-- 2. ensure_public_user_for_user(uuid): executable by PUBLIC again after a re-create, and
--    its error text reveals whether a uuid is a real account. Clients only call the
--    ensure_public_user() wrapper (SECURITY DEFINER, unaffected), and the signup trigger
--    runs as the owner, so revoking client access breaks nothing.
--
-- Run in the Supabase SQL editor. Safe to re-run.
-- ROLLBACK: re-run the function block of 20260909000000_fix_genre_score_key_mismatch.sql and
--   GRANT EXECUTE ON FUNCTION public.ensure_public_user_for_user(uuid) TO PUBLIC;
--
-- CHECK AFTER (rolls itself back; put your own user id and any other user's id in):
--   begin;
--   select set_config('request.jwt.claims', json_build_object('sub','<me>','role','authenticated')::text, true);
--   set local role authenticated;
--   select public.refresh_user_preferences_v5('<me>');      -- expect a number
--   select public.refresh_user_preferences_v5('<other>');   -- expect ERROR 42501 forbidden
--   rollback;

CREATE OR REPLACE FUNCTION public.refresh_user_preferences_v5(p_user_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
BEGIN
  -- NEW: app users may only refresh their own preferences (NULL = all users is cron/admin only).
  IF auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  WITH users_to_refresh AS (
    SELECT DISTINCT ups.user_id AS uid
    FROM public.user_preference_signals ups
    -- CHANGED (this migration): only refresh signals whose user still exists.
    -- Signals can outlive their owner — a deleted account, or a public.users row that
    -- was never created — and user_preferences has an FK to users. Without this join a
    -- single orphaned signal aborts the entire all-users refresh with 23503 instead of
    -- skipping one row. Per-user calls never surfaced it because they never touched the
    -- orphan.
    JOIN public.users usr ON usr.user_id = ups.user_id
    WHERE p_user_id IS NULL OR ups.user_id = p_user_id
  ),
  sig_stats AS (
    SELECT
      ups.user_id,
      max(ups.occurred_at) AS last_signal_at,
      count(*)::integer AS signal_count
    FROM public.user_preference_signals ups
    JOIN users_to_refresh u ON u.uid = ups.user_id
    GROUP BY ups.user_id
  ),
  -- CHANGED (this migration): group by the MATCH SLUG, not the canonical display
  -- name. resolve_genre_to_canonical still runs first so "pop"/"Pop"/"jamband"/
  -- "Jam Band" collapse; genre_match_slug then puts the key in the form
  -- get_personalized_feed_v5 actually looks up. min(canonical) survives as the
  -- human label for top_genres.
  genre_by_user AS (
    SELECT
      ups.user_id,
      public.genre_match_slug(COALESCE(public.resolve_genre_to_canonical(ups.genre), ups.genre)) AS genre_key,
      min(COALESCE(public.resolve_genre_to_canonical(ups.genre), ups.genre)) AS canonical_genre,
      sum(public.decay_weight(ups.signal_type::text, ups.signal_weight, ups.occurred_at))::numeric AS score
    FROM public.user_preference_signals ups
    JOIN users_to_refresh u ON u.uid = ups.user_id
    WHERE ups.genre IS NOT NULL
      -- artists.genres uses 'small artist' as an empty state; it is not a taste.
      AND lower(btrim(ups.genre)) <> 'small artist'
    GROUP BY ups.user_id,
             public.genre_match_slug(COALESCE(public.resolve_genre_to_canonical(ups.genre), ups.genre))
  ),
  genre_agg AS (
    SELECT
      user_id,
      -- CHANGED: slug keys, so the ranker's ->>genre_slug lookup can hit.
      jsonb_object_agg(genre_key, score) AS scores,
      -- UNCHANGED in meaning: display names, ordered by score, for the Stats UI.
      (SELECT array_agg(g.canonical_genre ORDER BY g.score DESC) FROM (
        SELECT canonical_genre, score FROM genre_by_user g2 WHERE g2.user_id = genre_by_user.user_id ORDER BY score DESC LIMIT 20
      ) g) AS top_list
    FROM genre_by_user
    GROUP BY user_id
  ),
  artist_by_user AS (
    SELECT user_id, entity_id, sum(public.decay_weight(ups.signal_type::text, ups.signal_weight, ups.occurred_at))::numeric AS score
    FROM public.user_preference_signals ups
    JOIN users_to_refresh u ON u.uid = ups.user_id
    WHERE ups.entity_type = 'artist' AND ups.entity_id IS NOT NULL
    GROUP BY ups.user_id, ups.entity_id
  ),
  artist_agg AS (
    SELECT
      user_id,
      jsonb_object_agg(entity_id::text, score) AS scores,
      (SELECT array_agg(a.entity_id ORDER BY a.score DESC) FROM (
        SELECT entity_id, score FROM artist_by_user a2 WHERE a2.user_id = artist_by_user.user_id ORDER BY score DESC LIMIT 50
      ) a) AS top_list
    FROM artist_by_user
    GROUP BY user_id
  ),
  venue_by_user AS (
    SELECT user_id, entity_id, sum(public.decay_weight(ups.signal_type::text, ups.signal_weight, ups.occurred_at))::numeric AS score
    FROM public.user_preference_signals ups
    JOIN users_to_refresh u ON u.uid = ups.user_id
    WHERE ups.entity_type = 'venue' AND ups.entity_id IS NOT NULL
    GROUP BY ups.user_id, ups.entity_id
  ),
  venue_agg AS (
    SELECT
      user_id,
      jsonb_object_agg(entity_id::text, score) AS scores,
      (SELECT array_agg(v.entity_id ORDER BY v.score DESC) FROM (
        SELECT entity_id, score FROM venue_by_user v2 WHERE v2.user_id = venue_by_user.user_id ORDER BY score DESC LIMIT 50
      ) v) AS top_list
    FROM venue_by_user
    GROUP BY user_id
  ),
  combined AS (
    SELECT
      u.uid AS user_id,
      ss.last_signal_at,
      ss.signal_count,
      COALESCE(ga.scores, '{}'::jsonb) AS genre_preference_scores,
      COALESCE(ga.top_list, '{}'::text[]) AS top_genres,
      COALESCE(aa.scores, '{}'::jsonb) AS artist_preference_scores,
      COALESCE(aa.top_list, '{}'::uuid[]) AS top_artists,
      COALESCE(va.scores, '{}'::jsonb) AS venue_preference_scores,
      COALESCE(va.top_list, '{}'::uuid[]) AS top_venues
    FROM users_to_refresh u
    LEFT JOIN sig_stats ss ON ss.user_id = u.uid
    LEFT JOIN genre_agg ga ON ga.user_id = u.uid
    LEFT JOIN artist_agg aa ON aa.user_id = u.uid
    LEFT JOIN venue_agg va ON va.user_id = u.uid
  )
  INSERT INTO public.user_preferences (
    user_id, genre_preference_scores, artist_preference_scores, venue_preference_scores,
    top_genres, top_artists, top_venues, last_signal_at, signal_count, last_computed_at, updated_at
  )
  SELECT
    c.user_id, c.genre_preference_scores, c.artist_preference_scores, c.venue_preference_scores,
    c.top_genres, c.top_artists, c.top_venues, c.last_signal_at, COALESCE(c.signal_count, 0), now(), now()
  FROM combined c
  ON CONFLICT (user_id) DO UPDATE SET
    genre_preference_scores = EXCLUDED.genre_preference_scores,
    artist_preference_scores = EXCLUDED.artist_preference_scores,
    venue_preference_scores = EXCLUDED.venue_preference_scores,
    top_genres = EXCLUDED.top_genres,
    top_artists = EXCLUDED.top_artists,
    top_venues = EXCLUDED.top_venues,
    last_signal_at = EXCLUDED.last_signal_at,
    signal_count = EXCLUDED.signal_count,
    last_computed_at = now(),
    updated_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.refresh_user_preferences_v5(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_user_preferences_v5(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.ensure_public_user_for_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_public_user_for_user(uuid) TO service_role;
