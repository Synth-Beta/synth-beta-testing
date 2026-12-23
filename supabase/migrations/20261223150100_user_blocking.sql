-- Makes blocking work. Rule: a block hides each person from the other, both ways.
-- Also stops users from giving themselves moderation access (section 6).
-- Run 20261223150000_friend_rows_start_pending.sql first. No existing user data is changed by running this.
begin;

-- 1. The missing table. Clients read their own blocks and write only through the functions below.
create table public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_user_id uuid not null references public.users(user_id) on delete cascade,
  blocked_user_id uuid not null references public.users(user_id) on delete cascade,
  block_reason text,
  created_at timestamptz not null default now(),
  unique (blocker_user_id, blocked_user_id),
  check (blocker_user_id <> blocked_user_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_user_id);
alter table public.user_blocks enable row level security;
create policy user_blocks_select_own on public.user_blocks
  for select to authenticated using (blocker_user_id = (select auth.uid()));
revoke all on public.user_blocks from anon, authenticated;
grant select on public.user_blocks to authenticated;

-- 2. Helpers.
create function public.is_blocked_pair(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_user_id = p_a and blocked_user_id = p_b)
       or (blocker_user_id = p_b and blocked_user_id = p_a)
  );
$$;
revoke all on function public.is_blocked_pair(uuid, uuid) from public, anon, authenticated;

-- Everyone hidden from the caller. Admins see everyone so they can moderate.
create function public.my_hidden_user_ids() returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select case
    when exists (select 1 from public.users where user_id = auth.uid() and account_type = 'admin') then '{}'::uuid[]
    else coalesce((
      select array_agg(case when blocker_user_id = auth.uid() then blocked_user_id else blocker_user_id end)
      from public.user_blocks where auth.uid() in (blocker_user_id, blocked_user_id)
    ), '{}'::uuid[])
  end;
$$;
revoke all on function public.my_hidden_user_ids() from public, anon;
grant execute on function public.my_hidden_user_ids() to authenticated;

create function public.my_hidden_chat_ids() returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from public.chats c
  join public.chat_participants me on me.chat_id = c.id and me.user_id = auth.uid()
  join public.chat_participants other on other.chat_id = c.id and other.user_id = any (public.my_hidden_user_ids())
  where not c.is_group_chat;
$$;
revoke all on function public.my_hidden_chat_ids() from public, anon;
grant execute on function public.my_hidden_chat_ids() to authenticated;

-- 3. Block and unblock.
create or replace function public.block_user(p_blocked_user_id uuid, p_block_reason text default null) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then raise exception 'User must be authenticated'; end if;
  if v_me = p_blocked_user_id then raise exception 'You cannot block yourself'; end if;

  -- Same lock as create_friend_request, so a request or accept cannot slip in during a block.
  perform pg_advisory_xact_lock(hashtext(
    least(v_me, p_blocked_user_id)::text || greatest(v_me, p_blocked_user_id)::text || 'friend'));

  insert into public.user_blocks (blocker_user_id, blocked_user_id, block_reason)
  values (v_me, p_blocked_user_id, p_block_reason)
  on conflict (blocker_user_id, blocked_user_id)
  do update set block_reason = coalesce(excluded.block_reason, user_blocks.block_reason)
  returning id into v_id;

  delete from public.user_relationships
  where (user_id = v_me and related_user_id = p_blocked_user_id)
     or (user_id = p_blocked_user_id and related_user_id = v_me);

  return v_id;
end;
$$;

create or replace function public.unblock_user(p_blocked_user_id uuid) returns void
language sql security definer set search_path to 'public' as $$
  delete from public.user_blocks
  where blocker_user_id = auth.uid() and blocked_user_id = p_blocked_user_id;
$$;

-- Answers only for the caller, so nobody can find out who else has blocked whom.
create or replace function public.is_user_blocked(p_user_id uuid, p_by_user_id uuid default null) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.user_blocks
    where blocker_user_id = auth.uid() and blocked_user_id = p_user_id
      and (p_by_user_id is null or p_by_user_id = auth.uid())
  );
$$;

