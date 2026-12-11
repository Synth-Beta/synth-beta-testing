import { useEffect, useState } from 'react';
import { MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RESEND_COOLDOWN_SECONDS, formatCooldown, mailboxShortcutForEmail } from '@synth/shared';

const FONT = { fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif' } as const;

export type ResendResult = { ok: boolean; message?: string; retryAfterSeconds?: number };

interface EmailVerificationPendingProps {
  email: string;
  /** Shown above the body when they arrived here from sign-in rather than sign-up. */
  notice?: string | null;
  /** Seconds before Resend unlocks; an email was just sent. */
  initialCooldownSeconds: number;
  onResend: () => Promise<ResendResult>;
  onChangeEmail: () => void;
  onSignIn: () => void;
}

export function EmailVerificationPending({
  email,
  notice,
  initialCooldownSeconds,
  onResend,
  onChangeEmail,
  onSignIn,
}: EmailVerificationPendingProps) {
  const [cooldownUntil, setCooldownUntil] = useState(() => Date.now() + initialCooldownSeconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const remaining = Math.max(0, (cooldownUntil - now) / 1000);
  const mailbox = mailboxShortcutForEmail(email);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const handleResend = async () => {
    setSending(true);
    setStatus(null);
    const result = await onResend();
    setSending(false);
    setNow(Date.now());
    if (result.ok) {
      setCooldownUntil(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
      setStatus({ tone: 'success', text: 'Sent. Check your inbox for the new link.' });
    } else {
      if (result.retryAfterSeconds) setCooldownUntil(Date.now() + result.retryAfterSeconds * 1000);
      setStatus({ tone: 'error', text: result.message ?? "We couldn't resend the email. Please try again." });
    }
  };

  return (
    <div className="py-2 text-center" style={FONT} aria-live="polite">
      <div
        className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full"
        style={{ background: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)' }}
        aria-hidden
      >
        <MailCheck className="h-8 w-8" strokeWidth={1.75} />
      </div>

      <h2 className="text-[28px] font-semibold leading-[1.2] mb-3" style={{ color: 'var(--neutral-900)' }}>
        You're almost in!
      </h2>

      {notice ? (
        <p className="text-[15px] font-medium leading-[1.5] mb-2" style={{ color: 'var(--neutral-900)' }}>
          {notice}
        </p>
      ) : null}

      <p className="text-[16px] leading-[1.5]" style={{ color: 'var(--neutral-600)' }}>
        Verify your email to continue. We sent a confirmation link to
      </p>
      <p className="text-[16px] font-semibold leading-[1.5] break-all mb-2" style={{ color: 'var(--neutral-900)' }}>
        {email}
      </p>
      <p className="text-[14px] leading-[1.5] mb-6" style={{ color: 'var(--neutral-600)' }}>
        Tap the link and we'll take you straight to setting up your profile. Can't find it? Check spam or promotions.
      </p>

      <div className="space-y-3">
        {mailbox ? (
          <Button
            asChild
            className="w-full bg-[#FF3399] hover:bg-[#E6007A] text-white font-semibold py-3 px-6 rounded-lg transition"
            style={FONT}
          >
            <a href={mailbox.webUrl} target="_blank" rel="noopener noreferrer">
              {mailbox.label}
            </a>
          </Button>
        ) : null}

        <Button
          type="button"
          variant="outline"
          onClick={handleResend}
          disabled={sending || remaining > 0}
          className="w-full font-semibold py-3 px-6 rounded-lg transition border"
          style={{ ...FONT, borderColor: 'var(--neutral-200)', color: 'var(--neutral-900)', background: 'transparent' }}
        >
          {sending
            ? 'Sending...'
            : remaining > 0
              ? `Resend confirmation email in ${formatCooldown(remaining)}`
              : 'Resend confirmation email'}
        </Button>

        {status ? (
          <p
            role={status.tone === 'error' ? 'alert' : 'status'}
            className="text-[15px] font-medium leading-[1.5] rounded-lg px-3 py-2"
            style={
              status.tone === 'success'
                ? { color: 'var(--status-success-500)', background: 'var(--neutral-100)' }
                : { color: 'var(--status-error-500)', background: 'var(--status-error-050)' }
            }
          >
            {status.text}
          </p>
        ) : null}

        <button
          type="button"
          onClick={onChangeEmail}
          className="text-[14px] font-medium leading-[1.5] underline-offset-4 hover:underline transition-colors"
          style={{ color: 'var(--neutral-600)' }}
        >
          Wrong email? Change it
        </button>
      </div>

      <div className="mt-6 pt-5 border-t" style={{ borderColor: 'var(--neutral-200)' }}>
        <p className="text-[15px] leading-[1.5]" style={{ color: 'var(--neutral-600)' }}>
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSignIn}
            className="text-[15px] font-semibold underline-offset-4 hover:underline"
            style={{ color: 'var(--neutral-900)' }}
          >
            Sign in
          </button>
        </p>
      </div>
    </div>
  );
}
