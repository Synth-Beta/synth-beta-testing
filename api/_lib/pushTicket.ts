/** Expo's answer to one push. */
export type PushTicketResult = { ok: true } | { ok: false; error: string; deactivate: boolean };

/**
 * Expo names the problem in `details.error`; `message` is only a sentence for people.
 *
 * Only "this phone is gone" may switch a device off. A push that was too long, or a problem with
 * our own Apple keys, says nothing about the phone. While a device counts as active its owner
 * gets no notification emails (cron/notificationEmails.ts), so a dead one must be switched off.
 */
export function readExpoTicket(httpOk: boolean, statusText: string, json: any): PushTicketResult {
  // `data` is one ticket or a list of them, depending on how the push was sent.
  const ticket = Array.isArray(json?.data) ? json.data[0] : json?.data;
  if (httpOk && ticket?.status !== 'error') return { ok: true };

  const problem = httpOk ? ticket : json?.errors?.[0];
  const code = String(problem?.details?.error ?? '');
  const message = String(problem?.message || statusText || 'Expo push error');
  return {
    ok: false,
    error: code && !message.includes(code) ? `${code}: ${message}` : message,
    deactivate: /DeviceNotRegistered|is not a registered push notification recipient/i.test(`${code} ${message}`),
  };
}
