-- Hardening for 20261221200000 (age rules) and 20261221200100 (contact email).
--
-- 1. Contact email send clock. contact_email_verify_sent_at no longer resets when the
--    address changes, so swapping A -> B -> A can't skip the 60s cooldown in
--    api/_lib/auth/contactEmail.ts. A per-user daily cap (count + window start) stops
--    anyone using us to mail a stranger's address over and over. Only the server
--    (service role) writes these columns.
-- 2. Minor flags. is_minor used to be recomputed only when birthday changed, so a minor
--    could PATCH is_minor = false or switch off parental_controls_enabled / dm_restricted.
--    Now every client write recomputes is_minor from the birthday, and minors always
--    keep parental controls and restricted DMs.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS contact_email_verify_day_start timestamptz,
  ADD COLUMN IF NOT EXISTS contact_email_verify_day_count integer NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.guard_contact_email_verification()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  is_client boolean := current_user IN ('authenticated', 'anon');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF is_client THEN
      NEW.contact_email_verified_at := NULL;
      NEW.contact_email_verify_sent_at := NULL;
      NEW.contact_email_verify_day_start := NULL;
      NEW.contact_email_verify_day_count := 0;
    END IF;
    RETURN NEW;
  END IF;

  IF is_client THEN
    NEW.contact_email_verify_sent_at := OLD.contact_email_verify_sent_at;
    NEW.contact_email_verified_at := OLD.contact_email_verified_at;
    NEW.contact_email_verify_day_start := OLD.contact_email_verify_day_start;
    NEW.contact_email_verify_day_count := OLD.contact_email_verify_day_count;
  END IF;

  -- A new address needs a new confirmation. The send clock stays: it limits the user, not the address.
  IF NEW.contact_email IS DISTINCT FROM OLD.contact_email THEN
    NEW.contact_email_verified_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

-- Same as 20261221200000 except the minor block runs on every client write, not only when
-- the birthday changes. Server code (service role) still sets these flags freely.
CREATE OR REPLACE FUNCTION public.enforce_users_age_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  is_client boolean := current_user IN ('authenticated', 'anon');
  birthday_changed boolean := TG_OP = 'INSERT' OR NEW.birthday IS DISTINCT FROM OLD.birthday;
  bday date := CASE WHEN TG_OP = 'INSERT' THEN NEW.birthday ELSE COALESCE(NEW.birthday, OLD.birthday) END;
BEGIN
  IF is_client THEN
    NEW.age_verified := CASE WHEN TG_OP = 'INSERT' THEN false ELSE COALESCE(OLD.age_verified, false) END;
  END IF;

  -- Clearing the birthday would otherwise switch off the minor block below.
  IF is_client AND TG_OP = 'UPDATE' AND OLD.birthday IS NOT NULL AND NEW.birthday IS NULL THEN
    RAISE EXCEPTION 'new row for relation "users" violates check constraint "users_birthday_check" (birthday cannot be cleared)'
      USING ERRCODE = '23514';
  END IF;

  IF birthday_changed AND NEW.birthday IS NOT NULL THEN
    IF is_client AND TG_OP = 'UPDATE' AND OLD.birthday IS NOT NULL AND COALESCE(OLD.onboarding_completed, false) THEN
      RAISE EXCEPTION 'new row for relation "users" violates check constraint "users_birthday_check" (birthday is locked after onboarding)'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.birthday > (CURRENT_DATE + 1) - INTERVAL '13 years' THEN
      RAISE EXCEPTION 'new row for relation "users" violates check constraint "users_birthday_check" (must be at least 13)'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF (birthday_changed AND NEW.birthday IS NOT NULL) OR (is_client AND bday IS NOT NULL) THEN
    NEW.is_minor := bday > CURRENT_DATE - INTERVAL '18 years';
    IF NEW.is_minor THEN
      NEW.parental_controls_enabled := true;
      NEW.dm_restricted := true;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
