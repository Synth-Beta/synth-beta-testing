-- Comments and likes on a review can be read and added only by people who can see that review.
-- The lookups below run as the caller, so the reviews rules (public, friends, blocking, drafts)
-- decide, and there is one place to change them. Before this, anyone could read all of them.
-- Run after 20261223150100_user_blocking.sql.
begin;

drop policy if exists follows_review_read on public.comments;
create policy follows_review_read on public.comments as restrictive for select to public
  using (not exists (
    select 1 from public.entities e
    where e.id = comments.entity_id and e.entity_type = 'review'
      and not exists (select 1 from public.reviews r where r.id = e.entity_uuid)));

drop policy if exists follows_review_add on public.comments;
create policy follows_review_add on public.comments as restrictive for insert to public
  with check (not exists (
    select 1 from public.entities e
    where e.id = comments.entity_id and e.entity_type = 'review'
      and not exists (select 1 from public.reviews r where r.id = e.entity_uuid)));

-- Likes are on a review or on a comment under it.
drop policy if exists follows_review_read on public.engagements;
create policy follows_review_read on public.engagements as restrictive for select to public
  using (not exists (
    select 1 from public.entities e
    where e.id = engagements.entity_id
      and ((e.entity_type = 'review' and not exists (select 1 from public.reviews r where r.id = e.entity_uuid))
        or (e.entity_type = 'comment' and not exists (select 1 from public.comments c where c.id = e.entity_uuid)))));

drop policy if exists follows_review_add on public.engagements;
create policy follows_review_add on public.engagements as restrictive for insert to public
  with check (not exists (
    select 1 from public.entities e
    where e.id = engagements.entity_id
      and ((e.entity_type = 'review' and not exists (select 1 from public.reviews r where r.id = e.entity_uuid))
        or (e.entity_type = 'comment' and not exists (select 1 from public.comments c where c.id = e.entity_uuid)))));

-- Returned like and comment counts for any review id. Same logic, now run as the caller.
alter function public.get_review_engagement(uuid, uuid) security invoker;

commit;

-- ROLLBACK:
-- drop policy follows_review_read on public.comments;    drop policy follows_review_add on public.comments;
-- drop policy follows_review_read on public.engagements; drop policy follows_review_add on public.engagements;
-- alter function public.get_review_engagement(uuid, uuid) security definer;
