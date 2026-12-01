-- Rollback for 20261201130000_review_counts_single_trigger.sql.
-- Restores the four triggers as they were on 2026-12-01 (brings back the 2x counting).
-- Counts are not restored; the recount values are the correct ones.

begin;
drop trigger if exists update_review_counts_insert on public.engagements;
drop trigger if exists update_review_counts_delete on public.engagements;

create trigger update_review_likes_count_insert  after insert on public.engagements for each row execute function public.update_review_counts();
create trigger update_review_likes_count_delete  after delete on public.engagements for each row execute function public.update_review_counts();
create trigger update_review_shares_count_insert after insert on public.engagements for each row execute function public.update_review_counts();
create trigger update_review_shares_count_delete after delete on public.engagements for each row execute function public.update_review_counts();
commit;
