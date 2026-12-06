/**
 * Synth welcome / confirm-signup email: approved HTML with Lauren's live public
 * profile URL + avatar substituted at send time (Supabase Auth templates cannot
 * look up another user).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const WELCOME_PLACEHOLDER_AVATAR = '__SYNTH_LAUREN_AVATAR_URL__';
export const WELCOME_PLACEHOLDER_PROFILE = '__SYNTH_LAUREN_PROFILE_URL__';
export const WELCOME_LAUREN_USERNAME = 'lauren';
export const WELCOME_EMAIL_SUBJECT = 'Welcome to Synth';

/** Public initials fallback hosted on getsynth.app (same pattern as Tej asset). */
export const LAUREN_INITIALS_FALLBACK_URL =
  'https://getsynth.app/email-assets/lauren-pesce-initials.png';

export const JOIN_SYNTH_ORIGIN = 'https://join.getsynth.app';

export type LaurenWelcomeProfile = {
  userId: string;
  username: string;
  name: string | null;
  avatarUrl: string | null;
  profileUrl: string;
  avatarUrlForEmail: string;
};

const TEMPLATE_CANDIDATES = [
  join(process.cwd(), 'api/_lib/auth/templates/synth-welcome.html'),
  join(process.cwd(), 'apps/admin/email-templates/synth-welcome.html'),
  join(process.cwd(), 'synth-welcome-updated.html'),
];

export const loadWelcomeTemplateHtml = (): string => {
  for (const path of TEMPLATE_CANDIDATES) {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      // try next
    }
  }
  throw new Error('Welcome email template synth-welcome.html was not found.');
};

export const isPublicHttpUrl = (value: string | null | undefined): value is string => {
  if (!value || typeof value !== 'string') return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

export const buildLaurenProfileUrl = (username = WELCOME_LAUREN_USERNAME) =>
  `${JOIN_SYNTH_ORIGIN}/u/${encodeURIComponent(username.trim().toLowerCase().replace(/^@+/, ''))}`;

export const resolveAvatarUrlForEmail = (avatarUrl: string | null | undefined): string =>
  isPublicHttpUrl(avatarUrl) ? avatarUrl.trim() : LAUREN_INITIALS_FALLBACK_URL;

export async function loadLaurenWelcomeProfile(
  db: SupabaseClient,
): Promise<LaurenWelcomeProfile> {
  const { data, error } = await db
    .from('users')
    .select('user_id, username, name, avatar_url')
    .eq('username', WELCOME_LAUREN_USERNAME)
    .maybeSingle();

  if (error) throw new Error(`Failed to load @lauren profile: ${error.message}`);
  if (!data?.user_id) {
    throw new Error('Welcome email requires users.username = lauren (Lauren Pesce).');
  }

  const username = String(data.username || WELCOME_LAUREN_USERNAME)
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
  const avatarUrl = typeof data.avatar_url === 'string' ? data.avatar_url : null;

  return {
    userId: data.user_id,
    username: username || WELCOME_LAUREN_USERNAME,
    name: typeof data.name === 'string' ? data.name : null,
    avatarUrl,
    profileUrl: buildLaurenProfileUrl(username || WELCOME_LAUREN_USERNAME),
    avatarUrlForEmail: resolveAvatarUrlForEmail(avatarUrl),
  };
}

export const assertNoWelcomePlaceholders = (html: string) => {
  if (html.includes(WELCOME_PLACEHOLDER_AVATAR) || html.includes(WELCOME_PLACEHOLDER_PROFILE)) {
    throw new Error('Welcome email still contains unresolved Lauren placeholders.');
  }
  if (/__SYNTH_[A-Z0-9_]+__/.test(html)) {
    throw new Error('Welcome email still contains unresolved __SYNTH_*__ placeholders.');
  }
};

export const renderWelcomeEmailHtml = (input: {
  templateHtml: string;
  confirmationUrl: string;
  recipientEmail: string;
  lauren: Pick<LaurenWelcomeProfile, 'profileUrl' | 'avatarUrlForEmail'>;
}): string => {
  let html = input.templateHtml;
  html = html.split(WELCOME_PLACEHOLDER_PROFILE).join(input.lauren.profileUrl);
  html = html.split(WELCOME_PLACEHOLDER_AVATAR).join(input.lauren.avatarUrlForEmail);
  // GoTrue-style tokens from the approved template.
  html = html.split('{{ .ConfirmationURL }}').join(input.confirmationUrl);
  html = html.split('{{ .Email }}').join(input.recipientEmail);
  assertNoWelcomePlaceholders(html);
  if (html.includes('{{ .') || html.includes('{{.')) {
    throw new Error('Welcome email still contains unresolved Go template tokens.');
  }
  return html;
};

export const createServiceClient = () => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service credentials are not configured.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
