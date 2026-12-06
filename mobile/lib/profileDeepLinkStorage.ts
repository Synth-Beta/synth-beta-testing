import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  PENDING_PROFILE_STORAGE_KEY,
  normalizeProfileUsername,
  type PendingProfileLink,
} from '@synth/shared';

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

export async function storePendingProfileLink(link: PendingProfileLink): Promise<void> {
  const username = normalizeProfileUsername(link.username);
  if (!username) return;
  try {
    await AsyncStorage.setItem(PENDING_PROFILE_STORAGE_KEY, JSON.stringify({ username }));
  } catch {
    // Storage unavailable: signed-in users who stay on /u/:username still resolve.
  }
}

export async function loadPendingProfileLink(): Promise<PendingProfileLink | null> {
  const raw = await getItemWithTimeout(PENDING_PROFILE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingProfileLink;
    const username = normalizeProfileUsername(parsed?.username);
    return username ? { username } : null;
  } catch {
    return null;
  }
}

export async function clearPendingProfileLink(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PENDING_PROFILE_STORAGE_KEY);
  } catch {
    // ignore
  }
}
