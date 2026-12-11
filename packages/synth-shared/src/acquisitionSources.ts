export const ACQUISITION_SOURCE_CANONICAL_ORDER = [
  'Friends or Family',
  'Instagram',
  'TikTok',
  'Youtube',
  'Threads',
  'Reddit',
  'LinkedIn',
  'Facebook',
  'X',
  'App Store',
  'Artist',
  'Venue',
  'Other',
] as const;

export type AcquisitionSource = (typeof ACQUISITION_SOURCE_CANONICAL_ORDER)[number];

const SOURCE_HINTS: Array<[RegExp, AcquisitionSource]> = [
  [/^(ig|insta|instagram)$|instagram\.com$/, 'Instagram'],
  [/^(tt|tiktok)$|tiktok\.com$/, 'TikTok'],
  [/^(yt|youtube)$|youtube\.com$|youtu\.be$/, 'Youtube'],
  [/^threads$|threads\.(net|com)$/, 'Threads'],
  [/^reddit$|reddit\.com$/, 'Reddit'],
  [/^(li|linkedin)$|linkedin\.com$|lnkd\.in$/, 'LinkedIn'],
  [/^(fb|facebook)$|facebook\.com$|fb\.me$/, 'Facebook'],
  [/^(x|twitter)$|^(x|twitter|t)\.(com|co)$/, 'X'],
];

/**
 * Best guess for "How did you hear about Synth?" from what we already know, used only to
 * pre-pick the answer (the user can still change it). Invite beats a link's utm_source,
 * which beats the referring site. Unknown -> null (nothing pre-picked).
 */
export function guessAcquisitionSource(hints: {
  hasInvite?: boolean;
  utmSource?: string | null;
  referrerHost?: string | null;
}): AcquisitionSource | null {
  if (hints.hasInvite) return 'Friends or Family';
  for (const raw of [hints.utmSource, hints.referrerHost]) {
    const value = (raw ?? '').trim().toLowerCase().replace(/^www\.|^m\.|^l\.|^lm\./, '');
    if (!value) continue;
    const hit = SOURCE_HINTS.find(([re]) => re.test(value));
    if (hit) return hit[1];
  }
  return null;
}

/** Gender choices, same order and values on web and iOS onboarding (column is plain text). */
export const GENDER_OPTIONS = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non-binary', label: 'Non-binary' },
  { value: 'transgender', label: 'Transgender' },
  { value: 'genderqueer', label: 'Genderqueer' },
  { value: 'agender', label: 'Agender' },
  { value: 'prefer-not-to-say', label: 'Prefer not to say' },
  { value: 'other', label: 'Other' },
] as const;
