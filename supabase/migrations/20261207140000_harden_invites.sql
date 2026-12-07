-- Invite codes: unguessable, expiring, and rate-limited.
--
-- Why: redeem_invite() makes you FRIENDS with the inviter instantly (no request step),
-- which unlocks friends-only content. Before this migration:
--   * codes were 6 characters from Postgres random(), which is not a secure generator,
--   * codes never expired,
--   * there was no limit on guesses, and get_invite() (callable without signing in)
--     confirmed which codes exist.
-- A script could therefore try codes until it hit real ones and befriend strangers.
--
-- After:
--   * new codes are 8 characters from gen_random_uuid() (cryptographically secure);
--     31^8 ≈ 850 billion possibilities. Existing 6-character codes keep working.
--   * codes expire 60 days after creation (create_invite reuses a code for 30 days, so
--     a code shared on its last reuse day still has a month left).
--   * a signed-in account gets at most 10 wrong codes per hour and at most 10 new
--     friend-via-invite redemptions per day. Real users never hit either.
--   * get_invite() hides expired codes.
--
-- The app already treats any unknown reason as "invite not found", so no app update is
-- required (reasons 'expired' and 'rate_limited' are added for future copy).

CREATE TABLE IF NOT EXISTS public.invite_redeem_attempts (
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ok           boolean NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invite_redeem_attempts_user_time_idx
  ON public.invite_redeem_attempts (user_id, attempted_at DESC);
ALTER TABLE public.invite_redeem_attempts ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
REVOKE ALL ON public.invite_redeem_attempts FROM anon, authenticated;

-- 8 characters, uniform over the alphabet, from secure random bytes.
CREATE OR REPLACE FUNCTION public.secure_invite_code(p_len int DEFAULT 8)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  -- no 0/O/1/I/L: people type these from a text message
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_n constant int := length(v_alphabet);           -- 31
  v_limit constant int := 256 - (256 % length(v_alphabet));  -- 248: reject above, no bias
  v_bytes bytea;
  v_out text := '';
  v_b int;
  i int;
BEGIN
  WHILE length(v_out) < p_len LOOP
    v_bytes := uuid_send(gen_random_uuid());
    FOR i IN 0..15 LOOP
      -- skip the UUID version/variant bytes (6 and 8), which are not fully random
      CONTINUE WHEN i IN (6, 8);
      v_b := get_byte(v_bytes, i);
      CONTINUE WHEN v_b >= v_limit;
      v_out := v_out || substr(v_alphabet, 1 + (v_b % v_n), 1);
      EXIT WHEN length(v_out) >= p_len;
    END LOOP;
  END LOOP;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.secure_invite_code(int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_invite(p_event_id uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_code text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in';
  END IF;

  -- One code per (inviter, show) for 30 days, so inviting five friends reuses one code.
  SELECT code INTO v_code
  FROM public.invites
  WHERE inviter_id = v_user
    AND event_id IS NOT DISTINCT FROM p_event_id
    AND created_at > now() - interval '30 days'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;

  LOOP
    v_code := public.secure_invite_code(8);
    BEGIN
      INSERT INTO public.invites (code, inviter_id, event_id) VALUES (v_code, v_user, p_event_id);
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN
      -- collision: draw again
    END;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_invite(p_code text)
RETURNS TABLE (
  code text,
  inviter_id uuid,
  inviter_name text,
  inviter_avatar_url text,
  event_id uuid,
  event_title text,
  event_venue text,
  event_date timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT i.code, i.inviter_id, u.name, u.avatar_url,
         e.id, e.title,
         COALESCE(v.name, NULLIF(concat_ws(', ', e.venue_city, e.venue_state), '')),
         e.event_date::timestamptz
  FROM public.invites i
  LEFT JOIN public.users u ON u.user_id = i.inviter_id
  LEFT JOIN public.events e ON e.id = i.event_id
  LEFT JOIN public.venues v ON v.id = e.venue_id
  WHERE i.code = upper(btrim(left(p_code, 32)))
    AND i.created_at > now() - interval '60 days';
$$;

CREATE OR REPLACE FUNCTION public.redeem_invite(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_invite public.invites%ROWTYPE;
  v_first boolean;
  v_name text;
  v_title text;
  v_interest text;
  v_already boolean;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in';
  END IF;

  -- Guessing limits (checked before looking the code up, so a blocked caller learns nothing).
  IF (SELECT count(*) FROM public.invite_redeem_attempts
      WHERE user_id = v_user AND NOT ok AND attempted_at > now() - interval '1 hour') >= 10
  OR (SELECT count(*) FROM public.invite_redeem_attempts
      WHERE user_id = v_user AND ok AND attempted_at > now() - interval '1 day') >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'rate_limited');
  END IF;

  SELECT * INTO v_invite FROM public.invites WHERE code = upper(btrim(left(p_code, 32)));
  IF NOT FOUND THEN
    INSERT INTO public.invite_redeem_attempts (user_id, ok) VALUES (v_user, false);
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_invite.inviter_id = v_user THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'own_invite');
  END IF;
  IF v_invite.created_at <= now() - interval '60 days' THEN
    INSERT INTO public.invite_redeem_attempts (user_id, ok) VALUES (v_user, false);
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;

  v_already := EXISTS (
    SELECT 1 FROM public.invite_redemptions WHERE user_id = v_user AND code = v_invite.code
  );

  INSERT INTO public.invite_redemptions (user_id, code)
  VALUES (v_user, v_invite.code)
  ON CONFLICT DO NOTHING;
  v_first := FOUND;

  -- Only count new redemptions toward the daily cap (re-opening the same link is free).
  IF NOT v_already THEN
    INSERT INTO public.invite_redeem_attempts (user_id, ok) VALUES (v_user, true);
  END IF;

  -- Friends, no request step. Upgrade a pending request either way round.
  UPDATE public.user_relationships
  SET status = 'accepted'
  WHERE relationship_type = 'friend'
    AND ((user_id = v_invite.inviter_id AND related_user_id = v_user)
      OR (user_id = v_user AND related_user_id = v_invite.inviter_id));
  IF NOT FOUND THEN
    INSERT INTO public.user_relationships (user_id, related_user_id, relationship_type, status)
    VALUES (v_invite.inviter_id, v_user, 'friend', 'accepted');
  END IF;

  IF v_invite.event_id IS NOT NULL THEN
    -- runs as the invitee: set_event_rsvp reads auth.uid()
    v_interest := public.set_event_rsvp(v_invite.event_id, 'interested', false);
    SELECT title INTO v_title FROM public.events WHERE id = v_invite.event_id;
  END IF;

  IF v_first THEN
    SELECT name INTO v_name FROM public.users WHERE user_id = v_user;
    INSERT INTO public.notifications (user_id, type, title, message, data, actor_user_id)
    VALUES (
      v_invite.inviter_id,
      'friend_accepted',
      'Your invite worked! 🎉',
      COALESCE(v_name, 'Your friend') || ' joined Synth from your invite'
        || CASE WHEN v_title IS NOT NULL THEN ' and is interested in "' || v_title || '"' ELSE '' END,
      jsonb_build_object('actor_user_id', v_user, 'invite_code', v_invite.code, 'event_id', v_invite.event_id),
      v_user
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'inviter_id', v_invite.inviter_id,
    'event_id', v_invite.event_id,
    'interest', v_interest
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_invite(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.redeem_invite(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_invite(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_invite(text) TO anon, authenticated;
