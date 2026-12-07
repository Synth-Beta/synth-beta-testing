/**
 * Security-sensitive randomness and comparisons, for web, mobile and serverless code.
 *
 * Math.random is predictable (its state can be recovered from a few outputs), so it must
 * never produce OAuth state, PKCE verifiers, invite/reset codes or anything else that
 * grants access. Use these instead.
 */

const ALPHANUMERIC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function cryptoObj(): Crypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.getRandomValues) throw new Error('Secure random number generator unavailable');
  return c;
}

/**
 * Uniform random string from `alphabet` (default A-Z a-z 0-9). Rejection sampling,
 * so no character is more likely than another (no modulo bias).
 */
export function secureRandomString(length: number, alphabet: string = ALPHANUMERIC): string {
  if (!Number.isInteger(length) || length < 0) throw new RangeError('length must be a non-negative integer');
  if (alphabet.length < 2 || alphabet.length > 256) throw new RangeError('alphabet must have 2-256 characters');
  const limit = 256 - (256 % alphabet.length);
  const out: string[] = [];
  // getRandomValues accepts at most 65,536 bytes per call.
  const buf = new Uint8Array(Math.min(65536, Math.max(16, length * 2)));
  while (out.length < length) {
    cryptoObj().getRandomValues(buf);
    for (let i = 0; i < buf.length && out.length < length; i++) {
      if (buf[i] < limit) out.push(alphabet[buf[i] % alphabet.length]);
    }
  }
  return out.join('');
}

/**
 * Compares two strings in time that depends only on their lengths, not on where they
 * first differ, so a secret can't be guessed one character at a time by timing.
 * (Server code can use crypto.timingSafeEqual; this works in browsers and React Native.)
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}
