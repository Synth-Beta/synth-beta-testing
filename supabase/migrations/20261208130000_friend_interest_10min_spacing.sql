-- Friend "interested in a show" notifications: never more than one every 10 minutes.
--
-- Reported 2026-12-08: three friend-interest notifications in two seconds.
-- merge_friend_event_interest() (20261026150000) is meant to fold one friend's shows into
-- one row, but two holes let bursts through:
--   1. Race: hearting 3 shows fast = 3 inserts running at the same moment. Each one looks for
--      an existing row, none is committed yet, so all 3 insert (FOR UPDATE can't lock a row
--      that doesn't exist).
--   2. Different friends are never merged, and the shared burst cap only queues after the
--      2nd notification in 10 minutes.
--
-- Changes (same function and trigger, re-created in full):
--   a. A per-recipient advisory lock, so a recipient's event_interest inserts run one at a time
--      and the merge sees the row the previous one just wrote.
--   b. Spacing: if the recipient got an event_interest notification in the last 10 minutes
--      (or has one already waiting), the new one goes to notification_queue 10 minutes after
--      the last one instead. The existing 15-minute cron (release_due_queued_notifications)
--      inserts it later, so it pushes then. Same-friend shows still merge into the unread row
--      (that sends no push), which is also how queued ones fold in when released.
--
-- Run in the Supabase SQL editor after 20261026150000_merge_friend_event_interest.sql. Safe to re-run.
-- ROLLBACK: re-run the function block of 20261026150000_merge_friend_event_interest.sql.
--
-- CHECK AFTER (rolls itself back; put two of your friends' user ids and your own in):
--   begin;
--   insert into notifications (user_id, type, title, message, data, actor_user_id) values
--     ('<me>', 'event_interest', 'Friend Interested in Event!', 'x', '{"event_id":"e1","event_title":"Show 1","user_name":"A","interested_user_id":"<friendA>"}', '<friendA>'),
--     ('<me>', 'event_interest', 'Friend Interested in Event!', 'x', '{"event_id":"e2","event_title":"Show 2","user_name":"A","interested_user_id":"<friendA>"}', '<friendA>'),
--     ('<me>', 'event_interest', 'Friend Interested in Event!', 'x', '{"event_id":"e3","event_title":"Show 3","user_name":"B","interested_user_id":"<friendB>"}', '<friendB>');
--   select count(*) from notifications where user_id = '<me>' and type = 'event_interest' and created_at > now() - interval '1 minute';  -- expect 1 (A, 2 shows)
--   select scheduled_for - now() from notification_queue where user_id = '<me>' and delivered_at is null and type = 'event_interest';     -- expect B, ~10 min
--   rollback;

CREATE OR REPLACE FUNCTION public.merge_friend_event_interest()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := COALESCE(NULLIF(NEW.data->>'user_name', ''), 'Your friend');
  v_title text := COALESCE(NEW.data->>'event_title', 'a show');
  v_venue text := NULLIF(NEW.data->>'event_venue', '');
  v_label text;
  v_existing public.notifications%ROWTYPE;
  v_events jsonb;
  v_count int;
  v_list text;
  v_last_sent timestamptz;
  v_last_queued timestamptz;
BEGIN
  IF NEW.type IS DISTINCT FROM 'event_interest' THEN
    RETURN NEW;
  END IF;

  -- CHANGED: one event_interest insert at a time per recipient (fixes the race).
  PERFORM pg_advisory_xact_lock(hashtextextended('event_interest:' || NEW.user_id::text, 0));

  v_label := CASE
    WHEN v_venue IS NULL OR position(lower(v_venue) IN lower(v_title)) > 0 THEN v_title
    ELSE v_title || ' at ' || v_venue
  END;

  SELECT * INTO v_existing
  FROM public.notifications n
  WHERE n.user_id = NEW.user_id
    AND n.type = 'event_interest'
    AND n.is_read IS NOT TRUE
    AND n.created_at > now() - interval '6 hours'
    AND (n.actor_user_id = NEW.actor_user_id
      OR n.data->>'interested_user_id' = NEW.data->>'interested_user_id')
  ORDER BY n.created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    NEW.message := v_name || ' is interested in "' || v_label || '"';
    NEW.data := COALESCE(NEW.data, '{}'::jsonb)
      || jsonb_build_object('events', jsonb_build_array(
           jsonb_build_object('event_id', NEW.data->>'event_id', 'label', v_label)));

    -- CHANGED: keep 10 minutes between this recipient's friend-interest notifications.
    SELECT max(created_at) INTO v_last_sent
    FROM public.notifications
    WHERE user_id = NEW.user_id AND type = 'event_interest'
      AND created_at > now() - interval '10 minutes';

    -- A row being released from the queue doesn't wait behind ones queued after it.
    IF NOT (NEW.data ? 'spaced') THEN
      SELECT max(scheduled_for) INTO v_last_queued
      FROM public.notification_queue
      WHERE user_id = NEW.user_id AND type = 'event_interest'
        AND delivered_at IS NULL AND scheduled_for > now()
        AND data ? 'spaced'; -- not the burst cap's next-day slots
    END IF;

    IF v_last_sent IS NOT NULL OR v_last_queued IS NOT NULL THEN
      INSERT INTO public.notification_queue
        (user_id, type, title, message, data, actor_user_id, scheduled_for)
      VALUES (
        NEW.user_id, NEW.type, NEW.title, NEW.message,
        NEW.data || jsonb_build_object('spaced', true),
        NEW.actor_user_id,
        greatest(COALESCE(v_last_sent, now()), COALESCE(v_last_queued, now())) + interval '10 minutes'
      );
      RETURN NULL; -- sent later by release_due_queued_notifications()
    END IF;

    RETURN NEW;
  END IF;

  -- rows created before 20261026150000 have no events array yet
  v_events := COALESCE(
    v_existing.data->'events',
    jsonb_build_array(jsonb_build_object(
      'event_id', v_existing.data->>'event_id',
      'label', COALESCE(v_existing.data->>'event_title', 'a show')))
  );

  -- same show again (un-heart / re-heart): nothing new to say
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_events) e
    WHERE e->>'event_id' = NEW.data->>'event_id'
  ) THEN
    RETURN NULL;
  END IF;

  v_events := v_events || jsonb_build_array(
    jsonb_build_object('event_id', NEW.data->>'event_id', 'label', v_label));
  v_count := jsonb_array_length(v_events);

  -- newest first, two names max
  SELECT string_agg(e->>'label', ', ' ORDER BY ord DESC)
  INTO v_list
  FROM (
    SELECT e, ord FROM jsonb_array_elements(v_events) WITH ORDINALITY AS t(e, ord)
    ORDER BY ord DESC
    LIMIT 2
  ) newest;

  UPDATE public.notifications
  SET title = 'Friend Interested in ' || v_count || ' Shows',
      message = v_name || ' is interested in ' || v_count || ' shows: ' || v_list
        || CASE WHEN v_count > 2 THEN ' and ' || (v_count - 2) || ' more' ELSE '' END,
      data = (v_existing.data - 'event_id')
        || jsonb_build_object('events', v_events, 'event_count', v_count),
      created_at = now()
  WHERE id = v_existing.id;

  RETURN NULL; -- merged; skip the new row (no extra push)
EXCEPTION WHEN others THEN
  -- never lose the notification over a merge bug
  RAISE WARNING 'merge_friend_event_interest failed: %', SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_merge_friend_event_interest ON public.notifications;
CREATE TRIGGER trg_merge_friend_event_interest
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.merge_friend_event_interest();
