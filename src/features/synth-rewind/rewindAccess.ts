import type { SynthSupabaseClient } from '@synth/shared';
import { YEAR } from './rewindData';

/**
 * Whether the hamburger should show Synth Rewind.
 * Matches server canAccessRewind (minus admin bypass): emergency off, and
 * either globally enabled or early-access allowlisted.
 * Fails closed if settings tables are missing.
 */
export async function canShowRewindMenu(
  client: SynthSupabaseClient,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!userId) return false;
  try {
    const [settingsRes, earlyRes] = await Promise.all([
      client
        .from('synth_rewind_settings')
        .select('enabled, emergency_disabled')
        .eq('year', YEAR)
        .maybeSingle(),
      client
        .from('synth_rewind_early_access')
        .select('user_id')
        .eq('user_id', userId)
        .eq('year', YEAR)
        .maybeSingle(),
    ]);
    if (settingsRes.error || earlyRes.error) return false;
    const settings = settingsRes.data as {
      enabled?: boolean;
      emergency_disabled?: boolean;
    } | null;
    if (settings?.emergency_disabled) return false;
    if (settings?.enabled) return true;
    return Boolean((earlyRes.data as { user_id?: string } | null)?.user_id);
  } catch {
    return false;
  }
}
