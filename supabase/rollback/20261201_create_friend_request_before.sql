-- Rollback for 20261201120000_friend_request_single_notification.sql:
-- the live create_friend_request as of 2026-12-01 (exported with pg_get_functiondef).
-- Note: restoring this brings back the duplicate notification + double push.

CREATE OR REPLACE FUNCTION public.create_friend_request(receiver_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  relationship_id uuid;
  sender_user_id uuid;
  sender_name text;
  receiver_name text;
  reverse_request_exists boolean := false;
BEGIN
  sender_user_id := auth.uid();

  IF sender_user_id IS NULL THEN
    RAISE EXCEPTION 'User must be authenticated';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext(sender_user_id::text || receiver_user_id::text || 'friend')
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.users WHERE user_id = receiver_user_id
  ) THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE user_id = sender_user_id
      AND related_user_id = receiver_user_id
      AND relationship_type = 'friend'
      AND status IN ('pending', 'cancelled')
  ) THEN
    IF EXISTS (
      SELECT 1 FROM public.user_relationships
      WHERE user_id = sender_user_id
        AND related_user_id = receiver_user_id
        AND relationship_type = 'friend'
        AND status = 'cancelled'
    ) THEN
      DELETE FROM public.user_relationships
      WHERE user_id = sender_user_id
        AND related_user_id = receiver_user_id
        AND relationship_type = 'friend'
        AND status = 'cancelled';
    ELSE
      RAISE EXCEPTION 'Friend request already sent';
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE user_id = receiver_user_id
      AND related_user_id = sender_user_id
      AND relationship_type = 'friend'
      AND status = 'pending'
  ) INTO reverse_request_exists;

  IF reverse_request_exists THEN
    UPDATE public.user_relationships
    SET status = 'accepted',
        updated_at = now()
    WHERE user_id = receiver_user_id
      AND related_user_id = sender_user_id
      AND relationship_type = 'friend'
      AND status = 'pending';

    INSERT INTO public.user_relationships (
      user_id, related_user_id, relationship_type, status, created_at, updated_at
    )
    SELECT sender_user_id, receiver_user_id, 'friend', 'accepted', now(), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_relationships
      WHERE user_id = sender_user_id
        AND related_user_id = receiver_user_id
        AND relationship_type = 'friend'
    )
    RETURNING id INTO relationship_id;

    SELECT name INTO sender_name FROM public.users WHERE user_id = sender_user_id;
    SELECT name INTO receiver_name FROM public.users WHERE user_id = receiver_user_id;

    INSERT INTO public.notifications (user_id, type, title, message, data, actor_user_id)
    VALUES (
      sender_user_id,
      'friend_accepted',
      'Friend Request Accepted!',
      COALESCE(receiver_name, 'Someone') || ' accepted your friend request!',
      jsonb_build_object('friend_id', receiver_user_id),
      receiver_user_id
    )
    ON CONFLICT DO NOTHING;

    RETURN relationship_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE user_id = sender_user_id
      AND related_user_id = receiver_user_id
      AND relationship_type = 'friend'
      AND status = 'accepted'
  ) OR EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE user_id = receiver_user_id
      AND related_user_id = sender_user_id
      AND relationship_type = 'friend'
      AND status = 'accepted'
  ) THEN
    RAISE EXCEPTION 'Already friends';
  END IF;

  INSERT INTO public.user_relationships (
    user_id, related_user_id, relationship_type, status, created_at, updated_at
  )
  VALUES (sender_user_id, receiver_user_id, 'friend', 'pending', now(), now())
  RETURNING id INTO relationship_id;

  SELECT name INTO sender_name FROM public.users WHERE user_id = sender_user_id;
  SELECT name INTO receiver_name FROM public.users WHERE user_id = receiver_user_id;

  INSERT INTO public.notifications (user_id, type, title, message, data, actor_user_id)
  VALUES (
    receiver_user_id,
    'friend_request',
    'New Friend Request',
    COALESCE(sender_name, 'Someone') || ' wants to connect with you!',
    jsonb_build_object(
      'sender_id', sender_user_id,
      'request_id', relationship_id,
      'sender_name', sender_name
    ),
    sender_user_id
  );

  RETURN relationship_id;
END;
$function$;
