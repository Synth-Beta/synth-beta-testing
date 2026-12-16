-- Fix for 20261214150000_invite_link_open_match.sql:
--   * the one-time claim was used up even when nothing matched, so a later real match
--     (same account, retried screen) could never prefill;
--   * the match window drops from 2 hours to 30 minutes, which cuts wrong matches on
--     shared networks (dorm/venue Wi-Fi, carrier NAT) while still covering an App Store install.

CREATE OR REPLACE FUNCTION public.claim_invite_open()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_ip   text := public.request_ip_hash();
  v_code text;
BEGIN
  IF v_uid IS NULL OR v_ip IS NULL THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users
                 WHERE id = v_uid AND created_at > now() - interval '2 hours') THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.invite_link_claims WHERE user_id = v_uid) THEN
    RETURN NULL;  -- already claimed a code once
  END IF;

  DELETE FROM public.invite_link_opens
  WHERE ctid = (SELECT ctid FROM public.invite_link_opens
                WHERE ip_hash = v_ip AND opened_at > now() - interval '30 minutes'
                ORDER BY opened_at DESC LIMIT 1)
  RETURNING code INTO v_code;

  IF v_code IS NOT NULL THEN
    INSERT INTO public.invite_link_claims (user_id) VALUES (v_uid) ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_code;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_invite_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_invite_open() TO authenticated;
