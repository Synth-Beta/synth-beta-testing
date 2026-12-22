/**
 * Supabase Auth Send Email Hook — substitutes Lauren profile placeholders in the
 * welcome template and sends via Brevo. Preserves confirmation token URLs.
 *
 * Dashboard: Authentication → Hooks → Send Email → HTTPS endpoint
 *   https://join.getsynth.app/api/auth/send-email
 * Secret env on Vercel: SEND_EMAIL_HOOK_SECRET=v1,whsec_...
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sendBrevoNewsletter, DeliveryRejectedError, DeliveryUncertainError } from '../brevoNewsletter.js';
import { verifyStandardWebhook } from './standardWebhook.js';
import {
  WELCOME_EMAIL_SUBJECT,
  createServiceClient,
  loadLaurenWelcomeProfile,
  loadWelcomeTemplateHtml,
  renderWelcomeEmailHtml,
} from './welcomeEmail.js';

type EmailData = {
  token?: string;
  token_hash?: string;
  redirect_to?: string;
  email_action_type?: string;
  site_url?: string;
  token_new?: string;
  token_hash_new?: string;
  old_email?: string;
};

type HookUser = {
  email?: string;
  new_email?: string;
  user_metadata?: Record<string, unknown>;
};

const AUTH_SENDER = { name: 'Synth', email: 'synth.no.reply@getsynth.app' } as const;

const readRawBody = (req: VercelRequest): string => {
  const rawBody = (req as { rawBody?: string }).rawBody;
  if (typeof rawBody === 'string') return rawBody;
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (req.body == null) return '';
  return JSON.stringify(req.body);
};

const supabaseProjectUrl = () => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (!url) throw new Error('SUPABASE_URL is not configured.');
  return url.replace(/\/+$/, '');
};

export const buildConfirmationUrl = (emailData: EmailData, tokenHash?: string): string => {
  const hash = (tokenHash || emailData.token_hash || '').trim();
  const type = (emailData.email_action_type || 'signup').trim();
  const redirectTo = (emailData.redirect_to || '').trim();
  if (!hash) throw new Error('Missing confirmation token_hash.');
  const params = new URLSearchParams({
    token: hash,
    type,
    redirect_to: redirectTo || 'https://join.getsynth.app/',
  });
  return `${supabaseProjectUrl()}/auth/v1/verify?${params.toString()}`;
};

const escapeHtml = (value: string) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const simpleAuthEmail = (opts: {
  title: string;
  body: string;
  ctaLabel: string;
  confirmationUrl: string;
  email: string;
}): { subject: string; html: string } => {
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#171717;">
<table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" style="max-width:600px;width:100%;background:#fff;border-radius:12px;">
<tr><td style="padding:28px 32px;">
<div style="font-size:22px;font-weight:800;margin-bottom:12px;">${escapeHtml(opts.title)}</div>
<p style="font-size:16px;line-height:1.55;color:#414550;">${escapeHtml(opts.body)}</p>
<p style="margin:24px 0;"><a href="${escapeHtml(opts.confirmationUrl)}" style="display:inline-block;background:#d42185;color:#fff;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:999px;">${escapeHtml(opts.ctaLabel)}</a></p>
<p style="font-size:13px;color:#7a7f89;">Sent to ${escapeHtml(opts.email)}. If this wasn't you, ignore this email.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject: opts.title, html };
};

const subjectForAction = (action: string): string => {
  switch (action) {
    case 'signup':
      return WELCOME_EMAIL_SUBJECT;
    case 'recovery':
      return 'Reset your Synth password';
    case 'magiclink':
      return 'Your Synth sign-in link';
    case 'invite':
      return "You've been invited to Synth";
    case 'email_change':
      return 'Confirm your new email on Synth';
    case 'reauthentication':
      return 'Your Synth verification code';
    default:
      return 'Synth account notice';
  }
};

async function buildEmail(user: HookUser, emailData: EmailData): Promise<{
  to: string;
  subject: string;
  html: string;
  deliveryKey: string;
}> {
  const action = String(emailData.email_action_type || 'signup');
  const to = String(user.email || '').trim().toLowerCase();
  if (!to || !to.includes('@')) throw new Error('Hook payload missing user.email.');

  if (action === 'signup' || action === 'invite') {
    const confirmationUrl = buildConfirmationUrl(emailData);
    let html: string;
    try {
      const db = createServiceClient();
      const lauren = await loadLaurenWelcomeProfile(db);
      html = renderWelcomeEmailHtml({
        templateHtml: loadWelcomeTemplateHtml(),
        confirmationUrl,
        recipientEmail: to,
        lauren,
      });
    } catch (e) {
      // A missing @lauren row or template must not block every signup: send a plain confirm email.
      console.error('[auth/send-email] welcome template failed, using plain email:', e);
      html = simpleAuthEmail({
        title: 'Confirm your Synth account',
        body: 'Tap the button below to confirm your email and start finding shows.',
        ctaLabel: 'Confirm my account',
        confirmationUrl,
        email: to,
      }).html;
    }
    return {
      to,
      subject: WELCOME_EMAIL_SUBJECT,
      html,
      deliveryKey: `auth:${action}:${to}:${(emailData.token_hash || '').slice(0, 12)}`,
    };
  }

  if (action === 'reauthentication') {
    const token = String(emailData.token || '').trim();
    const html = `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;padding:24px;">
<p style="font-size:18px;font-weight:700;">Your Synth verification code</p>
<p style="font-size:32px;font-weight:800;letter-spacing:4px;">${escapeHtml(token)}</p>
<p style="color:#7a7f89;font-size:13px;">Sent to ${escapeHtml(to)}.</p>
</body></html>`;
    return {
      to,
      subject: subjectForAction(action),
      html,
      deliveryKey: `auth:reauth:${to}:${token.slice(0, 6)}`,
    };
  }

  const confirmationUrl = buildConfirmationUrl(emailData);
  const copy =
    action === 'recovery'
      ? {
          title: 'Reset your Synth password',
          body: 'We received a request to reset your password. Tap below to choose a new one.',
          ctaLabel: 'Reset password',
        }
      : action === 'magiclink'
        ? {
            title: 'Sign in to Synth',
            body: 'Use this one-time link to sign in. It expires shortly.',
            ctaLabel: 'Sign in',
          }
        : action === 'email_change'
          ? {
              title: 'Confirm your new email',
              body: 'Confirm this address to finish updating your Synth account email.',
              ctaLabel: 'Confirm email',
            }
          : {
              title: subjectForAction(action),
              body: 'Continue in Synth using the button below.',
              ctaLabel: 'Continue',
            };

  const { subject, html } = simpleAuthEmail({
    ...copy,
    confirmationUrl,
    email: to,
  });
  return {
    to,
    subject,
    html,
    deliveryKey: `auth:${action}:${to}:${(emailData.token_hash || '').slice(0, 12)}`,
  };
}

export default async function sendEmailHook(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const hookSecret = process.env.SEND_EMAIL_HOOK_SECRET;
  const brevoKey = process.env.BREVO_API_KEY;
  if (!hookSecret) return res.status(500).json({ error: 'SEND_EMAIL_HOOK_SECRET is not configured.' });
  if (!brevoKey) return res.status(500).json({ error: 'BREVO_API_KEY is not configured.' });

  const payload = readRawBody(req);
  try {
    verifyStandardWebhook(payload, req.headers as Record<string, string | string[] | undefined>, hookSecret);
  } catch (error) {
    return res.status(401).json({
      error: {
        http_code: 401,
        message: error instanceof Error ? error.message : 'Unauthorized',
      },
    });
  }

  let parsed: { user?: HookUser; email_data?: EmailData };
  try {
    parsed = JSON.parse(payload) as { user?: HookUser; email_data?: EmailData };
  } catch {
    return res.status(400).json({ error: { http_code: 400, message: 'Invalid JSON payload.' } });
  }

  try {
    const email = await buildEmail(parsed.user || {}, parsed.email_data || {});
    await sendBrevoNewsletter(brevoKey, {
      to: email.to,
      subject: email.subject,
      html: email.html,
      // Auth mail has no list-unsubscribe; Brevo still accepts the header pointing at the site.
      unsubscribeUrl: 'https://getsynth.app',
      deliveryKey: email.deliveryKey,
      senderName: AUTH_SENDER.name,
      tag: 'synth-auth',
    });
    return res.status(200).json({});
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to send auth email.';
    const uncertain = error instanceof DeliveryUncertainError;
    const rejected = error instanceof DeliveryRejectedError;
    console.error('[auth/send-email]', message);
    return res.status(uncertain ? 500 : rejected ? 500 : 500).json({
      error: { http_code: 500, message },
    });
  }
}
