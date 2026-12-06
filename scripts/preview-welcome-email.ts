/**
 * Renders the welcome email with live @lauren avatar/profile (no send).
 *
 *   npx tsx scripts/preview-welcome-email.ts [out.html]
 */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import {
  loadWelcomeTemplateHtml,
  renderWelcomeEmailHtml,
  loadLaurenWelcomeProfile,
  LAUREN_INITIALS_FALLBACK_URL,
} from '../api/_lib/auth/welcomeEmail.ts';

const envPath = '.env.local';
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')];
    }),
);

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const key =
  env.SUPABASE_SERVICE_ROLE_KEY ||
  env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error('Need SUPABASE_URL (or VITE_SUPABASE_URL) and a Supabase key in .env.local');
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const lauren = await loadLaurenWelcomeProfile(db);
const html = renderWelcomeEmailHtml({
  templateHtml: loadWelcomeTemplateHtml(),
  confirmationUrl: 'https://example.supabase.co/auth/v1/verify?token=preview&type=signup&redirect_to=https%3A%2F%2Fjoin.getsynth.app%2F',
  recipientEmail: 'preview@example.com',
  lauren,
});

const out = process.argv[2] || 'welcome-email-preview.html';
fs.writeFileSync(out, html);
console.log(`Wrote ${out}`);
console.log(`profile: ${lauren.profileUrl}`);
console.log(`avatar:  ${lauren.avatarUrlForEmail}`);
console.log(
  lauren.avatarUrlForEmail === LAUREN_INITIALS_FALLBACK_URL
    ? '(using initials fallback — no public avatar_url on @lauren)'
    : '(using live users.avatar_url for @lauren)',
);
if (html.includes('__SYNTH_')) {
  console.error('FAIL: placeholders still present');
  process.exit(1);
}
