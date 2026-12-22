-- Contact email: confirmed before use, one delivery address for every sender.
--
-- users.contact_email (20260807120000) is set by the user in Settings on web and mobile.
-- Nothing emails it until the user clicks the link we send it
-- (api/auth/session.ts?job=contact-email-send / contact-email-confirm), so a typo or
-- someone else's address never receives Synth mail.
--
-- delivery_email is THE address to email a user. Server senders (Vercel crons, the
-- newsletter-send edge function) read it instead of users.email. It mirrors
-- deliveryEmail() in packages/synth-shared/src/contactEmailGate.ts.
--
-- Apply this BEFORE deploying the code that selects delivery_email, or those sends fail.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS contact_email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS contact_email_verify_sent_at timestamptz;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS delivery_email text GENERATED ALWAYS AS (
    CASE
      WHEN contact_email_verified_at IS NOT NULL AND btrim(coalesce(contact_email, '')) <> ''
        THEN lower(btrim(contact_email))
      ELSE email
    END
  ) STORED;

-- Users may set contact_email but never mark it confirmed or move the resend clock.
-- Any change of contact_email drops the confirmation.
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
    END IF;
    RETURN NEW;
  END IF;

  IF is_client THEN
    NEW.contact_email_verify_sent_at := OLD.contact_email_verify_sent_at;
    NEW.contact_email_verified_at := OLD.contact_email_verified_at;
  END IF;

  IF NEW.contact_email IS DISTINCT FROM OLD.contact_email THEN
    NEW.contact_email_verified_at := NULL;
    NEW.contact_email_verify_sent_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_contact_email_verification ON public.users;
CREATE TRIGGER guard_contact_email_verification
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_contact_email_verification();

-- Unsubscribe links are signed for the address the mail went to, which can now be a
-- confirmed contact email. Same body as before, matching delivery_email too.
CREATE OR REPLACE FUNCTION public.unsubscribe_newsletter_by_email(target_email text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  normalized text;
  updated_count integer;
  matched_user uuid;
BEGIN
  normalized := lower(btrim(COALESCE(target_email, '')));
  IF normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RETURN 0;
  END IF;

  UPDATE public.users
  SET newsletter_subscription = 'unsubscribed'
  WHERE lower(btrim(email)) = normalized OR lower(btrim(delivery_email)) = normalized;

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count = 0 THEN
    RETURN 0;
  END IF;

  SELECT user_id INTO matched_user
  FROM public.users
  WHERE lower(btrim(email)) = normalized OR lower(btrim(delivery_email)) = normalized
  LIMIT 1;

  INSERT INTO public.newsletter_unsubscribes (email, user_id, source, reason)
  VALUES (normalized, matched_user, 'email_link', 'Unsubscribed from newsletter')
  ON CONFLICT (email) DO UPDATE
    SET user_id = COALESCE(EXCLUDED.user_id, public.newsletter_unsubscribes.user_id),
        reason = EXCLUDED.reason;

  RETURN updated_count;
END;
$function$;

NOTIFY pgrst, 'reload schema';
