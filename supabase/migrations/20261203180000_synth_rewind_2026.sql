-- Synth Rewind 2026: sanitized community snapshot + per-user saves (personality / bucket).
-- Community payload never includes counts, percentages, or denominators.

CREATE TABLE IF NOT EXISTS public.synth_rewind_community_snapshots (
  year integer PRIMARY KEY,
  snapshot jsonb NOT NULL,
  cutoff_at timestamptz NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT synth_rewind_community_snapshots_shape
    CHECK (
      jsonb_typeof(snapshot) = 'object'
      AND snapshot ? 'artists'
      AND snapshot ? 'genres'
    )
);

COMMENT ON TABLE public.synth_rewind_community_snapshots IS
  'Frozen Synth Rewind community rankings (labels + optional image URLs only).';

ALTER TABLE public.synth_rewind_community_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS synth_rewind_community_snapshots_select ON public.synth_rewind_community_snapshots;
CREATE POLICY synth_rewind_community_snapshots_select
  ON public.synth_rewind_community_snapshots
  FOR SELECT
  TO authenticated
  USING (true);

-- Authenticated users may read; only service role writes (no insert/update policies).

CREATE TABLE IF NOT EXISTS public.user_synth_rewind (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  year integer NOT NULL DEFAULT 2026,
  personality text NULL
    CHECK (
      personality IS NULL
      OR personality IN ('rail', 'festival', 'scholar', 'explorer', 'spontaneous')
    ),
  bucket_artists jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, year),
  CONSTRAINT user_synth_rewind_bucket_is_array CHECK (jsonb_typeof(bucket_artists) = 'array')
);

COMMENT ON TABLE public.user_synth_rewind IS
  'Explicit user saves from Synth Rewind (personality + 2027 bucket list). Opt-in only.';

CREATE INDEX IF NOT EXISTS user_synth_rewind_updated_at_idx
  ON public.user_synth_rewind (updated_at DESC);

ALTER TABLE public.user_synth_rewind ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_synth_rewind_select_own ON public.user_synth_rewind;
CREATE POLICY user_synth_rewind_select_own
  ON public.user_synth_rewind
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_synth_rewind_insert_own ON public.user_synth_rewind;
CREATE POLICY user_synth_rewind_insert_own
  ON public.user_synth_rewind
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_synth_rewind_update_own ON public.user_synth_rewind;
CREATE POLICY user_synth_rewind_update_own
  ON public.user_synth_rewind
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_synth_rewind_delete_own ON public.user_synth_rewind;
CREATE POLICY user_synth_rewind_delete_own
  ON public.user_synth_rewind
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

GRANT SELECT ON public.synth_rewind_community_snapshots TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_synth_rewind TO authenticated;
