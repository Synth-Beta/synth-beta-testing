-- One onboarding reminder email per account created after this feature is deployed.
-- The cron claims a row before calling Brevo so overlapping runs cannot send twice.
-- Temporary Brevo rejections set status back to failed so the next run can retry.
-- Uncertain acceptance stays claimed and is never retried.
--
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.onboarding_reminder_emails;
--   DELETE FROM public.app_config WHERE key = 'onboarding_reminder_started_at';

CREATE TABLE IF NOT EXISTS public.onboarding_reminder_emails (
  user_id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('claimed', 'sent', 'failed', 'uncertain', 'skipped')),
  skip_reason TEXT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  claimed_at TIMESTAMPTZ NULL,
  sent_at TIMESTAMPTZ NULL,
  brevo_message_id TEXT NULL,
  last_error TEXT NULL,
  last_attempt_at TIMESTAMPTZ NULL,
  attempts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS onboarding_reminder_emails_status_idx
  ON public.onboarding_reminder_emails (status, last_attempt_at);

COMMENT ON TABLE public.onboarding_reminder_emails IS
  'At-most-once log for the 24-hour incomplete-onboarding reminder email.';
COMMENT ON COLUMN public.onboarding_reminder_emails.status IS
  'claimed: send in flight. sent: Brevo accepted. failed: definite rejection, retry allowed. uncertain: acceptance unknown, do not retry. skipped: permanently ineligible after a claim.';
COMMENT ON COLUMN public.onboarding_reminder_emails.attempts IS
  'Append-only delivery log of claim, skip, send, and retry outcomes.';

ALTER TABLE public.onboarding_reminder_emails ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can select onboarding_reminder_emails" ON public.onboarding_reminder_emails;
CREATE POLICY "Admins can select onboarding_reminder_emails"
  ON public.onboarding_reminder_emails
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.user_id = auth.uid() AND u.account_type = 'admin'
    )
  );

DROP POLICY IF EXISTS "No client insert on onboarding_reminder_emails" ON public.onboarding_reminder_emails;
CREATE POLICY "No client insert on onboarding_reminder_emails"
  ON public.onboarding_reminder_emails FOR INSERT TO authenticated WITH CHECK (false);

DROP POLICY IF EXISTS "No client update on onboarding_reminder_emails" ON public.onboarding_reminder_emails;
CREATE POLICY "No client update on onboarding_reminder_emails"
  ON public.onboarding_reminder_emails FOR UPDATE TO authenticated USING (false);

DROP POLICY IF EXISTS "No client delete on onboarding_reminder_emails" ON public.onboarding_reminder_emails;
CREATE POLICY "No client delete on onboarding_reminder_emails"
  ON public.onboarding_reminder_emails FOR DELETE TO authenticated USING (false);

-- Cutoff is the migration apply time. Re-running must not move it forward.
INSERT INTO public.app_config (key, value)
VALUES ('onboarding_reminder_started_at', to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
ON CONFLICT (key) DO NOTHING;
