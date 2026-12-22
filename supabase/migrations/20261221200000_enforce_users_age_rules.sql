-- Server-side age rules for public.users, so a bypassed or old client can't break them.
-- Web and iOS check the same rules in @synth/shared onboardingRules.ts; this is the backstop.
--
-- 1. No one under 13 (COPPA): a new or changed birthday must be 13+ years ago.
--    One day of slack because CURRENT_DATE is UTC: someone in Asia/Australia on their
--    13th birthday is still on "yesterday" in UTC. The app itself checks the local date.
-- 2. is_minor follows the birthday, and minors get parental controls + restricted DMs.
-- 3. age_verified means real verification (ID, card, Apple Declared Age Range), never a
--    typed birthday, so the app can't set it. Admin/service-role code still can.
-- 4. After onboarding, the app can't change a birthday (both settings screens already
--    say "Your birthday cannot be changed without verification"); it stops a teen
--    switching off parental controls, or anyone dropping under 13, by editing it.
--    Support can still change it with the service role.
-- Only fires on real changes, so existing rows are untouched until edited.

CREATE OR REPLACE FUNCTION public.enforce_users_age_rules()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  is_client boolean := current_user IN ('authenticated', 'anon');
  birthday_changed boolean := TG_OP = 'INSERT' OR NEW.birthday IS DISTINCT FROM OLD.birthday;
BEGIN
  IF is_client THEN
    NEW.age_verified := CASE WHEN TG_OP = 'INSERT' THEN false ELSE COALESCE(OLD.age_verified, false) END;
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

    NEW.is_minor := NEW.birthday > CURRENT_DATE - INTERVAL '18 years';
    IF NEW.is_minor THEN
      NEW.parental_controls_enabled := true;
      NEW.dm_restricted := true;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_users_age_rules ON public.users;
CREATE TRIGGER enforce_users_age_rules
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_users_age_rules();

-- Web used to write age_verified = true for any typed birthday. None of these were verified.
UPDATE public.users SET age_verified = false WHERE age_verified;
