import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { MailCheck } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { RESEND_COOLDOWN_SECONDS, formatCooldown, mailboxShortcutForEmail } from '@synth/shared';
import { PressableScale } from '../../motion';

const AUTH_PINK = '#FF3399';
const PAPER = '#FFFDFA';

export type ResendResult = { ok: boolean; message?: string; retryAfterSeconds?: number };

export type VerificationColors = {
  text: string;
  muted: string;
  quiet: string;
  quietBorder: string;
  error: string;
};

type Props = {
  email: string;
  notice?: string | null;
  initialCooldownSeconds: number;
  colors: VerificationColors;
  onResend: () => Promise<ResendResult>;
  onChangeEmail: () => void;
  onSignIn: () => void;
};

/** iOS can open the inbox directly; Android and web only when the provider's mail link opens it. */
async function openInbox(email: string): Promise<boolean> {
  const shortcut = mailboxShortcutForEmail(email);
  const candidates =
    Platform.OS === 'ios'
      ? [shortcut?.iosAppUrl, 'message://', shortcut?.webUrl]
      : [shortcut?.webUrl];
  for (const url of candidates) {
    if (!url) continue;
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      // Not installed; try the next one.
    }
  }
  return false;
}

export function EmailVerificationPending({
  email,
  notice,
  initialCooldownSeconds,
  colors: c,
  onResend,
  onChangeEmail,
  onSignIn,
}: Props) {
  const [cooldownUntil, setCooldownUntil] = useState(() => Date.now() + initialCooldownSeconds * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const remaining = Math.max(0, (cooldownUntil - now) / 1000);
  const shortcut = mailboxShortcutForEmail(email);
  const canOpenInbox = Platform.OS === 'ios' || !!shortcut;
  const openLabel = shortcut?.label ?? 'Open Mail';

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const handleResend = async () => {
    setSending(true);
    setStatus(null);
    const result = await onResend();
    setSending(false);
    setNow(Date.now());
    if (result.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCooldownUntil(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
      setStatus({ tone: 'success', text: 'Sent. Check your inbox for the new link.' });
    } else {
      if (result.retryAfterSeconds) setCooldownUntil(Date.now() + result.retryAfterSeconds * 1000);
      setStatus({ tone: 'error', text: result.message ?? "We couldn't resend the email. Please try again." });
    }
  };

  const handleOpenInbox = async () => {
    const opened = await openInbox(email);
    if (!opened) setStatus({ tone: 'error', text: "Couldn't open your mail app. Open it yourself to find the link." });
  };

  const resendLocked = sending || remaining > 0;

  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      <View style={[styles.icon, { backgroundColor: c.quiet, borderColor: c.quietBorder }]}>
        <MailCheck size={30} color={AUTH_PINK} strokeWidth={1.75} />
      </View>

      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        You're almost in!
      </Text>

      {notice ? <Text style={[styles.notice, { color: c.text }]}>{notice}</Text> : null}

      <Text style={[styles.body, { color: c.muted }]}>Verify your email to continue. We sent a confirmation link to</Text>
      <Text style={[styles.email, { color: c.text }]} selectable>
        {email}
      </Text>
      <Text style={[styles.hint, { color: c.muted }]}>
        Tap the link and we'll take you straight to setting up your profile. Can't find it? Check spam or promotions.
      </Text>

      {canOpenInbox ? (
        <PressableScale style={[styles.button, styles.primary]} onPress={handleOpenInbox} accessibilityRole="button">
          <Text style={styles.primaryText}>{openLabel}</Text>
        </PressableScale>
      ) : null}

      <PressableScale
        style={[
          styles.button,
          styles.quiet,
          { backgroundColor: c.quiet, borderColor: c.quietBorder, opacity: resendLocked ? 0.6 : 1 },
        ]}
        onPress={handleResend}
        disabled={resendLocked}
        accessibilityRole="button"
        accessibilityState={{ disabled: resendLocked }}
      >
        {sending ? (
          <ActivityIndicator color={c.text} />
        ) : (
          <Text style={[styles.quietText, { color: c.text }]}>
            {remaining > 0 ? `Resend email in ${formatCooldown(remaining)}` : 'Resend confirmation email'}
          </Text>
        )}
      </PressableScale>

      {status ? (
        <Text
          style={[styles.status, { color: status.tone === 'error' ? c.error : c.muted }]}
          accessibilityRole={status.tone === 'error' ? 'alert' : 'text'}
        >
          {status.text}
        </Text>
      ) : null}

      <Pressable onPress={onChangeEmail} style={styles.link} hitSlop={8} accessibilityRole="button">
        <Text style={[styles.linkText, { color: c.muted }]}>Wrong email? Change it</Text>
      </Pressable>

      <Pressable onPress={onSignIn} style={styles.link} accessibilityRole="button">
        <Text style={[styles.switchText, { color: c.muted }]}>
          Already have an account? <Text style={[styles.switchStrong, { color: c.text }]}>Sign in</Text>
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'stretch', paddingTop: 4 },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 26, fontWeight: '600', letterSpacing: -0.3, textAlign: 'center', marginBottom: 8 },
  notice: { fontSize: 15, fontWeight: '500', lineHeight: 21, textAlign: 'center', marginBottom: 6 },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  email: { fontSize: 16, fontWeight: '600', lineHeight: 22, textAlign: 'center', marginBottom: 8 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 20 },
  button: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  primary: { backgroundColor: AUTH_PINK },
  primaryText: { color: PAPER, fontWeight: '600', fontSize: 17 },
  quiet: { borderWidth: StyleSheet.hairlineWidth },
  quietText: { fontWeight: '500', fontSize: 16 },
  status: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 8 },
  link: { alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '500' },
  switchText: { fontSize: 15 },
  switchStrong: { fontWeight: '600' },
});
