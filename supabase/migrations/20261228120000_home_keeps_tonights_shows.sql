-- Home dropped a show the minute it started, so tonight's shows vanished while people were on
-- their way. Keep each one for 4 hours after its start.
--
-- Edits the one line in place, so nothing else in the live function can change. Safe to run
-- again. Stops without changing anything if the function is not the expected one.
do $$
declare
  v_fn regprocedure := 'public.get_personalized_feed_v5(uuid, text, integer, integer, numeric, numeric, numeric, boolean, text, text, integer)'::regprocedure;
  v_sql text := pg_get_functiondef(v_fn);
  v_old constant text := 'THEN NOW() - INTERVAL ''30 days'' ELSE NOW() END;';
  v_new constant text := 'THEN NOW() - INTERVAL ''30 days'' ELSE NOW() - INTERVAL ''4 hours'' END;';
begin
  if position(v_new in v_sql) > 0 then
    return;
  end if;
  if (length(v_sql) - length(replace(v_sql, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'get_personalized_feed_v5 is not the expected version; nothing was changed';
  end if;
  execute replace(v_sql, v_old, v_new);
end $$;
