/** App deep-link helpers for Synth Rewind (native preferred over web). */

export const SYNTH_REWIND_YEAR = 2026;
export const SYNTH_REWIND_PATH = '/rewind';
/** Hosted path that works in Safari without an App Store update. */
export const SYNTH_REWIND_HOSTED_PATH = `/rewind/${SYNTH_REWIND_YEAR}`;
export const SYNTH_REWIND_SCHEME = 'synth';
export const JOIN_SYNTH_ORIGIN = 'https://join.getsynth.app';
export const PENDING_REWIND_STORAGE_KEY = 'synth_pending_rewind';

export type PendingRewind = {
  year: number;
  autoLaunch: boolean;
};

export const defaultRewindYear = (year?: number | null) =>
  Number.isFinite(year) && (year as number) > 2000 ? Number(year) : SYNTH_REWIND_YEAR;

/**
 * Email / SMS / notification CTA URL.
 * Intentionally NOT claimed in AASA /rewind so the currently released iOS app
 * opens this in Safari (hosted experience) instead of a missing native route.
 */
export const buildRewindAppUrl = (year = SYNTH_REWIND_YEAR) =>
  `${JOIN_SYNTH_ORIGIN}/rewind/${encodeURIComponent(String(defaultRewindYear(year)))}`;

/** Custom-scheme fallback for explicit “open app” taps (not for email CTAs). */
export const buildRewindSchemeUrl = (year = SYNTH_REWIND_YEAR) =>
  `${SYNTH_REWIND_SCHEME}://rewind/${encodeURIComponent(String(defaultRewindYear(year)))}`;

export const parseRewindUrl = (value: string | URL): PendingRewind | null => {
  try {
    const url = typeof value === 'string'
      ? new URL(value, value.startsWith('http') || value.startsWith('synth:') ? undefined : JOIN_SYNTH_ORIGIN)
      : value;
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const hostPath = `${url.host}${path}`.replace(/^\/+/, '');
    const yearFromPath = path.match(/\/rewind\/(\d{4})$/)?.[1];
    const isRewind =
      path === '/rewind' ||
      Boolean(yearFromPath) ||
      path.endsWith('/rewind') ||
      hostPath === 'rewind' ||
      hostPath.startsWith('rewind/') ||
      (url.protocol === 'synth:' && (url.host === 'rewind' || path.startsWith('/rewind')));
    if (!isRewind) return null;
    const yearParam = url.searchParams.get('year') || yearFromPath;
    return {
      year: defaultRewindYear(yearParam ? Number(yearParam) : SYNTH_REWIND_YEAR),
      autoLaunch: true,
    };
  } catch {
    return null;
  }
};
