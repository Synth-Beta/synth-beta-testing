-- Group chats: when someone you blocked (or who blocked you) posted, their message took over your one
-- unread notification for that group. The blocking rules then hid the whole notification, including
-- the messages from everyone else, and later messages sent no push. Now their message leaves it alone.
-- Same function as live, plus the one line marked CHANGED. Safe to run again.
-- ROLLBACK: run the notify_chat_message_v2() in db-tests/live-schema.sql.

-- The new line needs the blocking rules. Without them every chat message would fail, so stop here.
DO $$
BEGIN
  IF to_regprocedure('public.is_blocked_pair(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'Run 20261223150100_user_blocking.sql first. Nothing was changed.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.notify_chat_message_v2()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sender_name  text;
  v_is_group     boolean;
  v_chat_name    text;
  v_entity_type  text;
  v_preview      text;
  v_title        text;
  v_existing_id  uuid;
  v_count        integer;
  r              RECORD;
BEGIN
  -- Bot / system messages never notify.
  IF NEW.author_type IS NOT NULL AND NEW.author_type <> 'human' THEN
    RETURN NEW;
  END IF;
  IF NEW.message_type = 'system' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(
           NULLIF(TRIM(u.name), ''),
           NULLIF('@' || TRIM(u.username), '@'),
           'Someone'
         )
    INTO v_sender_name
  FROM public.users u
  WHERE u.user_id = NEW.sender_id;

  SELECT c.is_group_chat, c.chat_name, c.entity_type
    INTO v_is_group, v_chat_name, v_entity_type
  FROM public.chats c
  WHERE c.id = NEW.chat_id;

  -- Content is encrypted; describe the message instead of quoting it.
  v_preview := CASE NEW.message_type
                 WHEN 'image'        THEN 'Sent a photo'
                 WHEN 'event_share'  THEN 'Shared an event'
                 WHEN 'review_share' THEN 'Shared a review'
                 ELSE 'Sent you a message'
               END;

  v_title := CASE
               WHEN COALESCE(v_is_group, false) AND COALESCE(TRIM(v_chat_name), '') <> ''
                 THEN v_sender_name || ' in ' || v_chat_name
               ELSE v_sender_name
             END;

  FOR r IN
    SELECT cp.user_id
    FROM public.chat_participants cp
    LEFT JOIN public.user_settings_preferences usp ON usp.user_id = cp.user_id
    WHERE cp.chat_id = NEW.chat_id
      AND cp.user_id <> NEW.sender_id
      -- CHANGED: nothing from someone this recipient has blocked, or who blocked them.
      AND NOT public.is_blocked_pair(cp.user_id, NEW.sender_id)
      -- Per-chat mute beats everything else.
      AND COALESCE(cp.notifications_muted, false) = false
      -- Global chat switch (missing settings row = default on).
      AND COALESCE(usp.enable_chat_notifications, true) = true
      -- Entity rooms are opt-in; direct/ordinary group chats are not affected.
      AND (
        v_entity_type IS NULL
        OR COALESCE(usp.enable_entity_chat_notifications, false) = true
      )
  LOOP
    -- Coalesce: reuse this recipient's existing unread notification for THIS chat.
    SELECT n.id,
           COALESCE((n.data ->> 'unread_count')::int, 1)
      INTO v_existing_id, v_count
    FROM public.notifications n
    WHERE n.user_id = r.user_id
      AND n.type = 'chat_message'
      AND n.is_read = false
      AND (n.data ->> 'chat_id') = NEW.chat_id::text
    ORDER BY n.created_at DESC
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      -- UPDATE, never INSERT: the push webhook is INSERT-triggered, so this
      -- grows the bell entry without pinging the phone a second time.
      UPDATE public.notifications
      SET title         = v_title,
          message       = (v_count + 1)::text || ' new messages',
          data          = COALESCE(data, '{}'::jsonb)
                            || jsonb_build_object(
                                 'chat_id',      NEW.chat_id::text,
                                 'message_id',   NEW.id::text,
                                 'unread_count', v_count + 1
                               ),
          created_at    = now(),
          actor_user_id = NEW.sender_id
      WHERE id = v_existing_id;
    ELSE
      INSERT INTO public.notifications (user_id, type, title, message, data, actor_user_id)
      VALUES (
        r.user_id,
        'chat_message',
        v_title,
        v_preview,
        jsonb_build_object(
          'chat_id',       NEW.chat_id::text,
          'message_id',    NEW.id::text,
          'actor_user_id', NEW.sender_id::text,
          'unread_count',  1,
          'entity_type',   v_entity_type
        ),
        NEW.sender_id
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;
