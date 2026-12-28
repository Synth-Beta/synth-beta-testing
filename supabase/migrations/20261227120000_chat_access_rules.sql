-- Rules for who can join, change and delete chats, and makes muting a chat work.
-- Only members and people joining a public room can enter a chat, only a private group's admin can delete
-- it, and messages can only be posted as yourself. Tested in db-tests/core-rules.test.mjs.
-- Run in production on 2026-12-27. No existing rows are changed.
begin;

-- 1. Joining. You may add yourself only to a public room; private chats are joined through the functions below
--    or by being added by that group's admin.
create or replace function public.is_public_chat(p_chat_id uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.chats
    where id = p_chat_id and is_group_chat and (entity_type is not null or is_verified)
  );
$$;
revoke all on function public.is_public_chat(uuid) from public, anon;
grant execute on function public.is_public_chat(uuid) to authenticated, service_role;

drop policy if exists chat_participants_insert on public.chat_participants;
create policy chat_participants_insert on public.chat_participants for insert to authenticated
  with check (
    public.is_chat_admin(chat_id)
    or (user_id = (select auth.uid()) and not coalesce(is_admin, false) and public.is_public_chat(chat_id))
  );

-- 2. Your own membership row: only read position and notification settings can change.
drop policy if exists chat_participants_update on public.chat_participants;
create policy chat_participants_update on public.chat_participants for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke update on public.chat_participants from anon, authenticated;
grant update (last_read_at, notifications_enabled, notifications_muted) on public.chat_participants to authenticated;

-- 3. Chats are created only by the create_* / get_or_create_* functions. No app inserts them directly.
drop policy if exists chats_insert_policy on public.chats;

-- Members can rename a private chat and bump its activity time, nothing else. last_activity_at is needed by the
-- update_chat_last_activity trigger, which runs as the sender on every message.
revoke update on public.chats from anon, authenticated;
grant update (chat_name, updated_at, last_activity_at) on public.chats to authenticated;

create or replace function public.guard_public_chat_name() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.chat_name is distinct from old.chat_name
     and (old.entity_type is not null or old.is_verified) then
    raise exception 'Public rooms cannot be renamed' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_public_chat_name on public.chats;
create trigger guard_public_chat_name before update on public.chats
  for each row execute function public.guard_public_chat_name();

-- Only a private group's admin can delete it for everyone. Everyone else leaves (deletes their membership row).
drop policy if exists chats_delete_policy on public.chats;
create policy chats_delete_policy on public.chats for delete to authenticated
  using (is_group_chat and entity_type is null and not coalesce(is_verified, false)
         and group_admin_id = (select auth.uid()));

-- 4. Messages: post only as yourself. Bots and Scene Guides use the service role, which skips these rules.
drop policy if exists messages_insert_policy on public.messages;
create policy messages_insert_policy on public.messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and public.is_user_chat_participant(chat_id, (select auth.uid()))
    and author_type = 'human'
    and persona_id is null
    and message_type is distinct from 'system'
    and (metadata is null or (
      jsonb_typeof(metadata) = 'object'
      and not metadata ?| array['sender_display_name', 'author_type', 'persona_id', 'disclosure_label', 'heart_user_ids']
    ))
  );
-- No app edits messages; hearts go through toggle_message_heart(). Leaving this open allowed swapping in the
-- fields blocked above after sending.
drop policy if exists messages_update_policy on public.messages;

-- 5. Functions that trusted ids sent by the caller. Bodies are unchanged apart from the marked checks.
create or replace function public.add_user_to_verified_chat(p_chat_id uuid, p_user_id uuid)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
begin
  if auth.uid() is not null and p_user_id is distinct from auth.uid() then
    raise exception 'forbidden: cannot add another user to a chat' using errcode = '42501';
  end if;
  -- NEW: the name promised a verified chat, nothing checked it.
  if not public.is_public_chat(p_chat_id) then
    raise exception 'forbidden: not a public chat' using errcode = '42501';
  end if;

  insert into public.chat_participants (chat_id, user_id, joined_at)
  values (p_chat_id, p_user_id, now())
  on conflict (chat_id, user_id) do nothing;

  update public.chats set updated_at = now() where id = p_chat_id;
  return p_chat_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_direct_chat(user1_id uuid, user2_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  existing_chat_id uuid;
  new_chat_id uuid;
  user1_exists boolean;
  user2_exists boolean;
  restricted_blocks boolean;
BEGIN
  -- NEW: only one of the two people can open (or look up) their chat.
  IF auth.uid() IS NOT NULL AND (auth.uid() IN (create_direct_chat.user1_id, create_direct_chat.user2_id)) IS NOT TRUE THEN
    RAISE EXCEPTION 'forbidden: cannot open a chat between other users' USING ERRCODE = '42501';
  END IF;

  -- Validate that both users exist
  SELECT EXISTS(SELECT 1 FROM public.users WHERE user_id = create_direct_chat.user1_id) INTO user1_exists;
  SELECT EXISTS(SELECT 1 FROM public.users WHERE user_id = create_direct_chat.user2_id) INTO user2_exists;

  IF NOT user1_exists THEN
    RAISE EXCEPTION 'User % does not exist', create_direct_chat.user1_id;
  END IF;

  IF NOT user2_exists THEN
    RAISE EXCEPTION 'User % does not exist', create_direct_chat.user2_id;
  END IF;

  -- Prevent creating chat with yourself
  IF user1_id = user2_id THEN
    RAISE EXCEPTION 'Cannot create direct chat with yourself';
  END IF;

  -- Return the existing direct chat if one already exists (restriction applies only
  -- to NEW conversations, so pre-existing threads keep working).
  SELECT c.id INTO existing_chat_id
  FROM public.chats c
  WHERE c.is_group_chat = false
    AND EXISTS (SELECT 1 FROM public.chat_participants cp1 WHERE cp1.chat_id = c.id AND cp1.user_id = user1_id)
    AND EXISTS (SELECT 1 FROM public.chat_participants cp2 WHERE cp2.chat_id = c.id AND cp2.user_id = user2_id)
    AND (SELECT COUNT(*) FROM public.chat_participants cp WHERE cp.chat_id = c.id) = 2
  LIMIT 1;

  IF existing_chat_id IS NOT NULL THEN
    RETURN existing_chat_id;
  END IF;

  -- ── dm_restricted enforcement ──────────────────────────────────────────────
  -- If either party restricts DMs, the two must be accepted friends to start one.
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.user_id IN (create_direct_chat.user1_id, create_direct_chat.user2_id)
      AND u.dm_restricted = true
  ) INTO restricted_blocks;

  IF restricted_blocks THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_relationships ur
      WHERE ur.relationship_type = 'friend'
        AND ur.status = 'accepted'
        AND (
          (ur.user_id = user1_id AND ur.related_user_id = user2_id) OR
          (ur.user_id = user2_id AND ur.related_user_id = user1_id)
        )
    ) THEN
      -- 'dm_restricted' token kept in the message so the client can detect + show a
      -- friendly "this user only accepts messages from friends" state.
      RAISE EXCEPTION 'dm_restricted: recipient only accepts direct messages from friends';
    END IF;
  END IF;
  -- ───────────────────────────────────────────────────────────────────────────

  -- Create new direct chat
  INSERT INTO public.chats (chat_name, is_group_chat)
  VALUES ('Direct Chat', false)
  RETURNING id INTO new_chat_id;

  INSERT INTO public.chat_participants (chat_id, user_id, joined_at)
  VALUES (new_chat_id, user1_id, now()), (new_chat_id, user2_id, now())
  ON CONFLICT (chat_id, user_id) DO NOTHING;

  RETURN new_chat_id;
