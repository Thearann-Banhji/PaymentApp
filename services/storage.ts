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
const CLOUD_KEYS = new Set([
  "profile.json",
  "profile-accounts.json",
  "profile-pending.json",
  "theme.json",
]);

/**
 * Lists kept on every device of the Telegram user: local and cloud copies are
 * merged, so an account added on another device (or a list this device saved
 * before the cloud caught up) is never dropped. Value = identity of an entry.
 */
const MERGED_LISTS: Record<string, (entry: unknown) => string> = {
  "profile-accounts.json": (entry) => {
    const item = (entry ?? {}) as { institute?: unknown; id?: unknown };
    return `${String(item.institute ?? "")}:${String(item.id ?? "")}`;
  },
};

/** Union of two JSON lists by identity; null when `local` already holds every entry. */
function mergeLists(local: string, cloud: string, identity: (entry: unknown) => string) {
  try {
    const mine = JSON.parse(local);
    const theirs = JSON.parse(cloud);
    if (!Array.isArray(mine) || !Array.isArray(theirs)) return null;
    const known = new Set(mine.map(identity));
    const added = theirs.filter((entry) => !known.has(identity(entry)));
    return added.length ? JSON.stringify([...mine, ...added]) : null;
  } catch {
    return null;
  }
}

/**
 * Inside Telegram, restores backed-up keys that localStorage lost and merges
 * the account lists with the cloud copy. Resolves true when anything changed,
 * so the caller can reload the profile. Resolves quickly outside Telegram.
 */
export async function restoreFromCloud(timeoutMs?: number): Promise<boolean> {
  if (!isWeb) return false;
  const storage = webStorage();
  if (!storage) return false;
  const values = await cloudGetMany([...CLOUD_KEYS], timeoutMs);
  let changed = false;
  for (const [key, value] of Object.entries(values)) {
    try {
      const local = storage.getItem(key);
      if (local === null) {
        storage.setItem(key, value);
        changed = true;
        continue;
      }
      const merged = MERGED_LISTS[key] && mergeLists(local, value, MERGED_LISTS[key]);
      if (merged) {
        storage.setItem(key, merged);
        // Send the union back, so the other devices get this one's entries too.
        void syncToCloud(key);
        changed = true;
      }
    } catch {
      // Ignore; the app falls back to sign-in.
    }
  }
  return changed;
}

// One cloud write at a time per key. Each write sends the key's value as it is
// when the write starts, so a slow older write can never land after (and
// overwrite) a newer one, which left Telegram's copy of the account list stale.
const cloudWrites = new Map<string, Promise<void>>();

function syncToCloud(key: string): Promise<void> {
  const previous = cloudWrites.get(key) ?? Promise.resolve();
  const next = previous.then(async () => {
    const value = webStorage()?.getItem(key) ?? null;
    if (value === null) cloudRemove(key);
    else await cloudSet(key, value);
  });
  cloudWrites.set(key, next);
  return next;
}

/** Waits until a backed-up key's latest value reaches Telegram CloudStorage (no-op elsewhere). */
export async function flushToCloud(key: string) {
  if (isWeb && CLOUD_KEYS.has(key)) await syncToCloud(key);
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
      if (CLOUD_KEYS.has(key)) void syncToCloud(key);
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
      if (CLOUD_KEYS.has(key)) void syncToCloud(key);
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
