-- One review per show night instead of one per artist and venue.
-- Someone who saw the same artist at the same venue on two nights could only keep one review.
-- The new rule is looser than the old one, so no existing row can break it.
-- Safe to run twice. Undo: recreate the old index without "Event_date" (fails once anyone has two nights).

create unique index if not exists reviews_one_per_artist_venue_night
  on public.reviews (
    user_id,
    coalesce(artist_id, user_created_artist_id),
    coalesce(venue_id, user_created_venue_id),
    "Event_date"
  )
  where event_id is null
    and is_draft = false
    and coalesce(artist_id, user_created_artist_id) is not null
    and coalesce(venue_id, user_created_venue_id) is not null;

drop index if exists public.reviews_user_id_artist_or_custom_venue_id_unique;
