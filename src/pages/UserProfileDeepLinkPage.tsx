import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { normalizeProfileUsername } from '@synth/shared';
import { supabase } from '@/integrations/supabase/client';
import { SYNTH_APP_STORE_URL } from '@/services/shareService';
import { useInAppBrowserEscape } from '@/hooks/useInAppBrowserEscape';
import { InAppBrowserFallbackModal } from '@/components/InAppBrowserFallbackModal';

const PENDING_KEY = 'synth:openUserProfileUsername';

/**
 * join.getsynth.app/u/lauren — web fallback when the app isn't installed.
 * Stores the username so MainApp can open Lauren's profile after auth/onboarding.
 * Prefer the native app (AASA /u/*).
 */
export default function UserProfileDeepLinkPage() {
  const { username: raw = '' } = useParams();
  const username = normalizeProfileUsername(raw);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const { tryEscape, showFallback, dismissFallback } = useInAppBrowserEscape();

  useEffect(() => {
    if (!username) {
      setUserId(null);
      return;
    }
    try {
      sessionStorage.setItem(PENDING_KEY, username);
    } catch {
      // storage blocked
    }
    void (async () => {
      const { data } = await supabase
        .from('users')
        .select('user_id')
        .eq('username', username)
        .maybeSingle();
      setUserId(data?.user_id ?? null);
    })();
  }, [username]);

  if (!username) return <Navigate to="/" replace />;

  if (userId) {
    // Signed-in SPA can open immediately; unsigned users keep PENDING_KEY for after login.
    try {
      sessionStorage.setItem(PENDING_KEY, username);
      sessionStorage.setItem('synth:openUserProfileId', userId);
    } catch {
      // ignore
    }
  }

  return (
    <main className="min-h-screen bg-[var(--neutral-0)] px-4 py-12 flex flex-col items-center text-center">
      <div className="w-full max-w-sm flex flex-col items-center gap-3">
        <h1 className="text-2xl font-bold text-neutral-900">Open @{username} on Synth</h1>
        <p className="text-neutral-600">
          {userId === undefined
            ? 'Loading profile…'
            : userId
              ? 'Continue in the Synth app to view this profile and send a friend request.'
              : 'We could not find that profile. Get Synth and search for friends there.'}
        </p>
        <a
          href={SYNTH_APP_STORE_URL}
          onClick={(e) => {
            if (tryEscape(SYNTH_APP_STORE_URL)) e.preventDefault();
          }}
          className="mt-6 w-full rounded-full bg-[#CC2486] py-3.5 text-lg font-bold text-[#FFFDFA]"
        >
          Get Synth on the App Store
        </a>
        <button
          type="button"
          onClick={() => {
            window.location.assign('/');
          }}
          className="mt-3 w-full min-h-[44px] rounded-full border border-[#CC2486] py-3 text-base font-semibold text-[#CC2486]"
        >
          Continue on the web
        </button>
      </div>
      <InAppBrowserFallbackModal open={showFallback} onClose={dismissFallback} />
    </main>
  );
}
