-- Clear references to empty (0-byte) or missing uploads, found 2026-12-01.
-- Cause: mobile uploads sent a non-Blob body / RN Blob, so storage saved 0 bytes
-- (fixed in mobile profileAvatarUpload.ts, reviewPhotoUpload.ts, chatService.ts).
-- Effect: these users show their initial instead of a broken picture, and these
-- reviews fall back to the artist image. The files held no data, so nothing is lost.

begin;

-- Brent Strahla, Elliott: 0-byte avatar. Theo Kagan: avatar file missing (400).
update public.users
set avatar_url = null
where user_id in (
  '3ee6d936-163f-4c81-8b24-764fc8ff6cbe',
  'aa00d1c6-6156-416d-8872-e2cbcbd5de82',
  '8863e8c2-5fc9-487b-aa3c-3bc8210bf885'
);
-- expect: UPDATE 3

-- Every photo on these 3 reviews is a 0-byte file.
update public.reviews
set photos = '{}'
where id in (
  'de9be3ac-f269-4195-b7cb-3f98641456fb',
  'f17cfae8-adf9-48e2-9091-d9c6dd5ad098',
  '6b0ee66b-52c2-47fb-be61-4e3b35e41312'
);
-- expect: UPDATE 3

-- Check: still-referenced empty files (expect 0 rows).
select r.id, p.url
from public.reviews r
cross join lateral unnest(r.photos) as p(url)
join storage.objects o
  on o.bucket_id = 'review-photos' and p.url like '%/review-photos/' || o.name
where (o.metadata->>'size')::bigint = 0;

commit;
