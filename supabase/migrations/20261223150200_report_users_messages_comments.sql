-- Makes reports about people, chat messages and comments save. Today they always fail, because the
-- apps file them as 'artist' or 'review' and the check below rejects the id.
-- Works with the app versions people already have: the type is corrected here on the way in.
begin;

alter table public.moderation_flags drop constraint moderation_flags_content_type_check;
alter table public.moderation_flags add constraint moderation_flags_content_type_check
  check (content_type = any (array['event', 'review', 'artist', 'venue', 'user', 'message', 'comment']));

-- Security definer: someone who has just blocked a person can still report them.
create or replace function public.validate_moderation_flag_content() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare
  v_found boolean;
begin
  if new.content_type = 'artist' and not exists (select 1 from public.artists where id = new.content_id)
     and exists (select 1 from public.users where user_id = new.content_id) then
    new.content_type := 'user';
  elsif new.content_type = 'review' and not exists (select 1 from public.reviews where id = new.content_id) then
    if exists (select 1 from public.messages where id = new.content_id) then
      new.content_type := 'message';
    elsif exists (select 1 from public.comments where id = new.content_id) then
      new.content_type := 'comment';
    end if;
  end if;

  -- An admin can still close a report after the content itself was deleted.
  if tg_op = 'UPDATE' and new.content_type = old.content_type and new.content_id = old.content_id then
    return new;
  end if;

  v_found := case new.content_type
    when 'event' then exists (select 1 from public.events where id = new.content_id)
    when 'review' then exists (select 1 from public.reviews where id = new.content_id)
    when 'artist' then exists (select 1 from public.artists where id = new.content_id)
    when 'venue' then exists (select 1 from public.venues where id = new.content_id)
    when 'user' then exists (select 1 from public.users where user_id = new.content_id)
    when 'message' then exists (select 1 from public.messages where id = new.content_id)
    when 'comment' then exists (select 1 from public.comments where id = new.content_id)
    else false
  end;
  if not v_found then
    raise exception '% with id % does not exist', initcap(new.content_type), new.content_id;
  end if;
  return new;
end;
$$;
revoke all on function public.validate_moderation_flag_content() from public, anon, authenticated;

commit;
