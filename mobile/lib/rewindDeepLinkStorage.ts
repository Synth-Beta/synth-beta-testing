import AsyncStorage from '@react-native-async-storage/async-storage';
import { PENDING_REWIND_STORAGE_KEY, type PendingRewind } from '@synth/shared';

const STORAGE_READ_TIMEOUT_MS = 1500;

async function getItemWithTimeout(key: string): Promise<string | null> {
  try {
    return await Promise.race<string | null>([
      AsyncStorage.getItem(key),
      new Promise<string | null>((resolve) => setTimeout(() => resolve(null), STORAGE_READ_TIMEOUT_MS)),
    ]);
  } catch {
    return null;
  }
}

export async function storePendingRewind(pending: PendingRewind): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_REWIND_STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // Storage unavailable: deep link still works for signed-in users who stay on /rewind.
  }
}

export async function loadPendingRewind(): Promise<PendingRewind | null> {
  const raw = await getItemWithTimeout(PENDING_REWIND_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingRewind;
    if (!parsed || typeof parsed.year !== 'number') return null;
    return { year: parsed.year, autoLaunch: parsed.autoLaunch !== false };
  } catch {
    return null;
  }
}

export async function clearPendingRewind(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_REWIND_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function hasPendingRewind(): Promise<boolean> {
  return Boolean(await loadPendingRewind());
}
