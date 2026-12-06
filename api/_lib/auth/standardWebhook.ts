/**
 * Minimal Standard Webhooks verifier (Supabase Auth Hooks).
 * Secret format from dashboard: v1,whsec_<base64>
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const headerValue = (
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string => {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(raw)) return String(raw[0] ?? '');
  return String(raw ?? '');
};

export const parseSendEmailHookSecret = (raw: string | null | undefined): Buffer => {
  const value = String(raw ?? '').trim();
  if (!value) throw new Error('SEND_EMAIL_HOOK_SECRET is not configured.');
  const base64 = value.includes('whsec_') ? value.replace(/^v1,/, '').replace(/^whsec_/, '') : value;
  const key = Buffer.from(base64, 'base64');
  if (!key.length) throw new Error('SEND_EMAIL_HOOK_SECRET is invalid.');
  return key;
};

export const verifyStandardWebhook = (
  payload: string,
  headers: Record<string, string | string[] | undefined>,
  secretRaw: string,
  options?: { maxSkewSeconds?: number },
): void => {
  const key = parseSendEmailHookSecret(secretRaw);
  const id = headerValue(headers, 'webhook-id');
  const timestamp = headerValue(headers, 'webhook-timestamp');
  const signatureHeader = headerValue(headers, 'webhook-signature');
  if (!id || !timestamp || !signatureHeader) {
    throw new Error('Missing Standard Webhooks signature headers.');
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) throw new Error('Invalid webhook timestamp.');
  const skew = Math.abs(Date.now() / 1000 - ts);
  const maxSkew = options?.maxSkewSeconds ?? 300;
  if (skew > maxSkew) throw new Error('Webhook timestamp is outside the allowed skew.');

  const signed = `${id}.${timestamp}.${payload}`;
  const expected = createHmac('sha256', key).update(signed, 'utf8').digest('base64');
  const candidates = signatureHeader
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.startsWith('v1,') ? part.slice(3) : part))
    .filter(Boolean);

  const expectedBuf = Buffer.from(expected);
  const ok = candidates.some((candidate) => {
    try {
      const got = Buffer.from(candidate);
      return got.length === expectedBuf.length && timingSafeEqual(got, expectedBuf);
    } catch {
      return false;
    }
  });
  if (!ok) throw new Error('Invalid webhook signature.');
};
