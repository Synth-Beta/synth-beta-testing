-- OWNER MUST RUN THIS. Safe to run again.
--
-- 1. "X has a new event" named the wrong day for evening shows. The date was written in the
--    server's time (UTC), where an 8 PM show is already the next day. Use the ticket's day:
--    show times are stored as Eastern wall clock (packages/synth-shared/src/showDate.ts).
-- 2. In a group chat, a message from someone you blocked took over your one unread notification
--    for that chat, and the blocking rules then hid it, with everyone else's messages. A blocked
--    person's message now leaves your notification alone. Needs 20261223150100_user_blocking.sql:
--    without it this part is skipped, so run this file again after that one.
--
-- Edits single lines in place, so nothing else in the live functions can change. Stops without
-- changing anything if a function is not the expected one.
do $$
declare
  v_edit record;
  v_sql text;
begin
  for v_edit in
    select * from (values
      ('public.notify_artist_followers_new_event()', 1,
       'to_char(NEW.event_date, ''Mon DD, YYYY'')',
       'to_char(NEW.event_date AT TIME ZONE ''America/New_York'', ''Mon DD, YYYY'')'),
      ('public.notify_venue_followers_new_event()', 1,
       'to_char(NEW.event_date, ''Mon DD, YYYY'')',
       'to_char(NEW.event_date AT TIME ZONE ''America/New_York'', ''Mon DD, YYYY'')'),
      ('public.notify_bucket_list_new_event()', 2,
       'to_char(NEW.event_date, ''Mon DD, YYYY'')',
       'to_char(NEW.event_date AT TIME ZONE ''America/New_York'', ''Mon DD, YYYY'')'),
      ('public.notify_chat_message_v2()', 1,
       'AND cp.user_id <> NEW.sender_id',
       'AND cp.user_id <> NEW.sender_id AND NOT public.is_blocked_pair(cp.user_id, NEW.sender_id)')
    ) as t(fn, times, old_text, new_text)
  loop
    if v_edit.fn = 'public.notify_chat_message_v2()'
       and to_regprocedure('public.is_blocked_pair(uuid, uuid)') is null then
      raise notice 'Blocking is not installed yet: group chat part skipped. Run this file again after it.';
      continue;
    end if;
    v_sql := pg_get_functiondef(v_edit.fn::regprocedure);
    if position(v_edit.new_text in v_sql) > 0 then
      continue;
    end if;
    if (length(v_sql) - length(replace(v_sql, v_edit.old_text, ''))) / length(v_edit.old_text) <> v_edit.times then
      raise exception '% is not the expected version; nothing was changed', v_edit.fn;
    end if;
    execute replace(v_sql, v_edit.old_text, v_edit.new_text);
  end loop;
end $$;
