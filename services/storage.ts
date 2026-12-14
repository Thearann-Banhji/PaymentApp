import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { cloudGetMany, cloudRemove, cloudSet } from "./telegram";

/**
 * Small synchronous key/value store. Native keeps each key as a file in the
 * app's documents folder; web (including the Telegram Mini App) uses
 * localStorage, so sign-in and settings survive reloads.
 */
const isWeb = Platform.OS === "web";

/** Keys also backed up to Telegram CloudStorage (Telegram may clear localStorage on close). */
const CLOUD_KEYS = new Set(["profile.json", "profile-accounts.json", "profile-hidden.json", "profile-pending.json", "theme.json"]);

/**
 * Inside Telegram, restores backed-up keys that localStorage lost. Call before
 * the first render; resolves quickly outside Telegram.
 */
export async function restoreFromCloud() {
  if (!isWeb) return;
  const storage = webStorage();
  if (!storage) return;
  const missing = [...CLOUD_KEYS].filter((key) => storage.getItem(key) === null);
  const values = await cloudGetMany(missing);
  for (const [key, value] of Object.entries(values)) {
    try {
      storage.setItem(key, value);
    } catch {
      // Ignore; the app falls back to sign-in.
    }
  }
}

/** Waits until a backed-up key reaches Telegram CloudStorage (no-op elsewhere). */
export async function flushToCloud(key: string) {
  const value = isWeb && CLOUD_KEYS.has(key) ? webStorage()?.getItem(key) : null;
  if (value) await cloudSet(key, value);
}

function fileFor(key: string) {
  return new File(Paths.document, key);
}

function webStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // Access can throw in sandboxed iframes.
  }
}

export function getItem(key: string): string | null {
  try {
    if (isWeb) return webStorage()?.getItem(key) ?? null;
    const file = fileFor(key);
    return file.exists ? file.textSync() : null;
  } catch {
    return null;
  }
}

/** Returns false when the value could not be saved (e.g. web quota exceeded). */
export function setItem(key: string, value: string): boolean {
  try {
    if (isWeb) {
      const storage = webStorage();
      if (!storage) return false;
      storage.setItem(key, value);
      if (CLOUD_KEYS.has(key)) void cloudSet(key, value);
      return true;
    }
    fileFor(key).writeSync(value);
    return true;
  } catch (error) {
    console.error(`Unable to save ${key}.`, error);
    return false;
  }
}

export function removeItem(key: string) {
  try {
    if (isWeb) {
      webStorage()?.removeItem(key);
      if (CLOUD_KEYS.has(key)) cloudRemove(key);
      return;
    }
    const file = fileFor(key);
    if (file.exists) file.delete();
  } catch (error) {
    console.error(`Unable to remove ${key}.`, error);
  }
}

export function hasItem(key: string) {
  return getItem(key) !== null;
}

export function getJson<T>(key: string): T | null {
  const text = getItem(key);
  if (text === null) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function setJson(key: string, value: unknown) {
  return setItem(key, JSON.stringify(value));
}
