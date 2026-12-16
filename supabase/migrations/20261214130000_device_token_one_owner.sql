-- One phone, one owner: when a device token is registered (or re-activated) for a user,
-- deactivate any OTHER user's active row holding the same token.
--
-- WHY: register_device_token() upserts on (user_id, device_token) and only retires the
-- calling user's own older tokens. Sign-out unregister on mobile is best-effort
-- (mobile/lib/pushTokenSync.ts), so after an account switch on one phone the previous
-- user's row stays is_active and the push webhook keeps sending THEIR notifications to
-- the phone now signed in as someone else.
--
-- A trigger (not an RPC edit) so it works whatever register_device_token's live body is.
-- Non-destructive: rows are deactivated, never deleted; the old account re-activates the
-- token the next time it signs in on that phone.

create or replace function public.device_token_single_owner()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.is_active then
    update public.device_tokens
       set is_active = false,
           updated_at = now()
     where device_token = new.device_token
       and user_id <> new.user_id
       and is_active;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_device_token_single_owner on public.device_tokens;
create trigger trg_device_token_single_owner
  after insert or update of is_active, user_id, device_token on public.device_tokens
  for each row
  when (new.is_active)
  execute function public.device_token_single_owner();

-- One-time cleanup of rows that are already shared: keep the most recently updated owner.
update public.device_tokens d
   set is_active = false, updated_at = now()
 where d.is_active
   and exists (
     select 1 from public.device_tokens o
      where o.device_token = d.device_token
        and o.user_id <> d.user_id
        and o.is_active
        and o.updated_at > d.updated_at
   );
