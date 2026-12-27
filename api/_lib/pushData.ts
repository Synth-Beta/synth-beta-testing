/**
 * What a push carries, so a tap can open the right screen and mark that notification read.
 * The app reads this in packages/synth-shared/src/notificationNavigation.ts.
 */
export function buildPushData(record: {
  id?: string;
  type?: string;
  data?: Record<string, unknown> | null;
  actor_user_id?: string | null;
}): Record<string, unknown> {
  const data = record.data ?? {};
  const actor = data.actor_user_id ?? record.actor_user_id;
  return {
    ...data,
    type: record.type,
    ...(record.id ? { notification_id: record.id } : {}),
    ...(actor ? { actor_user_id: actor } : {}),
  };
}
