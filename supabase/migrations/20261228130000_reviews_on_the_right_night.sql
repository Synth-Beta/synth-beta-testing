-- Reviews of evening shows were saved one day late (the UTC day), so they show the wrong date
-- and reviewing that show again adds a second review instead of updating the first.
-- Moves "Event_date" back one day, only when the same artist and venue have a show on the day
-- before that carries this UTC date, and no show on the saved date (a real second night).
-- Leaves alone anyone who already has a review on the right day: nothing is deleted or merged.
-- Safe to run twice. Run it again once most phones have the fixed app.

do $$
declare
  moved integer;
  paused name[];
  t name;
begin
  -- Only the date changes, so pause the triggers that recount taste, scenes and notifications.
  -- Only ones that are on now, so nothing already off gets switched on. An error undoes it all.
  select coalesce(array_agg(tgname), '{}') into paused
  from pg_trigger
  where tgrelid = 'public.reviews'::regclass and not tgisinternal and tgenabled = 'O';
  foreach t in array paused loop
    execute format('alter table public.reviews disable trigger %I', t);
  end loop;

  update public.reviews r
  set "Event_date" = r."Event_date" - 1
  where r.is_draft = false
    and exists (
      select 1 from public.events e
      where (e.id = r.event_id or (e.artist_id = r.artist_id and e.venue_id = r.venue_id))
        and (e.event_date at time zone 'UTC')::date = r."Event_date"
        and (e.event_date at time zone 'America/New_York')::date = r."Event_date" - 1
    )
    and not exists (
      select 1 from public.events e
      where (e.id = r.event_id or (e.artist_id = r.artist_id and e.venue_id = r.venue_id))
        and (e.event_date at time zone 'America/New_York')::date = r."Event_date"
    )
    and not exists (
      select 1 from public.reviews o
      where o.user_id = r.user_id
        and o.id <> r.id
        and o.is_draft = false
        and o.artist_id = r.artist_id
        and o.venue_id = r.venue_id
        and o."Event_date" = r."Event_date" - 1
    );
  get diagnostics moved = row_count;

  foreach t in array paused loop
    execute format('alter table public.reviews enable trigger %I', t);
  end loop;
  raise notice 'Reviews moved to the right night: %', moved;
end $$;
