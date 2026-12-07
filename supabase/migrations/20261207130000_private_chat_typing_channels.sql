-- "WebSocket hijack" fix: typing indicators become PRIVATE Realtime channels that only
-- members of that chat can join or send on.
--
-- Before: `chat-typing-<chat id>` was a public broadcast channel. Anyone with the public
-- anon key and a chat id could listen to who is typing (user ids + names) and send fake
-- "<anyone> is typing…" events. Message/reaction/notification subscriptions use
-- postgres_changes and were already filtered by table RLS; only typing was open.
--
-- After: clients join with { config: { private: true } } and Realtime checks these RLS
-- policies on realtime.messages before letting a socket read or send.
--
-- Order: run this BEFORE shipping the app update (until it runs, the new app's typing
-- indicator just doesn't appear; nothing else is affected).
-- Then in Supabase dashboard → Realtime → Settings, turn OFF "Allow public access" so
-- old app builds can't use the public topic either (check no other feature needs it).

CREATE OR REPLACE FUNCTION public.realtime_topic_is_my_chat(p_topic text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $$
  SELECT CASE
    WHEN p_topic ~ '^chat-typing-[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    THEN EXISTS (
      SELECT 1
      FROM public.chat_participants cp
      WHERE cp.chat_id = substring(p_topic FROM 13)::uuid
        AND cp.user_id = auth.uid()
    )
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.realtime_topic_is_my_chat(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.realtime_topic_is_my_chat(text) TO authenticated;

DROP POLICY IF EXISTS "chat members receive typing" ON realtime.messages;
CREATE POLICY "chat members receive typing"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND public.realtime_topic_is_my_chat((SELECT realtime.topic()))
  );

DROP POLICY IF EXISTS "chat members send typing" ON realtime.messages;
CREATE POLICY "chat members send typing"
  ON realtime.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    realtime.messages.extension = 'broadcast'
    AND public.realtime_topic_is_my_chat((SELECT realtime.topic()))
  );
