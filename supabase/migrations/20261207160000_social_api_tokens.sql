-- Admin social analytics: keep the Instagram token alive.
--
-- Instagram long-lived tokens expire 60 days after they are issued unless refreshed. The
-- token in the INSTAGRAM_ACCESS_TOKEN secret was never refreshed, so it expired and every
-- Instagram call from the instagram-analytics Edge Function has failed with HTTP 400 since
-- 2026-08-16.
--
-- The function now refreshes the token every 7 days and keeps the newest one here.
-- seed_hash is a SHA-256 of the secret the row was refreshed from: when someone puts a new
-- token in the secret, the hash no longer matches and the function starts over from it.
--
-- Service role only (the Edge Function). No policies: anon and signed-in users can't read it.
-- Run in the Supabase SQL editor. Safe to re-run.
-- ROLLBACK: DROP TABLE IF EXISTS public.social_api_tokens;

CREATE TABLE IF NOT EXISTS public.social_api_tokens (
  platform     text PRIMARY KEY,
  token        text NOT NULL,
  seed_hash    text NOT NULL,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.social_api_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.social_api_tokens FROM anon, authenticated;
