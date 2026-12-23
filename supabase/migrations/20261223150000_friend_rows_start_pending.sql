-- Closes a privacy hole: a signed-in user could make themselves anyone's accepted friend
-- by writing to user_relationships directly, then read that person's friends-only reviews.
-- Friend changes still work: accept/decline/cancel/unfriend/request all run in SECURITY DEFINER
-- functions, and share links insert 'pending' rows, which stays allowed.
begin;

drop policy if exists "Users can update their own relationships" on public.user_relationships;

drop policy if exists friend_rows_start_pending on public.user_relationships;
create policy friend_rows_start_pending on public.user_relationships
  as restrictive for insert to anon, authenticated
  with check (relationship_type <> 'friend' or status = 'pending');

commit;

-- ROLLBACK:
-- drop policy friend_rows_start_pending on public.user_relationships;
-- create policy "Users can update their own relationships" on public.user_relationships for update to public
--   using ((select auth.uid()) = user_id or (select auth.uid()) = related_user_id)
--   with check ((select auth.uid()) = user_id or (select auth.uid()) = related_user_id);
