import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';

/** Same key and meaning as the mobile app's InviteService pending code. */
export const PENDING_INVITE_KEY = 'synth:pendingInviteCode';

export function savePendingInvite(code: string) {
  try {
    localStorage.setItem(PENDING_INVITE_KEY, code);
  } catch {
    // storage blocked: the invite page still shows the code to type in the app
  }
}

function readPendingInvite(): string | null {
  try {
    return localStorage.getItem(PENDING_INVITE_KEY);
  } catch {
    return null;
  }
}

function clearPendingInvite() {
  try {
    localStorage.removeItem(PENDING_INVITE_KEY);
  } catch {
    // nothing to clear
  }
}

/**
 * Redeems an invite saved on join.getsynth.app/i/CODE ("Join on the web") once the user is
 * signed in and past onboarding. Before this, web signups could never use an invite, so the
 * inviter and invitee never became friends.
 */
export function usePendingInviteRedeem(userId: string | undefined, ready: boolean) {
  useEffect(() => {
    if (!userId || !ready) return;
    const code = readPendingInvite();
    if (!code) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await (supabase as any).rpc('redeem_invite', { p_code: code });
      if (cancelled) return;
      // Network/server error: keep the code and try again on the next load.
      if (error || !data) return;
      clearPendingInvite();
      if (data.ok) {
        const { data: preview } = await (supabase as any).rpc('get_invite', { p_code: code });
        const name = (Array.isArray(preview) ? preview[0] : preview)?.inviter_name?.split(' ')[0];
        toast({ title: 'Invite accepted', description: `You and ${name || 'your friend'} are now friends on Synth.` });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, ready]);
}
