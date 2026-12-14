import { Platform } from "react-native";

/** The subset of the Telegram Mini App API (telegram-web-app.js) this app uses. */
type PopupButton = { id?: string; type?: "default" | "ok" | "close" | "cancel" | "destructive"; text?: string };

type TelegramWebApp = {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: { id?: number; language_code?: string } };
  platform: string;
  version: string;
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  disableVerticalSwipes?(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  openLink(url: string, options?: { try_instant_view?: boolean; try_browser?: string }): void;
  showPopup(params: { title?: string; message: string; buttons?: PopupButton[] }, callback?: (id: string) => void): void;
  showScanQrPopup(params: { text?: string }, callback?: (text: string) => boolean | void): void;
  closeScanQrPopup(): void;
  onEvent(event: string, handler: (...args: any[]) => void): void;
  offEvent(event: string, handler: (...args: any[]) => void): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  CloudStorage?: {
    setItem(key: string, value: string, cb?: (error: string | null, ok?: boolean) => void): void;
    getItems(keys: string[], cb: (error: string | null, values?: Record<string, string>) => void): void;
    removeItem(key: string, cb?: (error: string | null, ok?: boolean) => void): void;
  };
  HapticFeedback?: { notificationOccurred(type: "error" | "success" | "warning"): void };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

/** The Mini App API when running inside Telegram, otherwise null. */
export function getTelegram(): TelegramWebApp | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const app = window.Telegram?.WebApp;
  // The script also loads in a normal browser; initData is only set inside Telegram.
  return app && app.initData ? app : null;
}

export const isTelegram = () => getTelegram() !== null;

function supports(version: string) {
  const app = getTelegram();
  return !!app && app.isVersionAtLeast(version);
}

let initialized = false;

/** Fits the app to the full viewport. Call once at startup. */
export function initTelegram(background = "#f5f9ff") {
  const app = getTelegram();
  if (!app || initialized) return;
  initialized = true;
  app.expand();
  // Restored from the minimised bar: fill the screen again. The page's CSS
  // height follows the webview, so no manual re-layout is needed (forcing
  // one on every viewportChanged made scrolling jump like a reload).
  // Stop Telegram's swipe-down (collapse/close) from taking over scrolling;
  // re-applied when the app comes back, as some clients reset it.
  const lockSwipes = () => {
    if (supports("7.7")) app.disableVerticalSwipes?.();
  };
  lockSwipes();
  app.onEvent("activated", () => {
    app.expand();
    lockSwipes();
  }); // Bot API 8.0+
  if (supports("6.1")) {
    app.setHeaderColor?.(background);
    app.setBackgroundColor?.(background);
  }
  if (supports("7.10")) app.setBottomBarColor?.("#ffffff");
}

/** Hides Telegram's loading placeholder; call once the first screen can render. */
export function telegramReady() {
  getTelegram()?.ready();
}

/** The Telegram user id of whoever opened the Mini App, or null outside Telegram. */
export function getTelegramUserId(): string | null {
  const id = getTelegram()?.initDataUnsafe.user?.id;
  return id ? String(id) : null;
}

/** Telegram's signed launch data; the server checks it to trust the user id. Null outside Telegram. */
export function getInitData(): string | null {
  return getTelegram()?.initData || null;
}

let startParamUsed = false;

/**
 * The `startapp` sign-in code, handed out only once per launch: Telegram keeps
 * it for the whole session, so reading it again would re-sign-in that customer.
 */
export function takeStartParam(): string | undefined {
  if (startParamUsed) return undefined;
  startParamUsed = true;
  return getStartParam();
}

/** The `startapp` parameter of a t.me/<bot>/<app>?startapp=… link, if any. */
export function getStartParam(): string | undefined {
  const app = getTelegram();
  if (app?.initDataUnsafe.start_param) return app.initDataUnsafe.start_param;
  if (typeof window === "undefined") return undefined;
  // Also present in the URL Telegram opens the page with.
  const params = new URLSearchParams(window.location.search);
  return params.get("tgWebAppStartParam") ?? undefined;
}

/**
 * Opens Telegram's native QR scanner; resolves with the text, or null if closed.
 * With `accept`, codes it rejects keep the scanner open so the user can aim again.
 */
export function scanQrWithTelegram(
  text?: string,
  accept?: (data: string) => boolean,
): Promise<string | null> | null {
  const app = getTelegram();
  if (!app || !supports("6.4")) return null;
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      app.offEvent("scanQrPopupClosed", onClosed);
      resolve(value);
    };
    const onClosed = () => finish(null);
    app.onEvent("scanQrPopupClosed", onClosed);
    app.showScanQrPopup({ text }, (data) => {
      if (done || !data) return;
      if (accept && !accept(data)) {
        app.HapticFeedback?.notificationOccurred("error");
        return; // Keep scanning.
      }
      app.HapticFeedback?.notificationOccurred("success");
      finish(data);
      return true; // Close the scanner.
    });
  });
}

/** Opens a link from inside Telegram (Linking.openURL is blocked in its webview). */
export function openTelegramLink(url: string, external = false) {
  const app = getTelegram();
  if (!app || !/^https?:/i.test(url)) return false;
  // try_browser (Bot API 7.6+) asks for the phone's real browser instead of
  // Telegram's built-in one, which can't open app links like abamobilebank://.
  if (external && supports("7.6")) app.openLink(url, { try_browser: "chrome" });
  else app.openLink(url);
  return true;
}

export function canShowPopup() {
  return supports("6.2");
}

/** True when Telegram's native QR scanner is available. */
export function canScanWithTelegram() {
  return supports("6.4");
}

// CloudStorage keys allow only A-Z, a-z, 0-9, _ and -.
const cloudKey = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, "_");

function cloud() {
  const app = getTelegram();
  return app && supports("6.9") ? app.CloudStorage ?? null : null;
}

/**
 * Telegram's webview may wipe localStorage when the Mini App is closed, so
 * important keys are mirrored to the user's Telegram CloudStorage.
 */
export function cloudSet(key: string, value: string, timeoutMs = 2500): Promise<boolean> {
  const storage = cloud();
  if (!storage || value.length > 4096) return Promise.resolve(false); // 4096: value limit.
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    try {
      storage.setItem(cloudKey(key), value, (error) => {
        clearTimeout(timer);
        resolve(!error);
      });
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

export function cloudRemove(key: string) {
  cloud()?.removeItem(cloudKey(key));
}

/** Reads keys from CloudStorage; resolves with only the ones that exist. Never rejects. */
export function cloudGetMany(keys: string[], timeoutMs = 2500): Promise<Record<string, string>> {
  const storage = cloud();
  if (!storage || !keys.length) return Promise.resolve({});
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({}), timeoutMs);
    try {
      storage.getItems(keys.map(cloudKey), (error, values) => {
        clearTimeout(timer);
        const result: Record<string, string> = {};
        if (!error && values) {
          for (const key of keys) {
            const value = values[cloudKey(key)];
            if (value) result[key] = value;
          }
        }
        resolve(result);
      });
    } catch {
      clearTimeout(timer);
      resolve({});
    }
  });
}
