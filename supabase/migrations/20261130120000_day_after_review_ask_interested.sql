-- Day-after review ask now also reaches Interested/maybe users, with "did you go?" wording.
-- Why: "How was the show?" is the most-opened notification (7 of the last 8 read), but it was
-- gated to Going on 2026-09-06, and only 11 RSVPs ever were Going vs 250 Interested, so it
-- almost never fired. Going users keep the exact old copy. Tapping either opens the review
-- composer (notificationNavigation.ts routes on type, not copy).
--
-- Based on the live definition in 20261017120000_drop_3_day_event_reminder.sql. Only the
-- day-after loop changes. No schema/cron change; CREATE OR REPLACE keeps existing grants.
--
-- ROLLBACK: re-apply 20261017120000_drop_3_day_event_reminder.sql
--
-- Run this in the Supabase SQL editor (one statement).

CREATE OR REPLACE FUNCTION public.send_event_reminders()
RETURNS TABLE(notifications_sent integer, reminders_sent jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  notification_count INTEGER := 0;
  reminder_summary   JSONB := '[]'::JSONB;
  interest_record    RECORD;
  event_record       RECORD;
  notification_id    UUID;
  v_reminder_type    TEXT;
  days_until_event   INTEGER;
BEGIN
  -- Upcoming reminders: 1 week + 1 day (3-day reminder removed 2026-10-17: too much)
  FOR interest_record IN
    SELECT uer.user_id, uer.event_id
    FROM public.user_event_relationships uer
    WHERE uer.relationship_type IN ('interested', 'going', 'maybe')
  LOOP
    SELECT e.id, e.title,
      COALESCE((SELECT v.name FROM public.venues v WHERE v.id = e.venue_id),
               e.venue_city || ', ' || e.venue_state, 'Unknown Venue') AS venue_name,
      e.event_date, e.artist_id, e.venue_id,
      COALESCE((SELECT a.name FROM public.artists a WHERE a.id = e.artist_id), '') AS artist_name
    INTO event_record
    FROM public.events e
    WHERE e.id = interest_record.event_id
      AND e.event_date >= now()
      AND e.event_date <= (now() + interval '8 days');

    CONTINUE WHEN event_record IS NULL;

    days_until_event := EXTRACT(EPOCH FROM (event_record.event_date - now())) / 86400;

    IF    days_until_event >= 7 AND days_until_event < 8 THEN v_reminder_type := 'event_reminder_1_week';
    ELSIF days_until_event >= 1 AND days_until_event < 2 THEN v_reminder_type := 'event_reminder_1_day';
    ELSE  CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.event_reminders_sent ers
      WHERE ers.user_id = interest_record.user_id
        AND ers.event_id = interest_record.event_id
        AND ers.reminder_type = v_reminder_type
    ) THEN CONTINUE; END IF;

    INSERT INTO public.notifications (user_id, type, title, message, data)
    VALUES (
      interest_record.user_id, v_reminder_type,
      CASE v_reminder_type
        WHEN 'event_reminder_1_week' THEN 'Event in 1 Week! 🎵'
        WHEN 'event_reminder_1_day'  THEN 'Event Tomorrow! 🎵'
        ELSE 'Event Reminder'
      END,
      '"' || event_record.title || '" at ' || event_record.venue_name ||
      CASE v_reminder_type
        WHEN 'event_reminder_1_week' THEN ' is in 1 week!'
        WHEN 'event_reminder_1_day'  THEN ' is tomorrow!'
        ELSE ''
      END,
      jsonb_build_object(
        'event_id', event_record.id, 'event_title', event_record.title,
        'event_venue', event_record.venue_name, 'event_date', event_record.event_date,
        'event_artist', event_record.artist_name,
        'artist_id', event_record.artist_id, 'venue_id', event_record.venue_id,
        'reminder_type', v_reminder_type)
    )
    RETURNING id INTO notification_id;

    INSERT INTO public.event_reminders_sent (user_id, event_id, reminder_type, notification_id)
    VALUES (interest_record.user_id, event_record.id, v_reminder_type, notification_id);

    notification_count := notification_count + 1;
  END LOOP;

  -- Day-after review ask. Going: "How was the show?". Interested/maybe: "Did you catch it?".
  -- Going rows first, so a user with both rows gets the going copy (the sent-check dedupes).
  FOR interest_record IN
    SELECT uer.user_id, uer.event_id, uer.relationship_type
    FROM public.user_event_relationships uer
    WHERE uer.relationship_type IN ('going', 'interested', 'maybe')
    ORDER BY (uer.relationship_type = 'going') DESC
  LOOP
    SELECT e.id, e.title,
      COALESCE((SELECT v.name FROM public.venues v WHERE v.id = e.venue_id),
               e.venue_city || ', ' || e.venue_state, 'Unknown Venue') AS venue_name,
      e.event_date, e.artist_id, e.venue_id,
      COALESCE((SELECT a.name FROM public.artists a WHERE a.id = e.artist_id), '') AS artist_name
    INTO event_record
    FROM public.events e
    WHERE e.id = interest_record.event_id
      AND e.event_date >= (now() - interval '2 days')
      AND e.event_date <  (now() - interval '1 day');

    CONTINUE WHEN event_record IS NULL;

    v_reminder_type := 'event_reminder_day_after';

    IF EXISTS (
      SELECT 1 FROM public.event_reminders_sent ers
      WHERE ers.user_id = interest_record.user_id
        AND ers.event_id = interest_record.event_id
        AND ers.reminder_type = v_reminder_type
    ) THEN CONTINUE; END IF;

    IF EXISTS (
      SELECT 1 FROM public.reviews r
      WHERE r.user_id = interest_record.user_id
        AND r.event_id = interest_record.event_id
    ) THEN CONTINUE; END IF;

    INSERT INTO public.notifications (user_id, type, title, message, data)
    VALUES (
      interest_record.user_id, v_reminder_type,
      CASE WHEN interest_record.relationship_type = 'going'
        THEN 'How was the show? ⭐'
        ELSE 'Did you catch ' || COALESCE(NULLIF(event_record.artist_name, ''), event_record.title) || '? ⭐'
      END,
      CASE WHEN interest_record.relationship_type = 'going'
        THEN 'You said you were going to "' || event_record.title || '" at ' ||
          event_record.venue_name || '. How was it?'
        ELSE 'If you made it to ' || event_record.venue_name || ' last night, rate the show so your friends know.'
      END,
      jsonb_build_object(
        'event_id', event_record.id, 'event_title', event_record.title,
        'event_venue', event_record.venue_name, 'event_date', event_record.event_date,
        'event_artist', event_record.artist_name,
        'artist_id', event_record.artist_id, 'venue_id', event_record.venue_id,
        'reminder_type', v_reminder_type)
    )
    RETURNING id INTO notification_id;

    INSERT INTO public.event_reminders_sent (user_id, event_id, reminder_type, notification_id)
    VALUES (interest_record.user_id, event_record.id, v_reminder_type, notification_id);

    notification_count := notification_count + 1;
  END LOOP;

  RETURN QUERY SELECT notification_count, reminder_summary;
END;
$function$;
