-- Structured, per-user newsletter content history.
--
-- The editorial planner reads this to avoid repeating artists, songs, news
-- stories, anecdotes and topics. Only content that was actually delivered counts:
-- rows for previews, test generations and failed sends are kept apart by
-- delivery_status and generation_mode.
--
-- Rows are written by a trigger from the structured `{kind: "history"}` entry the
-- planner stores in newsletter_drafts.sources, so every draft-save path (Vercel
-- cron, admin Edge Function, regenerate_newsletter_drafts) populates it without
-- RPC changes. Drafts generated before the planner carry no such entry and
-- produce no rows: history is never fabricated. The planner reconstructs a
-- conservative view of older SENT drafts from their sources at read time instead.
--
-- Service role / SECURITY DEFINER only. Nothing here is user-readable.

CREATE TABLE IF NOT EXISTS public.newsletter_content_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  newsletter_draft_id UUID NOT NULL REFERENCES public.newsletter_drafts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  edition_date DATE NOT NULL,
  section_index INTEGER NOT NULL,
  section_category TEXT NOT NULL,
  section_title TEXT NULL,
  -- pending: generated, awaiting approval or send. delivered: accepted by Brevo.
  -- failed: Brevo rejected the send. Only delivered rows feed the repetition rules.
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'delivered', 'failed')),
  generation_mode TEXT NOT NULL DEFAULT 'production'
    CHECK (generation_mode IN ('production', 'preview', 'test')),
  delivered_at TIMESTAMPTZ NULL,
  intro_opening TEXT NULL,
  artist_keys TEXT[] NOT NULL DEFAULT '{}',
  artist_ids TEXT[] NOT NULL DEFAULT '{}',
  song_keys TEXT[] NOT NULL DEFAULT '{}',
  event_ids TEXT[] NOT NULL DEFAULT '{}',
  news_source_ids TEXT[] NOT NULL DEFAULT '{}',
  news_urls TEXT[] NOT NULL DEFAULT '{}',
  topic_fingerprint TEXT NOT NULL,
  topic_tokens TEXT[] NOT NULL DEFAULT '{}',
  topic_theme TEXT NULL,
  topic_key TEXT NULL,
  anecdote_key TEXT NULL,
  stat_key TEXT NULL,
  copy_variant TEXT NULL,
  opening_fingerprint TEXT NULL,
  time_sensitive BOOLEAN NOT NULL DEFAULT false,
  content_summary TEXT NULL,
  recommendation_rationale TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (newsletter_draft_id, section_index)
);

CREATE INDEX IF NOT EXISTS newsletter_content_history_user_delivered_idx
  ON public.newsletter_content_history (user_id, edition_date DESC)
  WHERE delivery_status = 'delivered' AND generation_mode = 'production';

CREATE INDEX IF NOT EXISTS newsletter_content_history_artist_keys_idx
  ON public.newsletter_content_history USING GIN (artist_keys);

COMMENT ON TABLE public.newsletter_content_history IS
  'One row per section of a generated newsletter. Only delivery_status = delivered and generation_mode = production rows count as history.';

ALTER TABLE public.newsletter_content_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "No direct select on newsletter_content_history" ON public.newsletter_content_history;
CREATE POLICY "No direct select on newsletter_content_history"
  ON public.newsletter_content_history FOR SELECT USING (false);

DROP POLICY IF EXISTS "No direct insert on newsletter_content_history" ON public.newsletter_content_history;
CREATE POLICY "No direct insert on newsletter_content_history"
  ON public.newsletter_content_history FOR INSERT WITH CHECK (false);

DROP POLICY IF EXISTS "No direct update on newsletter_content_history" ON public.newsletter_content_history;
CREATE POLICY "No direct update on newsletter_content_history"
  ON public.newsletter_content_history FOR UPDATE USING (false);

DROP POLICY IF EXISTS "No direct delete on newsletter_content_history" ON public.newsletter_content_history;
CREATE POLICY "No direct delete on newsletter_content_history"
  ON public.newsletter_content_history FOR DELETE USING (false);

-- jsonb array of strings -> text[]. Anything else becomes an empty array.
CREATE OR REPLACE FUNCTION public.newsletter_history_text_array(p_value jsonb)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_value IS NOT NULL AND jsonb_typeof(p_value) = 'array'
      THEN COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_value)), '{}'::text[])
    ELSE '{}'::text[]
  END;
