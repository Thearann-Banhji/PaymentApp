import { getJson, setJson } from "./storage";

const cacheKey = (key: string) => `cache-${key.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`;

/**
 * Runs `load` and saves its result on the device. When `load` fails (offline,
 * network switch, server error) the last saved result is returned instead, so
 * screens keep showing data; with nothing saved yet the error is rethrown.
 */
export async function withOfflineCache<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const result = await load();
    setJson(cacheKey(key), result);
    return result;
  } catch (error) {
    const cached = getJson<T>(cacheKey(key));
    if (cached !== null) return cached;
    throw error;
  }
}

/** The last saved result for `key`, if any (shown instantly while reloading). */
export function readOfflineCache<T>(key: string): T | null {
  return getJson<T>(cacheKey(key));
}
