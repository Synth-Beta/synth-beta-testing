/**
 * Contact email confirmation (Settings on web and mobile).
 *
 *   POST /api/auth/session?job=contact-email-send     Bearer <access token>
 *     Emails a confirm link to the caller's saved users.contact_email.
 *   GET  /api/auth/session?job=contact-email-confirm&u=&e=&x=&s=
 *     Shows a "Confirm email" button only. Mail link scanners follow GETs, so a GET
 *     must never confirm an address nobody clicked.
 *   POST same URL (the button)
 *     Marks it confirmed if it is still the saved address. users.delivery_email then
 *     switches to it (migration 20261221200100), so every sender uses it.
 *
 * The link is an HMAC over user, address and expiry: no token table. Changing the address
 * clears the confirmation in the DB trigger, so an old link can't confirm a new address.
 * Sends are limited per user: one a minute, MAX_SENDS_PER_DAY per rolling 24h, whatever the
 * address (the send clock survives address changes, migration 20261221210000).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

const LINK_TTL_MS = 48 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_SENDS_PER_DAY = 5;
// Fixed host for the link: request headers are caller-controlled.
export const CONFIRM_ORIGIN = 'https://join.getsynth.app';

type SendClock = {
  contact_email_verify_sent_at?: string | null;
  contact_email_verify_day_start?: string | null;
  contact_email_verify_day_count?: number | null;
};

/** Cooldown + daily cap. Returns the error to show, or the columns to write when a send is allowed. */
export const claimContactEmailSend = (
  row: SendClock,
  now = Date.now(),
): { error: string } | { patch: { contact_email_verify_sent_at: string; contact_email_verify_day_start: string; contact_email_verify_day_count: number } } => {
  const lastSent = row.contact_email_verify_sent_at ? Date.parse(row.contact_email_verify_sent_at) : 0;
  if (now - lastSent < RESEND_COOLDOWN_MS) {
    return { error: 'A confirmation email was just sent. Try again in a minute.' };
  }
  const dayStart = row.contact_email_verify_day_start ? Date.parse(row.contact_email_verify_day_start) : 0;
  const newDay = now - dayStart >= DAY_MS;
  const count = newDay ? 0 : row.contact_email_verify_day_count ?? 0;
  if (count >= MAX_SENDS_PER_DAY) {
    return { error: 'Too many confirmation emails today. Try again tomorrow.' };
  }
  const iso = new Date(now).toISOString();
  return {
    patch: {
      contact_email_verify_sent_at: iso,
      contact_email_verify_day_start: newDay ? iso : row.contact_email_verify_day_start!,
      contact_email_verify_day_count: count + 1,
    },
  };
};

/** Give the send back only when Brevo definitely refused it; a timeout or 5xx may still deliver. */
export const shouldReleaseSend = (e: unknown): boolean =>
  e instanceof Error && e.name === 'DeliveryRejectedError';

export const confirmLink = (secret: string, userId: string, email: string, exp: number): string =>
  `${CONFIRM_ORIGIN}/api/auth/session?job=contact-email-confirm` +
  `&u=${encodeURIComponent(userId)}&e=${encodeURIComponent(email)}&x=${exp}&s=${signContactEmail(secret, userId, email, exp)}`;

export const signContactEmail = (secret: string, userId: string, email: string, expiresAt: number): string =>
  createHmac('sha256', secret)
    .update(`contact-email-verify:${userId}:${email.trim().toLowerCase()}:${expiresAt}`)
    .digest('hex');

export const contactEmailLinkValid = (
  secret: string,
  p: { u: string; e: string; x: string; s: string },
  now = Date.now(),
): boolean => {
  const exp = Number(p.x);
  if (!p.u || !p.e || !p.s || !Number.isFinite(exp) || exp < now) return false;
  const expected = Buffer.from(signContactEmail(secret, p.u, p.e, exp));
  const given = Buffer.from(p.s);
  return expected.length === given.length && timingSafeEqual(expected, given);
};

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const page = (title: string, body: string, extra = '') =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>` +
  `<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;max-width:480px;margin:64px auto;padding:0 20px;color:#171717;">` +
  `<h1 style="font-size:22px;">${title}</h1><p style="font-size:16px;line-height:1.55;color:#414550;">${body}</p>${extra}` +
  `<p><a href="https://getsynth.app" style="color:#d42185;font-weight:700;">Open Synth</a></p></body></html>`;

/** The GET page: a button that POSTs the same signed params. */
export const confirmPage = (p: { u: string; e: string; x: string; s: string }) => {
  const action =
    `/api/auth/session?job=contact-email-confirm&u=${encodeURIComponent(p.u)}` +
    `&e=${encodeURIComponent(p.e)}&x=${encodeURIComponent(p.x)}&s=${encodeURIComponent(p.s)}`;
  return page(
    'Confirm your contact email',
    `Tap the button to get Synth emails at ${esc(p.e)}.`,
    `<form method="post" action="${esc(action)}"><button type="submit" style="background:#d42185;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:16px;font-weight:700;cursor:pointer;">Confirm email</button></form>`,
  );
};

