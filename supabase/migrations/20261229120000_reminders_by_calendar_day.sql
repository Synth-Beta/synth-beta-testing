-- Show reminders go by the calendar day, not by hours.
--
-- The job runs once a day at 15:00 UTC (10 or 11 AM Eastern) and counted 24-hour blocks:
--   * "How was the show?" needed 24 to 48 hours, so a Monday 8 PM show was asked about on
--     Wednesday morning, with the words "last night".
--   * A show with no listed time is stored as midnight, so a Thursday show said
--     "is tomorrow!" on Tuesday, and "in 1 week" 8 days before.
-- Now: 7 days before, the day before, and the morning after. Who gets them, the other wording,
-- the job's schedule and the once-only check are unchanged.
--
-- Based on 20261130120000_day_after_review_ask_interested.sql, the live version.
-- Safe to run twice. ROLLBACK: run that file again.
--
-- Run this in the Supabase SQL Editor.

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
  -- event_date is the venue's wall clock stored as Eastern (packages/synth-shared/src/showDate.ts),
  -- so its Eastern date is the day on the ticket, and midnight means "no time listed".
  v_today            DATE := (now() AT TIME ZONE 'America/New_York')::date;
  v_show_day         DATE;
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
      AND e.event_date <= (now() + interval '9 days');

    CONTINUE WHEN event_record IS NULL;

    v_show_day := (event_record.event_date AT TIME ZONE 'America/New_York')::date;

    IF    v_show_day = v_today + 7 THEN v_reminder_type := 'event_reminder_1_week';
    ELSIF v_show_day = v_today + 1 THEN v_reminder_type := 'event_reminder_1_day';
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
      AND e.event_date >= (now() - interval '4 days')
      AND e.event_date <  now();

    CONTINUE WHEN event_record IS NULL;

    -- Yesterday's shows. Two days ago is a catch-up for a missed run; the sent-check stops repeats.
    v_show_day := (event_record.event_date AT TIME ZONE 'America/New_York')::date;
    CONTINUE WHEN v_show_day NOT IN (v_today - 1, v_today - 2);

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
        ELSE 'If you made it to ' || event_record.venue_name ||
          CASE WHEN v_show_day = v_today - 1 THEN ' last night' ELSE '' END || ', rate the show so your friends know.'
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
