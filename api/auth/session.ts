/**
 * Single Hobby-plan entry for the mobile -> web session bridge.
 *
 * Was two functions (api/auth/bridge-session.ts mints a one-time code, redeem-session.ts
 * exchanges it for real tokens). Adding them took the repo to 14 Serverless Functions and
 * Vercel's Hobby plan caps a deployment at 12, so the whole deploy failed and neither
 * endpoint ever went live. The bodies now live in api/_lib/auth/ (not counted as functions)
 * and this file dispatches to them, the same way api/ai-scene-guides.ts does.
 *
 * The original URLs are preserved by rewrites in vercel.json:
 *   /api/auth/bridge-session -> /api/auth/session?job=bridge
 *   /api/auth/redeem-session -> /api/auth/session?job=redeem
 *   /api/auth/send-email -> /api/auth/session?job=send-email
 *   /api/partner/link/{start,redeem,complete,revoke} -> /api/auth/session?job=link-*
 *     (partner account connections, see partnerLink.ts)
 *   job=contact-email-send / contact-email-confirm: Settings contact email (contactEmail.ts)
 * so mobile (streamingSyncActions.withSessionHash) and web (StreamingStatsPage) keep
 * calling the paths they already call.
 *
 * bodyParser is off so the Auth Send Email Hook can verify Standard Webhooks against the
 * exact request bytes. Other jobs parse JSON manually below.
 */

import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { LinkJob } from '../_lib/auth/partnerLink.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

type Job = 'bridge' | 'redeem' | 'send-email' | 'contact-email-send' | 'contact-email-confirm' | LinkJob;

const LINK_JOBS: LinkJob[] = ['link-start', 'link-redeem', 'link-complete', 'link-revoke'];

function queryJob(req: VercelRequest): string {
  const raw = req.query.job;
  return String(Array.isArray(raw) ? raw[0] : raw || '').trim();
}

function pathOf(req: VercelRequest): string {
  const url = String(req.url || '');
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    return url.split('?')[0] || '';
  }
}

function resolveJob(req: VercelRequest): Job | null {
  const q = queryJob(req);
  if (q === 'bridge' || q === 'redeem' || q === 'send-email' || q === 'contact-email-send' || q === 'contact-email-confirm') return q;
  if ((LINK_JOBS as string[]).includes(q)) return q as LinkJob;

  const path = pathOf(req);
  if (path.includes('bridge-session')) return 'bridge';
  if (path.includes('redeem-session')) return 'redeem';
  if (path.includes('send-email')) return 'send-email';
  const link = path.match(/partner\/link\/(start|redeem|complete|revoke)/);
  if (link) return `link-${link[1]}` as LinkJob;

  return null;
}

async function attachRawBody(req: VercelRequest): Promise<void> {
  if (typeof (req as { rawBody?: string }).rawBody === 'string') return;
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    const raw = typeof req.body === 'string' ? req.body : req.body.toString('utf8');
    (req as { rawBody?: string }).rawBody = raw;
    try {
      req.body = raw ? JSON.parse(raw) : {};
    } catch {
      req.body = {};
    }
    return;
  }
  if (req.body && typeof req.body === 'object') {
    (req as { rawBody?: string }).rawBody = JSON.stringify(req.body);
    return;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  (req as { rawBody?: string }).rawBody = raw;
  try {
    req.body = raw ? JSON.parse(raw) : {};
  } catch {
    req.body = {};
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  await attachRawBody(req);
  const job = resolveJob(req);

  if (job === 'bridge') {
    const { default: bridgeSession } = await import('../_lib/auth/bridgeSession.js');
    return bridgeSession(req, res);
  }
  if (job === 'redeem') {
    const { default: redeemSession } = await import('../_lib/auth/redeemSession.js');
    return redeemSession(req, res);
  }
  if (job === 'send-email') {
    const { default: sendEmailHook } = await import('../_lib/auth/sendEmailHook.js');
    return sendEmailHook(req, res);
  }
  if (job === 'contact-email-send' || job === 'contact-email-confirm') {
    const { default: contactEmail } = await import('../_lib/auth/contactEmail.js');
    return contactEmail(req, res, job === 'contact-email-send' ? 'send' : 'confirm');
  }
  if (job && (LINK_JOBS as string[]).includes(job)) {
    const { default: partnerLink } = await import('../_lib/auth/partnerLink.js');
    return partnerLink(req, res, job as LinkJob);
  }

  // No implicit default here: minting and redeeming a session are not interchangeable,
  // and guessing wrong would be a security question rather than a convenience.
  res.setHeader('Content-Type', 'application/json');
  return res.status(400).json({
    error: 'Unknown job. Expected job=bridge, job=redeem, job=send-email, job=contact-email-* or job=link-*.',
  });
}
