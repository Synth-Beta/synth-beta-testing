import { useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { normalizeProfileUsername } from '@synth/shared';
import { supabase } from '../../src/integrations/supabase/client';
import { AppLoadingSkeleton } from '../../src/components/AppLoadingSkeleton';
import {
  clearPendingProfileLink,
  storePendingProfileLink,
} from '../../lib/profileDeepLinkStorage';

/**
 * Universal-link entry for https://join.getsynth.app/u/lauren (welcome email CTA).
 * Resolves username → /user/:id. If signed out, stores the destination for after auth/onboarding.
 */
export default function UserProfileDeepLinkScreen() {
  const params = useLocalSearchParams<{ username?: string | string[] }>();
  const router = useRouter();
  const raw = Array.isArray(params.username) ? params.username[0] : params.username;
  const username = normalizeProfileUsername(raw);

  useEffect(() => {
    void (async () => {
      if (!username) {
        router.replace('/(tabs)');
        return;
      }

      await storePendingProfileLink({ username });

      const { data: row, error } = await supabase
        .from('users')
        .select('user_id')
        .eq('username', username)
        .maybeSingle();

      if (error || !row?.user_id) {
        // Keep pending so a later signed-in retry / post-onboarding restore can try again.
        router.replace('/(tabs)');
        return;
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        // Auth gate in _layout will send to sign-in; pending profile survives.
        router.replace('/(auth)/sign-in');
        return;
      }

      await clearPendingProfileLink();
      router.replace(`/user/${row.user_id}` as never);
    })();
  }, [username, router]);

  return <AppLoadingSkeleton />;
}
