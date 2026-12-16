-- Deferred invite codes without the clipboard.
--
-- Why: Apple drops link params through an App Store install, so a friend who taps
-- join.getsynth.app/i/CODE without the app had to retype the code in onboarding.
-- Reading the clipboard instead triggers iOS's "Allow Paste" prompt.
--
-- How: the web invite page records (hashed IP, code) when it opens. A new account
-- on the same network within 2 hours gets that code back to PREFILL the onboarding
-- field. The person still sees and submits it; nothing is redeemed here.
--
-- Privacy: only a SHA-256 of the IP is stored, rows older than 24 hours are deleted,
-- and a claimed row is deleted at once.
-- Abuse: claim works only for accounts created in the last 2 hours, once per account.

CREATE TABLE IF NOT EXISTS public.invite_link_opens (
  ip_hash   text NOT NULL,
  code      text NOT NULL REFERENCES public.invites(code) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invite_link_opens_ip_time_idx
  ON public.invite_link_opens (ip_hash, opened_at DESC);
ALTER TABLE public.invite_link_opens ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
REVOKE ALL ON public.invite_link_opens FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.invite_link_claims (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.invite_link_claims ENABLE ROW LEVEL SECURITY;  -- no policies: functions only
REVOKE ALL ON public.invite_link_claims FROM anon, authenticated;

-- Client IP from the PostgREST request (first x-forwarded-for entry), hashed.
CREATE OR REPLACE FUNCTION public.request_ip_hash()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN ip IS NULL OR ip = '' THEN NULL
              ELSE encode(sha256(convert_to(ip, 'UTF8')), 'hex') END
  FROM (
    SELECT trim(split_part(
      coalesce(current_setting('request.headers', true), '{}')::json->>'x-forwarded-for',
      ',', 1)) AS ip
  ) h
$$;
REVOKE ALL ON FUNCTION public.request_ip_hash() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_invite_open(p_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_ip   text := public.request_ip_hash();
BEGIN
  IF v_ip IS NULL OR NOT EXISTS (SELECT 1 FROM public.invites WHERE code = v_code) THEN
    RETURN;
  END IF;
  -- at most 20 opens per network per hour
  IF (SELECT count(*) FROM public.invite_link_opens
      WHERE ip_hash = v_ip AND opened_at > now() - interval '1 hour') >= 20 THEN
    RETURN;
  END IF;
  DELETE FROM public.invite_link_opens WHERE opened_at < now() - interval '24 hours';
  INSERT INTO public.invite_link_opens (ip_hash, code) VALUES (v_ip, v_code);
END;
$$;
REVOKE ALL ON FUNCTION public.record_invite_open(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_invite_open(text) TO anon, authenticated;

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
  INSERT INTO public.invite_link_claims (user_id) VALUES (v_uid) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;  -- already claimed once

  DELETE FROM public.invite_link_opens
  WHERE ctid = (SELECT ctid FROM public.invite_link_opens
                WHERE ip_hash = v_ip AND opened_at > now() - interval '2 hours'
                ORDER BY opened_at DESC LIMIT 1)
  RETURNING code INTO v_code;
  RETURN v_code;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_invite_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_invite_open() TO authenticated;
