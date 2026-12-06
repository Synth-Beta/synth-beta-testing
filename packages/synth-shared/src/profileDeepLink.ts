/** Public profile deep links for email CTAs (native preferred via join.getsynth.app). */

import { JOIN_SYNTH_ORIGIN } from './synthRewind.ts';

export const SYNTH_PROFILE_PATH_PREFIX = '/u';
export const PENDING_PROFILE_STORAGE_KEY = 'synth_pending_profile';
/** Welcome-email co-founder profile — always @lauren. */
export const SYNTH_WELCOME_PROFILE_USERNAME = 'lauren';

export type PendingProfileLink = {
  username: string;
};

export const normalizeProfileUsername = (username: string | null | undefined): string =>
  String(username ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');

/** Universal link that opens the Expo app when installed (AASA /u/*). */
export const buildProfileAppUrl = (username: string) => {
  const clean = normalizeProfileUsername(username);
  if (!clean) throw new Error('Profile username is required');
  return `${JOIN_SYNTH_ORIGIN}${SYNTH_PROFILE_PATH_PREFIX}/${encodeURIComponent(clean)}`;
};

export const buildWelcomeLaurenProfileUrl = () => buildProfileAppUrl(SYNTH_WELCOME_PROFILE_USERNAME);

export const parseProfileUrl = (value: string | URL): PendingProfileLink | null => {
  try {
    const url =
      typeof value === 'string'
        ? new URL(
            value,
            value.startsWith('http') || value.startsWith('synth:') ? undefined : JOIN_SYNTH_ORIGIN,
          )
        : value;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const parts = path.split('/').filter(Boolean);
    // /u/lauren or synth://u/lauren (host may be "u")
    let username = '';
    if (parts[0] === 'u' && parts[1]) username = parts[1];
    else if (url.protocol === 'synth:' && (url.host === 'u' || parts[0] === 'u')) {
      username = url.host === 'u' ? parts[0] || '' : parts[1] || '';
    }
    const clean = normalizeProfileUsername(username);
    return clean ? { username: clean } : null;
  } catch {
    return null;
  }
};
