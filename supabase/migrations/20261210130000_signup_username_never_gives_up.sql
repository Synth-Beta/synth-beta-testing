-- Signup: never leave a new account without a public.users row because its username was taken.
-- Found in the 2026-12-10 onboarding sweep.
--
-- ensure_public_user_for_user() tries "<base>", "<base>_1" ... "<base>_30". If all 31 are taken it
-- returned an error row; the signup trigger ignores that result, so the user got NO profile row
-- and every onboarding save failed. Now, after those 31, it tries one id-based username
-- ("u" + 29 hex chars of the user id), which cannot collide.
--
-- Body = latest definition, 20260813030000_backfill_signup_platform_on_new_user.sql (keeps
-- signup_platform). Only the lines marked NEW differ.
-- CREATE OR REPLACE (not DROP), so grants stay; a mismatched live signature just errors, no change.
--
-- BEFORE RUNNING, confirm live has the signup_platform version (expect true):
--   select prosrc like '%derived_platform%' from pg_proc where proname = 'ensure_public_user_for_user';
--
-- Run after 20261210120000_lock_down_signup_and_preference_rpcs.sql. Safe to re-run.
-- ROLLBACK: re-run the ensure_public_user_for_user block of 20260813030000 with CREATE OR REPLACE.
--
-- CHECK AFTER (expect true):
--   select prosrc like '%used_id_fallback%' from pg_proc where proname = 'ensure_public_user_for_user';

