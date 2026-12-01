-- Friend requests: one notification (and one push) per request, plus three small fixes.
--
-- Why: create_friend_request inserted a friend_request notification itself, AND the
-- notify_friend_request_trigger (AFTER INSERT on user_relationships ->
-- notify_friend_request_received) inserted a second one for the same row. Every request
-- since January produced two notifications in the same second, and the "Push-notifcations"
-- trigger on notifications sent two pushes. The trigger's copy is kept (it also carries
-- sender_avatar_url); the function no longer inserts its own.
--
-- Also:
--  * Sending a request to yourself is rejected (it was allowed).
--  * A request the other person DECLINED can be sent again, like a cancelled one. Before,
--    a declined row was ignored by the "already sent" check, so the new insert collided.
--  * "They already sent me one" auto-accept: clears their stale request notification and
--    tells BOTH people they're friends (only the sender got a confusing
--    "accepted your friend request").
--  * Drops notify_friend_request(): an unused legacy trigger function that reads a column
--    (related_entity_id) this table doesn't have. No trigger references it.
--  * One-time cleanup: deletes the extra copy of each duplicated friend_request notification.
--
-- ROLLBACK: run supabase/rollback/20261201_create_friend_request_before.sql
--           (restores the previous create_friend_request; the DROP and DELETE are not undone).
-- Run in the Supabase SQL editor. CREATE OR REPLACE keeps the existing grants.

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

    -- My own old cancelled/declined row would otherwise block the reciprocal insert.
    DELETE FROM public.user_relationships
    WHERE user_id = sender_user_id AND related_user_id = receiver_user_id
      AND relationship_type = 'friend' AND status IN ('cancelled', 'declined');

    INSERT INTO public.user_relationships (user_id, related_user_id, relationship_type, status, created_at, updated_at)
    SELECT sender_user_id, receiver_user_id, 'friend', 'accepted', now(), now()
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_relationships
      WHERE user_id = sender_user_id AND related_user_id = receiver_user_id AND relationship_type = 'friend'
    )
    RETURNING id INTO relationship_id;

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

    RETURN COALESCE(relationship_id, reverse_request_id);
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

DROP FUNCTION IF EXISTS public.notify_friend_request();

-- One-time cleanup: keep one friend_request notification per (receiver, request);
-- prefer the trigger's copy (has sender_avatar_url), else the earliest.
DELETE FROM public.notifications n
USING (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id, data->>'request_id'
           ORDER BY (data ? 'sender_avatar_url') DESC, created_at, id
         ) AS rn
  FROM public.notifications
  WHERE type = 'friend_request' AND data ? 'request_id'
) d
WHERE n.id = d.id AND d.rn > 1;
