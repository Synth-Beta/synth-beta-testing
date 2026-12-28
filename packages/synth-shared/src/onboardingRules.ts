/**
 * One set of onboarding rules for web and iOS. They were two separate implementations
 * and drifted (web required city, iOS didn't; iOS required name, web didn't), so
 * every fix landed on one side only. Both profile steps gate Continue on this.
 *
 * Required: name, username, birthday (13+), how did you hear.
 * Optional: city, gender, bio (max 120), photo. "Other" detail is optional.
 */

export type OnboardingProfileInput = {
  name?: string;
  username?: string;
  birthday?: string; // YYYY-MM-DD
  acquisitionSource?: string | null;
  bio?: string;
};

export type OnboardingField = 'name' | 'username' | 'birthday' | 'acquisitionSource' | 'bio';

export const ONBOARDING_MIN_AGE = 13;
export const ONBOARDING_BIO_MAX = 120;
/**
 * What the database accepts (constraints valid_username_format and username_format_check on
 * public.users, checked against this in db-tests). Periods used to be allowed here and not
 * there, so "john.smith" read "available" and then failed to save.
 */
const USERNAME_RE = /^[a-z0-9][a-z0-9_]{1,28}[a-z0-9]$/;
export const USERNAME_RULE_HINT = '3-30 lowercase letters, numbers or _, starting and ending with a letter or number';

export const isValidUsernameFormat = (username: string): boolean => USERNAME_RE.test(username);

/** Cleans a username as it is typed. A trailing _ stays, so "john_doe" can be typed. */
export function cleanUsernameInput(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\./g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/^_+/, '')
    .slice(0, 30);
}

/**
 * iOS birthday is free text. Accept what people actually type (2000-1-5, 2000/01/05,
 * US 01/05/2000) and return YYYY-MM-DD; anything else comes back trimmed, unchanged.
 */
export function normalizeBirthday(raw: string): string {
  const s = raw.trim();
  const pad = (v: string) => v.padStart(2, '0');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  return s;
}

/**
 * Age in whole years from a YYYY-MM-DD birthday, or null if it isn't a real date.
 * Uses Y/M/D parts and the device's local "today": new Date('YYYY-MM-DD') is UTC
 * midnight and the UTC calendar flips hours before/after local midnight, so a user
 * could pass the 13+ gate the evening before their 13th birthday (US) or fail it on
 * the day (Asia). Web and iOS both use this one function.
 */
export function ageFromBirthday(birthday: string | null | undefined, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizeBirthday(String(birthday ?? '').slice(0, 10)));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  let age = now.getFullYear() - y;
  const beforeBirthday = now.getMonth() < mo - 1 || (now.getMonth() === mo - 1 && now.getDate() < d);
  if (beforeBirthday) age--;
  return age;
}

export const ONBOARDING_UNDER_AGE_ERROR = `You must be at least ${ONBOARDING_MIN_AGE} years old`;

/**
 * Neutral age screen (FTC COPPA FAQ D.7/H.3): once someone is blocked for being under 13,
 * the device remembers it so they can't just go back and type an older birthday.
 */
export const AGE_GATE_LOCK_KEY = 'synth_age_gate_blocked';
export const AGE_GATE_LOCKED_ERROR = "Sorry, you can't create a Synth account right now.";

/**
 * users.* age columns written when a birthday is saved, same on web and iOS.
 * age_verified is false: a typed birthday is self-declared, not verified (that would
 * need Apple's Declared Age Range or an ID/credit-card check). Under-18 accounts get
 * parental controls and restricted DMs; adults' own settings are left alone.
 */
export function ageColumnsFromBirthday(birthday: string, now: Date = new Date()): {
  age_verified: false;
  is_minor: boolean;
  parental_controls_enabled?: true;
  dm_restricted?: true;
} {
  const age = ageFromBirthday(birthday, now);
  const isMinor = age !== null && age < 18;
  return isMinor
    ? { age_verified: false, is_minor: true, parental_controls_enabled: true, dm_restricted: true }
    : { age_verified: false, is_minor: false };
}

export const RESERVED_USERNAMES: readonly string[] = [
  'admin',
  'administrator',
  'support',
  'help',
  'root',
  'system',
  'api',
  'www',
  'mail',
  'email',
  'postmaster',
  'noreply',
  'no-reply',
  'test',
  'testing',
  'null',
  'undefined',
  'delete',
  'remove',
  'moderator',
  'mod',
  'staff',
  'team',
  'official',
  'verify',
  'verified',
];

export function validateOnboardingProfile(
  input: OnboardingProfileInput,
  now: Date = new Date()
): { ok: boolean; errors: Partial<Record<OnboardingField, string>> } {
  const errors: Partial<Record<OnboardingField, string>> = {};

  if (!input.name?.trim()) errors.name = 'Please enter your name';

  const username = input.username?.trim() ?? '';
  if (!username) errors.username = 'Username is required';
  else if (!USERNAME_RE.test(username)) errors.username = `Use ${USERNAME_RULE_HINT}`;
  else if (RESERVED_USERNAMES.includes(username)) errors.username = 'This username is reserved and cannot be used';

  const birthday = input.birthday?.trim() ?? '';
  if (!birthday) errors.birthday = 'Birthday is required';
  else {
    const age = ageFromBirthday(birthday, now);
    if (age === null) errors.birthday = 'Enter a real date for your birthday';
    else if (age < ONBOARDING_MIN_AGE) errors.birthday = ONBOARDING_UNDER_AGE_ERROR;
    else if (age > 120) errors.birthday = 'Enter a valid birthday';
  }

  if (!input.acquisitionSource) errors.acquisitionSource = 'Please select where you heard about Synth';

  if ((input.bio?.length ?? 0) > ONBOARDING_BIO_MAX) errors.bio = `Bio must be ${ONBOARDING_BIO_MAX} characters or less`;

  return { ok: Object.keys(errors).length === 0, errors };
}

/**
 * Values the signup trigger seeds into users.name (metadata name, else email prefix,
 * else 'Synth User'): not the person's own choice, so the name field starts blank.
 */
export function isPlaceholderName(name: string | null | undefined, email?: string | null): boolean {
  const n = name?.trim() ?? '';
  if (!n || n === 'Synth User') return true;
  const prefix = email?.split('@')[0]?.trim();
  return !!prefix && n.toLowerCase() === prefix.toLowerCase();
}

/**
 * Usernames the signup trigger seeds that the person never chose: the 'user_<8 hex>'
 * fallback, and the random Apple "Hide My Email" relay prefix (e.g. '44zjpry9tb').
 * Onboarding treats these as empty so it suggests one from the person's name instead.
 */
export function isPlaceholderUsername(username: string | null | undefined, email?: string | null): boolean {
  const u = username?.trim().toLowerCase() ?? '';
  if (!u || /^user_[0-9a-f]{8}$/.test(u)) return true;
  const [local, domain] = (email ?? '').trim().toLowerCase().split('@');
  return domain === 'privaterelay.appleid.com' && u === local;
}
