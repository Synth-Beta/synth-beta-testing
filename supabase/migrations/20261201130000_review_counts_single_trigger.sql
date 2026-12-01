-- Review likes/shares were counted twice.
-- update_review_counts() handles both 'like' and 'share', but it was attached by
-- four triggers (update_review_likes_count_* and update_review_shares_count_*), so
-- every like/share ran it twice (+2) and every unlike ran it twice (-2).
-- Fix: one INSERT trigger + one DELETE trigger, then recount from real rows.
-- Rollback: supabase/rollback/20261201_review_counts_before.sql

begin;

drop trigger if exists update_review_likes_count_insert  on public.engagements;
drop trigger if exists update_review_likes_count_delete  on public.engagements;
drop trigger if exists update_review_shares_count_insert on public.engagements;
drop trigger if exists update_review_shares_count_delete on public.engagements;

create trigger update_review_counts_insert
  after insert on public.engagements
  for each row execute function public.update_review_counts();

create trigger update_review_counts_delete
  after delete on public.engagements
  for each row execute function public.update_review_counts();

-- Recount every review from the engagements that actually exist.
update public.reviews r
set likes_count  = coalesce(c.likes, 0),
    shares_count = coalesce(c.shares, 0)
from public.reviews r2
left join (
  select e.entity_uuid as review_id,
         count(*) filter (where g.engagement_type = 'like')  as likes,
         count(*) filter (where g.engagement_type = 'share') as shares
  from public.engagements g
  join public.entities e on e.id = g.entity_id and e.entity_type = 'review'
  group by e.entity_uuid
) c on c.review_id = r2.id
where r.id = r2.id
  and (r.likes_count  is distinct from coalesce(c.likes, 0)
    or r.shares_count is distinct from coalesce(c.shares, 0));
-- expect: UPDATE 34 (32 wrong likes + 2 wrong shares, as of 2026-12-01)

commit;

-- Verify (expect 2 rows: update_review_counts_delete, update_review_counts_insert):
--   select tgname from pg_trigger
--   where tgrelid = 'public.engagements'::regclass and tgfoid = 'public.update_review_counts'::regproc;
