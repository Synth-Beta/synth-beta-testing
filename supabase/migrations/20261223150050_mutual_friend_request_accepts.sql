-- Adding someone who has already sent you a request always failed: the function tried to store a
-- second accepted row, which unique_friendship_bidirectional forbids. Now it accepts their request.
-- ROLLBACK: run supabase/migrations/20261201120000_friend_request_single_notification.sql again.
CREATE OR REPLACE FUNCTION public.create_friend_request(receiver_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  relationship_id uuid;
  sender_user_id uuid := auth.uid();
  sender_name text;
  receiver_name text;
  reverse_request_id uuid;
BEGIN
  IF sender_user_id IS NULL THEN
    RAISE EXCEPTION 'User must be authenticated';
  END IF;
  IF receiver_user_id = sender_user_id THEN
    RAISE EXCEPTION 'Invalid request: you cannot friend yourself';
  END IF;

  -- Serialize both directions of this pair (same key either way round).
  PERFORM pg_advisory_xact_lock(
    hashtext(least(sender_user_id, receiver_user_id)::text || greatest(sender_user_id, receiver_user_id)::text || 'friend')
  );

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE user_id = receiver_user_id) THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  -- Already friends (either direction).
  IF EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE relationship_type = 'friend' AND status = 'accepted'
      AND ((user_id = sender_user_id AND related_user_id = receiver_user_id)
        OR (user_id = receiver_user_id AND related_user_id = sender_user_id))
  ) THEN
    RAISE EXCEPTION 'Already friends';
  END IF;

  -- Already pending from me.
  IF EXISTS (
    SELECT 1 FROM public.user_relationships
    WHERE user_id = sender_user_id AND related_user_id = receiver_user_id
      AND relationship_type = 'friend' AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Friend request already sent';
  END IF;

  -- They already sent me one: accept it instead of creating a second request.
  SELECT id INTO reverse_request_id
  FROM public.user_relationships
  WHERE user_id = receiver_user_id AND related_user_id = sender_user_id
    AND relationship_type = 'friend' AND status = 'pending'
  LIMIT 1;

  IF reverse_request_id IS NOT NULL THEN
    UPDATE public.user_relationships
    SET status = 'accepted', updated_at = now()
    WHERE id = reverse_request_id;

    -- One accepted row is the whole friendship (unique_friendship_bidirectional). Clear my old row.
    DELETE FROM public.user_relationships
    WHERE user_id = sender_user_id AND related_user_id = receiver_user_id
      AND relationship_type = 'friend' AND status IN ('cancelled', 'declined');

    -- Their request to me is resolved.
    DELETE FROM public.notifications
    WHERE user_id = sender_user_id AND type = 'friend_request'
      AND data->>'request_id' = reverse_request_id::text;

    SELECT name INTO sender_name FROM public.users WHERE user_id = sender_user_id;
    SELECT name INTO receiver_name FROM public.users WHERE user_id = receiver_user_id;

    INSERT INTO public.notifications (user_id, type, title, message, data, actor_user_id)
    VALUES
      (receiver_user_id, 'friend_accepted', 'You''re now friends!',
       'You and ' || COALESCE(sender_name, 'your new friend') || ' are now friends.',
       jsonb_build_object('friend_id', sender_user_id, 'friend_name', COALESCE(sender_name, 'Friend')),
       sender_user_id),
      (sender_user_id, 'friend_accepted', 'You''re now friends!',
       'You and ' || COALESCE(receiver_name, 'your new friend') || ' are now friends.',
       jsonb_build_object('friend_id', receiver_user_id, 'friend_name', COALESCE(receiver_name, 'Friend')),
       receiver_user_id);

    RETURN reverse_request_id;
  END IF;

  -- A cancelled or declined request from me can be sent again.
  DELETE FROM public.user_relationships
  WHERE user_id = sender_user_id AND related_user_id = receiver_user_id
    AND relationship_type = 'friend' AND status IN ('cancelled', 'declined');

  INSERT INTO public.user_relationships (user_id, related_user_id, relationship_type, status, created_at, updated_at)
  VALUES (sender_user_id, receiver_user_id, 'friend', 'pending', now(), now())
  RETURNING id INTO relationship_id;

  -- The receiver's notification (and push) comes from notify_friend_request_trigger.
  RETURN relationship_id;
END;
$function$;
