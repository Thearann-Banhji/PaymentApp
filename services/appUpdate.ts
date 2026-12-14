import { Platform } from "react-native";

const BUNDLE = /entry-[a-f0-9]+\.js/;
const RELOADED_KEY = "reloaded-for-bundle";

/**
 * Web only. Telegram's mobile webview can start the Mini App from a page it
 * saved earlier, i.e. an old build. Fetches the live page (refreshing the
 * webview's cached copy) and, when it points at a newer bundle than the one
 * running, reloads once so the user gets the current app.
 */
export async function reloadIfOutdated() {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const running = Array.from(document.scripts)
    .map((script) => script.src.match(BUNDLE)?.[0])
    .find(Boolean);
  if (!running) return; // Dev server: no hashed bundle.
  try {
    // "reload" skips the cached page and stores the fresh one for next time.
    const response = await fetch("/", { cache: "reload" });
    const latest = (await response.text()).match(BUNDLE)?.[0];
    if (!latest || latest === running) return;
    // Once per new build, so a stale CDN copy can't cause a reload loop.
    if (sessionStorage.getItem(RELOADED_KEY) === latest) return;
    sessionStorage.setItem(RELOADED_KEY, latest);
    // Keeps the hash, where Telegram passes the launch data.
    window.location.reload();
  } catch {
    // Offline or blocked: keep running this build.
  }
}
