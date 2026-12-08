-- Bucket list reorder never saved.
--
-- Users can add, read and remove bucket list rows, but no RLS policy allows UPDATE. The app's
-- reorder writes rank_order with an UPDATE; RLS turned it into a silent no-op (HTTP 200, 0 rows),
-- so the new order showed on screen and was gone on the next load.
-- Checked 2026-12-08 as the test account: insert 201, update 200 with 0 rows changed.
--
-- Fix: let a signed-in user update their own rows only.
-- Run in the Supabase SQL editor. Safe to re-run.
-- ROLLBACK: DROP POLICY IF EXISTS "Users can update own bucket list" ON public.bucket_list;

DROP POLICY IF EXISTS "Users can update own bucket list" ON public.bucket_list;
CREATE POLICY "Users can update own bucket list"
  ON public.bucket_list
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

GRANT UPDATE ON public.bucket_list TO authenticated;
