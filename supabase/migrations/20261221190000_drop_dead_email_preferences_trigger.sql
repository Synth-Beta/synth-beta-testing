-- Every signup logged `relation "email_preferences" does not exist`.
-- The table is gone (no migration in this repo creates it), but the auth.users trigger
-- that seeds it was left behind. Its EXCEPTION block swallowed the error, so signups
-- still worked; this removes the dead trigger and its function so the warning stops.
-- No other function, trigger or app code reads public.email_preferences.

DROP TRIGGER IF EXISTS on_auth_user_created_create_email_prefs ON auth.users;
DROP FUNCTION IF EXISTS public.create_email_preferences_for_new_user();
