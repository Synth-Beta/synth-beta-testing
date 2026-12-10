import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../src/integrations/supabase/client';

/**
 * Native Apple Sign-In credential. Exchange `identityToken` with Supabase
 * (`signInWithIdToken` / provider `apple`) — mirror web `Auth.tsx` behavior.
 */
export async function getAppleSignInCredential(): Promise<AppleAuthentication.AppleAuthenticationCredential | null> {
  if (Platform.OS !== 'ios') {
    return null;
  }
  const available = await AppleAuthentication.isAvailableAsync();
  if (!available) return null;

  return AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });
}

/**
 * Apple returns the user's real name ONLY on the very first sign-in (it's in the
 * credential's `fullName`, never in the identity-token JWT). Call this right after
 * a successful `signInWithIdToken` so the name isn't lost: it goes into Supabase
 * auth metadata (which the onboarding profile screen prefills name + username from)
 * and onto the `public.users` row if that's still a generated placeholder.
 *
 * No-op when Apple sent no name (every sign-in after the first), and every step is
 * best-effort — onboarding can always still set the name manually.
 */
/** Device copy of Apple's one-time name: survives a failed token exchange and a slow updateUser. */
export const APPLE_NAME_STORAGE_KEY = 'synth:appleFullName';

function appleFullName(cred: AppleAuthentication.AppleAuthenticationCredential): string {
  const given = cred.fullName?.givenName?.trim() ?? '';
  const family = cred.fullName?.familyName?.trim() ?? '';
  return [given, family].filter(Boolean).join(' ').trim();
}

/** Call right after Apple returns, BEFORE the Supabase exchange (Apple never sends the name again). */
export async function saveAppleNameLocally(cred: AppleAuthentication.AppleAuthenticationCredential): Promise<void> {
  const name = appleFullName(cred);
  if (name) await AsyncStorage.setItem(APPLE_NAME_STORAGE_KEY, name).catch(() => {});
}

export async function loadAppleNameLocally(): Promise<string | null> {
  return AsyncStorage.getItem(APPLE_NAME_STORAGE_KEY).catch(() => null);
}

export async function persistAppleDisplayName(
  cred: AppleAuthentication.AppleAuthenticationCredential,
): Promise<void> {
  // Falls back to the saved copy: a retry after a failed first exchange has no name in the credential.
  const fullName = appleFullName(cred) || ((await loadAppleNameLocally()) ?? '');
  if (!fullName) return;

  // 1) Auth metadata — onboarding profile.tsx prefills from user_metadata.full_name.
  try {
    await supabase.auth.updateUser({ data: { full_name: fullName, name: fullName } });
  } catch {
    /* non-fatal */
  }

  // 2) public.users row — set the real name only if it's still a placeholder, so we
  //    never clobber a name the user already chose.
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    // Ensure the row exists (idempotent) before updating it.
    await supabase.rpc('ensure_public_user');

    const { data: row } = await supabase
      .from('users')
      .select('name')
      .eq('user_id', user.id)
      .maybeSingle();

    const current = (row?.name ?? '').trim();
    const emailPrefix = user.email ? user.email.split('@')[0] : '';
    const isPlaceholder = !current || current === 'Synth User' || current === emailPrefix;

    if (isPlaceholder) {
      await supabase
        .from('users')
        .update({ name: fullName, updated_at: new Date().toISOString() })
        .eq('user_id', user.id);
    }
  } catch {
    /* non-fatal */
  }
}
