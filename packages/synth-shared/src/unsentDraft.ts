/** Puts a message that failed to send back in the box, ahead of anything typed since. */
export function restoreUnsentDraft(unsent: string, typedSince: string): string {
  return typedSince.trim() ? `${unsent.trimEnd()} ${typedSince.trimStart()}` : unsent;
}