CREATE OR REPLACE FUNCTION public.ensure_public_user_for_user(p_user_id uuid)
RETURNS TABLE (
    result_user_id uuid,
    inserted boolean,
    error text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public,auth,pg_catalog
AS $$
DECLARE
  target auth.users%ROWTYPE;
  sanitized_name text;
  username_base text;
  candidate text;
  final_username text;
  metadata jsonb := '{}';
  derived_platform text;
  has_email_column boolean;
  candidate_suffix int := 0;
  max_attempts int := 30;
  rows_inserted int := 0;
  used_id_fallback boolean := false; -- NEW
  err_text text := NULL;
BEGIN
  IF p_user_id IS NULL THEN
    err_text := 'ensure_public_user_for_user requires a user_id';
    RAISE WARNING '%', err_text;
    RETURN QUERY SELECT NULL::uuid, false, err_text;
    RETURN;
  END IF;

  SELECT * INTO target FROM auth.users WHERE id = p_user_id;
  IF NOT FOUND THEN
    err_text := format('auth.users row %s not found', p_user_id);
    RAISE WARNING '%', err_text;
    RETURN QUERY SELECT p_user_id, false, err_text;
    RETURN;
  END IF;

  metadata := COALESCE(target.raw_user_meta_data, '{}'::jsonb);

  sanitized_name := NULLIF(trim(metadata->>'full_name'), '');
  sanitized_name := COALESCE(sanitized_name, NULLIF(trim(metadata->>'name'), ''));
  sanitized_name := COALESCE(sanitized_name, NULLIF(trim(metadata->>'display_name'), ''));
  sanitized_name := COALESCE(sanitized_name, NULLIF(trim(metadata->>'preferred_name'), ''));
  IF sanitized_name IS NULL AND target.email IS NOT NULL THEN
    sanitized_name := split_part(target.email, '@', 1);
  END IF;
  IF sanitized_name IS NULL OR sanitized_name = '' THEN
    sanitized_name := 'Synth User';
  END IF;

  username_base := NULLIF(regexp_replace(lower(metadata->>'preferred_username'), '[^a-z0-9_.]', '', 'g'), '');
  username_base := COALESCE(username_base, NULLIF(regexp_replace(lower(metadata->>'username'), '[^a-z0-9_.]', '', 'g'), ''));
  username_base := COALESCE(username_base, NULLIF(regexp_replace(lower(metadata->>'display_name'), '[^a-z0-9_.]', '', 'g'), ''));
  username_base := COALESCE(username_base, NULLIF(regexp_replace(lower(sanitized_name), '[^a-z0-9]', '', 'g'), ''));
  IF username_base IS NULL OR username_base = '' THEN
    username_base := 'user_' || substring(p_user_id::text, 1, 8);
  END IF;
  username_base := regexp_replace(username_base, '^[._]+|[._]+$', '', 'g');
  IF char_length(username_base) > 30 THEN
    username_base := substring(username_base FROM 1 FOR 30);
  END IF;
  IF username_base IS NULL OR username_base = '' THEN
    username_base := 'user';
  END IF;

  derived_platform := CASE target.raw_app_meta_data ->> 'provider'
    WHEN 'apple' THEN 'ios'
    WHEN 'google' THEN 'android'
    WHEN 'email' THEN 'email'
    ELSE NULL
  END;

  has_email_column := EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'email'
  );

  LOOP
    candidate := username_base;
    IF candidate_suffix > 0 THEN
      candidate := left(username_base, GREATEST(1, 30 - char_length('_' || candidate_suffix::text)))
        || '_' || candidate_suffix::text;
    END IF;

    candidate := regexp_replace(candidate, '[^a-z0-9_.]', '', 'g');
    candidate := regexp_replace(candidate, '^[._]+|[._]+$', '', 'g');
    IF char_length(candidate) < 3 THEN
      candidate := candidate || substring(p_user_id::text, 1, 4);
    END IF;
    IF char_length(candidate) > 30 THEN
      candidate := substring(candidate FROM 1 FOR 30);
    END IF;

    final_username := candidate;

    BEGIN
      IF has_email_column THEN
        INSERT INTO public.users (
          user_id,
          name,
          username,
          email,
          account_type,
          is_public_profile,
          similar_users_notifications,
          last_active_at,
          permissions_metadata,
          signup_platform,
          created_at,
          updated_at
        )
        VALUES (
          p_user_id,
          sanitized_name,
          final_username,
          target.email,
          'user',
          true,
          true,
          COALESCE(target.created_at, now()),
          '{}'::jsonb,
          derived_platform,
          COALESCE(target.created_at, now()),
          COALESCE(target.updated_at, now())
        )
        ON CONFLICT (user_id) DO NOTHING;
      ELSE
        INSERT INTO public.users (
          user_id,
          name,
          username,
          account_type,
          is_public_profile,
          similar_users_notifications,
          last_active_at,
          permissions_metadata,
          signup_platform,
          created_at,
          updated_at
        )
        VALUES (
          p_user_id,
          sanitized_name,
          final_username,
          'user',
          true,
          true,
          COALESCE(target.created_at, now()),
          '{}'::jsonb,
          derived_platform,
          COALESCE(target.created_at, now()),
          COALESCE(target.updated_at, now())
        )
        ON CONFLICT (user_id) DO NOTHING;
      END IF;

      GET DIAGNOSTICS rows_inserted := ROW_COUNT;
      IF rows_inserted > 0 THEN
        RAISE LOG 'Created public.users row for % (username=%, signup_platform=%)', p_user_id, final_username, derived_platform;
      ELSE
        RAISE LOG 'public.users row already existed for %', p_user_id;
      END IF;

      RETURN QUERY SELECT p_user_id, rows_inserted > 0, NULL::text;
      RETURN;
    EXCEPTION WHEN unique_violation THEN
      candidate_suffix := candidate_suffix + 1;
      IF candidate_suffix > max_attempts AND NOT used_id_fallback THEN
        -- NEW: 31 taken names in a row used to give up and leave the account with no
        -- profile row (every onboarding save then failed). Fall back to an id-based name,
        -- which can't collide; onboarding asks them to pick a real one anyway.
        used_id_fallback := true;
        username_base := 'u' || substring(replace(p_user_id::text, '-', '') FROM 1 FOR 29);
        candidate_suffix := 0;
        CONTINUE;
      END IF;
      IF candidate_suffix > max_attempts THEN
        err_text := format('could not generate unique username for % within % attempts', p_user_id, max_attempts);
        RAISE WARNING '%', err_text;
        RETURN QUERY SELECT p_user_id, false, err_text;
        RETURN;
      END IF;
      CONTINUE;
    WHEN OTHERS THEN
      err_text := SQLERRM;
      RAISE WARNING 'Could not insert public.users row for %: %', p_user_id, err_text;
      RETURN QUERY SELECT p_user_id, false, err_text;
      RETURN;
    END;
  END LOOP;
END;
$$;