EXCEPTION
  WHEN OTHERS THEN
    -- Re-raise with context (this preserves the 'dm_restricted' token above).
    RAISE EXCEPTION 'Error creating direct chat: %', SQLERRM;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_group_chat(chat_name text, user_ids uuid[], admin_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  new_chat_id uuid;
  all_user_ids uuid[];
  participant_id uuid;
  invalid_user_id uuid;
BEGIN
  -- NEW: you can only create a group as yourself.
  IF auth.uid() IS NOT NULL AND admin_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'forbidden: cannot create a group as another user' USING ERRCODE = '42501';
  END IF;

  -- Ensure admin is included in user list
  all_user_ids := user_ids;
  IF NOT (admin_id = ANY(all_user_ids)) THEN
    all_user_ids := array_append(all_user_ids, admin_id);
  END IF;
  
  -- Validate all participants are regular users (not artists/venues)
  -- Allow 'user' and 'admin' account types, but not 'creator' or 'business'
  SELECT u.user_id INTO invalid_user_id
  FROM users u
  WHERE u.user_id = ANY(all_user_ids)
    AND u.account_type NOT IN ('user', 'admin')
  LIMIT 1;
  
  IF invalid_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'Group chats can only include regular users. Artists and venues cannot be added to group chats.';
  END IF;
  
  -- Create group chat (no users column - uses chat_participants table per migration 20260120000000)
  INSERT INTO public.chats (chat_name, is_group_chat, group_admin_id)
  VALUES (chat_name, true, admin_id)
  RETURNING id INTO new_chat_id;
  
  -- Insert all users into chat_participants (3NF compliant, single source of truth)
  FOREACH participant_id IN ARRAY all_user_ids
  LOOP
    INSERT INTO public.chat_participants (chat_id, user_id, is_admin, joined_at)
    VALUES (
      new_chat_id, 
      participant_id, 
      (participant_id = admin_id),  -- Set is_admin = true for admin_id
      now()
    )
    ON CONFLICT (chat_id, user_id) DO NOTHING;
  END LOOP;
  
  RETURN new_chat_id;
END;
$function$;

commit;

-- AFTER RUNNING: look for people who may already have used the first hole. A direct chat should never have more than
-- two members, so any row here needs a look:
--   select chat_id, count(*), array_agg(user_id order by joined_at), max(joined_at)
--   from public.chat_participants p join public.chats c on c.id = p.chat_id
--   where not c.is_group_chat group by chat_id having count(*) > 2;
--
-- ROLLBACK (reopens the holes and breaks muting again). Also re-run the old create_direct_chat, create_group_chat and
-- add_user_to_verified_chat bodies from db-tests/live-schema.sql.
-- begin;
-- drop trigger guard_public_chat_name on public.chats; drop function public.guard_public_chat_name();
-- grant update on public.chats, public.chat_participants to anon, authenticated;
-- create policy chats_insert_policy on public.chats for insert with check ((select auth.uid()) is not null);
-- drop policy chats_delete_policy on public.chats;
-- create policy chats_delete_policy on public.chats for delete using (is_user_chat_participant(id, (select auth.uid())));
-- drop policy chat_participants_insert on public.chat_participants;
-- create policy chat_participants_insert on public.chat_participants for insert
--   with check (user_id = (select auth.uid()) or is_chat_admin(chat_id));
-- drop policy messages_insert_policy on public.messages;
-- create policy messages_insert_policy on public.messages for insert
--   with check (sender_id = (select auth.uid()) and is_user_chat_participant(chat_id, (select auth.uid())));
-- create policy messages_update_policy on public.messages for update
--   using (sender_id = (select auth.uid())) with check (sender_id = (select auth.uid()));
-- drop function public.is_public_chat(uuid);
-- commit;