$$;

CREATE OR REPLACE FUNCTION public.sync_newsletter_content_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  hist jsonb;
  new_status text;
  stamp timestamptz;
BEGIN
  new_status := CASE
    WHEN NEW.status = 'sent' AND COALESCE(NEW.delivery_state, 'accepted') = 'accepted' THEN 'delivered'
    WHEN NEW.delivery_state = 'failed' THEN 'failed'
    ELSE 'pending'
  END;
  stamp := COALESCE(NEW.sent_at, now());

  -- Delivery state changed, content did not: move the existing rows. Delivered rows never change again.
  IF TG_OP = 'UPDATE' THEN
    IF NEW.sources IS NOT DISTINCT FROM OLD.sources THEN
      UPDATE public.newsletter_content_history
         SET delivery_status = new_status,
             delivered_at = CASE WHEN new_status = 'delivered' THEN stamp ELSE NULL END,
             updated_at = now()
       WHERE newsletter_draft_id = NEW.id AND delivery_status <> 'delivered';
      RETURN NEW;
    END IF;
  END IF;

  -- A draft that was already delivered keeps the history it was delivered with.
  IF EXISTS (
    SELECT 1 FROM public.newsletter_content_history
     WHERE newsletter_draft_id = NEW.id AND delivery_status = 'delivered'
  ) THEN
    RETURN NEW;
  END IF;

  DELETE FROM public.newsletter_content_history WHERE newsletter_draft_id = NEW.id;

  IF NEW.sources IS NULL OR jsonb_typeof(NEW.sources) <> 'array' THEN
    RETURN NEW;
  END IF;
  SELECT elem->'history' INTO hist
    FROM jsonb_array_elements(NEW.sources) AS elem
   WHERE elem->>'kind' = 'history'
   LIMIT 1;
  -- Drafts without structured history (older generator) produce no rows.
  IF hist IS NULL OR jsonb_typeof(hist->'sections') <> 'array' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.newsletter_content_history (
    newsletter_draft_id, user_id, edition_date, section_index, section_category, section_title,
    delivery_status, generation_mode, delivered_at, intro_opening,
    artist_keys, artist_ids, song_keys, event_ids, news_source_ids, news_urls,
    topic_fingerprint, topic_tokens, topic_theme, topic_key, anecdote_key, stat_key,
    copy_variant, opening_fingerprint, time_sensitive, content_summary, recommendation_rationale
  )
  SELECT
    NEW.id, NEW.user_id, NEW.edition_date,
    COALESCE((s.value->>'position')::integer, s.idx::integer),
    COALESCE(NULLIF(s.value->>'category', ''), 'unknown'),
    s.value->>'title',
    new_status,
    CASE WHEN hist->>'mode' IN ('preview', 'test') THEN hist->>'mode' ELSE 'production' END,
    CASE WHEN new_status = 'delivered' THEN stamp ELSE NULL END,
    hist->>'introOpening',
    public.newsletter_history_text_array(s.value->'artistKeys'),
    public.newsletter_history_text_array(s.value->'artistIds'),
    public.newsletter_history_text_array(s.value->'songKeys'),
    public.newsletter_history_text_array(s.value->'eventIds'),
    public.newsletter_history_text_array(s.value->'newsIds'),
    public.newsletter_history_text_array(s.value->'newsUrls'),
    COALESCE(NULLIF(s.value->>'topicFingerprint', ''), 'none'),
    public.newsletter_history_text_array(s.value->'topicTokens'),
    s.value->>'topicTheme',
    s.value->>'topicKey',
    s.value->>'anecdoteKey',
    s.value->>'statKey',
    s.value->>'copyVariant',
    s.value->>'openingFingerprint',
    COALESCE((s.value->>'timeSensitive')::boolean, false),
    s.value->>'summary',
    s.value->>'rationale'
  FROM jsonb_array_elements(hist->'sections') WITH ORDINALITY AS s(value, idx)
  ON CONFLICT (newsletter_draft_id, section_index) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_newsletter_content_history() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS newsletter_drafts_sync_content_history ON public.newsletter_drafts;
CREATE TRIGGER newsletter_drafts_sync_content_history
AFTER INSERT OR UPDATE OF sources, status, sent_at, delivery_state ON public.newsletter_drafts
FOR EACH ROW
EXECUTE FUNCTION public.sync_newsletter_content_history();
