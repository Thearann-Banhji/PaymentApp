import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

// Web has no documents folder; it just goes without the offline copy.
const persistent = Platform.OS !== "web";

function cacheFile(key: string) {
  return new File(Paths.document, `cache-${key.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`);
}

/**
 * Runs `load` and saves its result on the device. When `load` fails (offline,
 * network switch, server error) the last saved result is returned instead, so
 * screens keep showing data; with nothing saved yet the error is rethrown.
 */
export async function withOfflineCache<T>(key: string, load: () => Promise<T>): Promise<T> {
  try {
    const result = await load();
    if (persistent) {
      try {
        cacheFile(key).write(JSON.stringify(result));
      } catch (error) {
        console.error("Unable to save offline copy.", error);
      }
    }
    return result;
  } catch (error) {
    if (persistent) {
      try {
        const file = cacheFile(key);
        if (file.exists) return JSON.parse(file.textSync()) as T;
      } catch {
        // Fall through to the original error.
      }
    }
    throw error;
  }
}
