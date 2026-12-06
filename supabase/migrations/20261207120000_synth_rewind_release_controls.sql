-- Synth Rewind 2026 release controls, snapshots, delivery tracking.
-- Additive / backward-compatible with 20261203180000_synth_rewind_2026.sql.
-- Defaults keep Rewind disabled for the public; early-access testers can open it.

-- ── Global settings (single row per year) ────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.synth_rewind_settings (
  year integer PRIMARY KEY DEFAULT 2026,
  enabled boolean NOT NULL DEFAULT false,
  emergency_disabled boolean NOT NULL DEFAULT false,
  public_distribution_approved boolean NOT NULL DEFAULT false,
  cutoff_at date NOT NULL DEFAULT '2026-12-07',
  engine_version text NOT NULL DEFAULT 'v1',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL
);

COMMENT ON TABLE public.synth_rewind_settings IS
  'Global Synth Rewind kill switch + distribution gates. Public stays closed until enabled.';

INSERT INTO public.synth_rewind_settings (year, enabled, emergency_disabled, public_distribution_approved)
VALUES (2026, false, false, false)
ON CONFLICT (year) DO NOTHING;

ALTER TABLE public.synth_rewind_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS synth_rewind_settings_select ON public.synth_rewind_settings;
CREATE POLICY synth_rewind_settings_select
  ON public.synth_rewind_settings
  FOR SELECT
  TO authenticated
  USING (true);

-- Writes are service-role / admin API only (no insert/update policies for clients).

GRANT SELECT ON public.synth_rewind_settings TO authenticated;

-- ── Early access allowlist ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.synth_rewind_early_access (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  year integer NOT NULL DEFAULT 2026,
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by uuid NULL REFERENCES auth.users (id) ON DELETE SET NULL,
  note text NULL,
  PRIMARY KEY (user_id, year)
);

COMMENT ON TABLE public.synth_rewind_early_access IS
  'Users who may open Rewind while global enabled=false (testers).';

ALTER TABLE public.synth_rewind_early_access ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS synth_rewind_early_access_select_own ON public.synth_rewind_early_access;
CREATE POLICY synth_rewind_early_access_select_own
  ON public.synth_rewind_early_access
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

GRANT SELECT ON public.synth_rewind_early_access TO authenticated;

-- Seed Lauren (pesceelauren@gmail.com) when the users row exists.
INSERT INTO public.synth_rewind_early_access (user_id, year, note)
SELECT u.user_id, 2026, 'Launch tester — seeded by migration'
FROM public.users u
WHERE lower(trim(u.email)) = 'pesceelauren@gmail.com'
ON CONFLICT (user_id, year) DO NOTHING;

-- ── Expand per-user Rewind row for snapshots + delivery ──────────────────────

ALTER TABLE public.user_synth_rewind
  ADD COLUMN IF NOT EXISTS mode text
    CHECK (mode IS NULL OR mode IN ('personal', 'community')),
  ADD COLUMN IF NOT EXISTS slides_snapshot jsonb NULL,
  ADD COLUMN IF NOT EXISTS input_fingerprint text NULL,
  ADD COLUMN IF NOT EXISTS generation_status text NOT NULL DEFAULT 'pending'
    CHECK (generation_status IN ('pending', 'ready', 'error')),
  ADD COLUMN IF NOT EXISTS generation_error text NULL,
  ADD COLUMN IF NOT EXISTS first_opened_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS quiz_answers jsonb NULL,
  ADD COLUMN IF NOT EXISTS personality_label text NULL,
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS email_message_id text NULL,
  ADD COLUMN IF NOT EXISTS notification_sent_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS engine_version text NULL;

-- Drop kit-only personality CHECK so evidence-based / quiz labels can be stored.
DO $$
DECLARE
  con_name text;
BEGIN
  FOR con_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'user_synth_rewind'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%personality%'
      AND pg_get_constraintdef(c.oid) ILIKE '%rail%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_synth_rewind DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS user_synth_rewind_status_idx
  ON public.user_synth_rewind (year, generation_status);

CREATE INDEX IF NOT EXISTS user_synth_rewind_mode_idx
  ON public.user_synth_rewind (year, mode)
  WHERE mode IS NOT NULL;

-- Users may read/update their own row (open/complete/quiz). Snapshot writes from
-- the client are limited to own uid via existing RLS; privileged regenerate uses service role.

COMMENT ON COLUMN public.user_synth_rewind.slides_snapshot IS
  'Frozen 10-slide deck JSON. Reopening must not reshuffle personality/copy.';
COMMENT ON COLUMN public.user_synth_rewind.email_sent_at IS
  'Idempotency marker for announcement email.';
COMMENT ON COLUMN public.user_synth_rewind.notification_sent_at IS
  'Idempotency marker for in-app announcement notification.';