create or replace function public.get_blocked_users()
returns table(block_id uuid, blocked_user_id uuid, blocked_user_name text, blocked_user_avatar_url text, block_reason text, blocked_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select b.id, b.blocked_user_id, u.name, u.avatar_url, b.block_reason, b.created_at
  from public.user_blocks b join public.users u on u.user_id = b.blocked_user_id
  where b.blocker_user_id = auth.uid()
  order by b.created_at desc;
$$;

revoke all on function public.block_user(uuid, text), public.unblock_user(uuid),
  public.is_user_blocked(uuid, uuid), public.get_blocked_users() from public, anon;
grant execute on function public.block_user(uuid, text), public.unblock_user(uuid),
  public.is_user_blocked(uuid, uuid), public.get_blocked_users() to authenticated;

-- 4. Reading: hide each person's rows from the other. The subselect runs once per query, not per row.
create policy hide_blocked on public.users as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.reviews as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.comments as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.engagements as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.user_event_relationships as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.artist_follows as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.user_relationships as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true
     and (related_user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.notifications as restrictive for select to authenticated
  using ((actor_user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true);
create policy hide_blocked on public.messages as restrictive for select to authenticated
  using ((sender_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true
     and (chat_id = any ((select public.my_hidden_chat_ids())::uuid[])) is not true);
create policy hide_blocked on public.chat_participants as restrictive for select to authenticated
  using ((user_id = any ((select public.my_hidden_user_ids())::uuid[])) is not true
     and (chat_id = any ((select public.my_hidden_chat_ids())::uuid[])) is not true);
create policy hide_blocked on public.chats as restrictive for select to authenticated
  using ((id = any ((select public.my_hidden_chat_ids())::uuid[])) is not true);

-- These functions skipped the row rules above. Same logic, now run as the caller.
alter function public.get_first_degree_connections(uuid) security invoker;
alter function public.get_second_degree_connections(uuid) security invoker;
alter function public.get_third_degree_connections(uuid) security invoker;
alter function public.get_chat_sender_profiles(uuid, uuid[]) security invoker;

-- 5. Contact: enforced on the tables, so every current and future function is covered.
create function public.guard_blocked_relationship() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  perform pg_advisory_xact_lock(hashtext(
    least(new.user_id, new.related_user_id)::text || greatest(new.user_id, new.related_user_id)::text || 'friend'));
  if public.is_blocked_pair(new.user_id, new.related_user_id) then
    raise exception 'This person is not available';
  end if;
  return new;
end;
$$;
create trigger guard_blocked_relationship before insert or update on public.user_relationships
  for each row execute function public.guard_blocked_relationship();

create function public.guard_blocked_message() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (
    select 1 from public.chats c
    join public.chat_participants p on p.chat_id = c.id and p.user_id <> new.sender_id
    where c.id = new.chat_id and not c.is_group_chat
      and public.is_blocked_pair(new.sender_id, p.user_id)
  ) then
    raise exception 'This person is not available';
  end if;
  return new;
end;
$$;
create trigger guard_blocked_message before insert on public.messages
  for each row execute function public.guard_blocked_message();

-- No new direct chat between the pair, and nobody can add a person they are blocked with to a group.
-- Joining a public room yourself is still allowed.
create function public.guard_blocked_participant() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.is_blocked_pair(auth.uid(), new.user_id) or exists (
    select 1 from public.chats c
    join public.chat_participants p on p.chat_id = c.id and p.user_id <> new.user_id
    where c.id = new.chat_id and not c.is_group_chat
      and public.is_blocked_pair(new.user_id, p.user_id)
  ) then
    raise exception 'This person is not available';
  end if;
  return new;
end;
$$;
create trigger guard_blocked_participant before insert on public.chat_participants
  for each row execute function public.guard_blocked_participant();

-- No in-app, push or email notification from one to the other.
create function public.drop_blocked_notification() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.actor_user_id is not null and public.is_blocked_pair(new.user_id, new.actor_user_id) then
    return null;
  end if;
  return new;
end;
$$;
create trigger drop_blocked_notification before insert on public.notifications
  for each row execute function public.drop_blocked_notification();

revoke all on function public.guard_blocked_relationship(), public.guard_blocked_message(),
  public.guard_blocked_participant(), public.drop_blocked_notification() from public, anon, authenticated;

-- 6. Separate hole found while testing: any user could set permissions_metadata.is_admin on themselves
-- and read or edit every moderation report. Same guard as today plus that column.
CREATE OR REPLACE FUNCTION public.guard_users_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  FOREACH col IN ARRAY ARRAY['account_type', 'subscription_tier', 'verified', 'verification_level', 'business_info', 'permissions_metadata'] LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'Not allowed to change users.%', col USING ERRCODE = '42501';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

commit;

-- ROLLBACK (removes blocking again and deletes any blocks made since):
-- begin;
-- drop trigger guard_blocked_relationship on public.user_relationships;
-- drop trigger guard_blocked_message on public.messages;
-- drop trigger guard_blocked_participant on public.chat_participants;
-- drop trigger drop_blocked_notification on public.notifications;
-- drop policy hide_blocked on public.users;                    drop policy hide_blocked on public.reviews;
-- drop policy hide_blocked on public.comments;                 drop policy hide_blocked on public.engagements;
-- drop policy hide_blocked on public.user_event_relationships; drop policy hide_blocked on public.artist_follows;
-- drop policy hide_blocked on public.user_relationships;       drop policy hide_blocked on public.notifications;
-- drop policy hide_blocked on public.messages;                 drop policy hide_blocked on public.chat_participants;
-- drop policy hide_blocked on public.chats;
-- drop function public.guard_blocked_relationship(), public.guard_blocked_message(), public.guard_blocked_participant(),
--   public.drop_blocked_notification(), public.my_hidden_chat_ids(), public.my_hidden_user_ids(), public.is_blocked_pair(uuid, uuid);
-- alter function public.get_first_degree_connections(uuid) security definer;
-- alter function public.get_second_degree_connections(uuid) security definer;
-- alter function public.get_third_degree_connections(uuid) security definer;
-- alter function public.get_chat_sender_profiles(uuid, uuid[]) security definer;
-- drop table public.user_blocks;
-- commit;