const one = (v: unknown) => String(Array.isArray(v) ? v[0] : v ?? '');

export default async function contactEmail(req: VercelRequest, res: VercelResponse, job: 'send' | 'confirm') {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.NEWSLETTER_UNSUBSCRIBE_SECRET;
  const brevoKey = process.env.BREVO_API_KEY;
  if (!url || !serviceKey || !secret || !brevoKey) {
    return res.status(500).json({ error: 'Server configuration error' });
  }
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (job === 'confirm') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const p = { u: one(req.query.u), e: one(req.query.e).trim().toLowerCase(), x: one(req.query.x), s: one(req.query.s) };
    if (!contactEmailLinkValid(secret, p)) {
      return res.status(400).send(page('Link expired', 'This link is invalid or expired. Open Synth Settings and save your contact email again to get a new one.'));
    }
    if (req.method === 'GET' || req.method === 'HEAD') return res.status(200).send(confirmPage(p));
    if (req.method !== 'POST') return res.status(405).send(page('Not allowed', 'Open the link from your email.'));
    const { data: row } = await db.from('users').select('contact_email').eq('user_id', p.u).maybeSingle();
    if ((row?.contact_email ?? '').trim().toLowerCase() !== p.e) {
      return res.status(410).send(page('Link no longer valid', 'Your contact email changed after this link was sent.'));
    }
    const { error } = await db
      .from('users')
      .update({ contact_email_verified_at: new Date().toISOString() })
      .eq('user_id', p.u)
      .eq('contact_email', row!.contact_email);
    if (error) return res.status(500).send(page('Something went wrong', 'Please try the link again.'));
    return res.status(200).send(page('Email confirmed', 'Synth emails will now go to this address.'));
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Missing bearer token' });
  const { data: userData, error: userError } = await db.auth.getUser(token);
  const userId = userData?.user?.id;
  if (userError || !userId) return res.status(401).json({ error: 'Invalid token' });

  const { data: row, error: rowError } = await db
    .from('users')
    .select('contact_email, contact_email_verified_at, contact_email_verify_sent_at, contact_email_verify_day_start, contact_email_verify_day_count')
    .eq('user_id', userId)
    .maybeSingle();
  if (rowError) {
    console.error('[contact-email] users read failed:', rowError.message);
    return res.status(500).json({ error: 'Could not send the confirmation email. Try again later.' });
  }
  const email = (row?.contact_email ?? '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'No contact email saved.' });
  if (row?.contact_email_verified_at) return res.status(200).json({ ok: true, alreadyVerified: true });
  const claim = claimContactEmailSend(row!);
  if ('error' in claim) return res.status(429).json({ error: claim.error });
  // Claim before sending, only if nobody else claimed since we read, so two quick taps send one email.
  const prevSent = row!.contact_email_verify_sent_at;
  let claimQuery = db.from('users').update(claim.patch).eq('user_id', userId).eq('contact_email', row!.contact_email);
  claimQuery = prevSent ? claimQuery.eq('contact_email_verify_sent_at', prevSent) : claimQuery.is('contact_email_verify_sent_at', null);
  const { data: claimed } = await claimQuery.select('user_id');
  if (!claimed?.length) return res.status(409).json({ error: 'Contact email changed or a link was just sent. Try again in a minute.' });

  const exp = Date.now() + LINK_TTL_MS;
  const link = confirmLink(secret, userId, email, exp);

  const [{ sendBrevoNewsletter }, { simpleAuthEmail }] = await Promise.all([
    import('../brevoNewsletter.js'),
    import('./sendEmailHook.js'),
  ]);
  const { subject, html } = simpleAuthEmail({
    title: 'Confirm your contact email',
    body: 'Tap the button to start getting Synth emails at this address.',
    ctaLabel: 'Confirm email',
    confirmationUrl: link,
    email,
  });
  try {
    await sendBrevoNewsletter(brevoKey, {
      to: email,
      subject,
      html,
      unsubscribeUrl: 'https://getsynth.app',
      deliveryKey: `contact-verify:${userId}:${exp}`,
      senderName: 'Synth',
      tag: 'synth-auth',
    });
  } catch (e) {
    console.error('[contact-email] send failed:', e instanceof Error ? e.message : e);
    if (shouldReleaseSend(e)) {
      // Brevo refused it, so nothing went out: give the send back so the user can retry now.
      await db
        .from('users')
        .update({
          contact_email_verify_sent_at: prevSent ?? null,
          contact_email_verify_day_start: row!.contact_email_verify_day_start ?? null,
          contact_email_verify_day_count: row!.contact_email_verify_day_count ?? 0,
        })
        .eq('user_id', userId);
    }
    return res.status(502).json({ error: 'Could not send the confirmation email. Try again later.' });
  }
  return res.status(200).json({ ok: true, sentTo: email });
}
