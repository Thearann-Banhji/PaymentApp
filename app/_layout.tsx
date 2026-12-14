import { ErrorBoundaryProps, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { isSignedIn, reloadProfileDetails } from '../hooks/useProfileDetails';
import { LanguageProvider } from '../i18n/LanguageProvider';
import { reloadIfOutdated } from '../services/appUpdate';
import { restoreFromCloud } from '../services/storage';
import { applyLinkedAccounts, fetchLinkedAccounts, linkTelegramToCustomer } from '../services/telegramLink';
import { initTelegram, isTelegram, telegramReady } from '../services/telegram';
import { ThemeProvider } from '../theme/ThemeProvider';

// Inside Telegram: expand to full height, match header colours.
initTelegram('#f5f9ff');
// A webview may start a saved old page; switch to the current build if so.
void reloadIfOutdated();

/** Shown instead of a blank screen when a render error escapes a route. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 18, fontWeight: '600', marginBottom: 8 }}>Something went wrong</Text>
      <Text style={{ color: '#666', textAlign: 'center', marginBottom: 16 }}>{error.message}</Text>
      <Pressable onPress={retry} style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8, backgroundColor: '#111' }}>
        <Text style={{ color: '#fff' }}>Try again</Text>
      </Pressable>
    </View>
  );
}

// Customers linked to this Telegram user, loaded from the server in parallel
// with the CloudStorage restore (empty outside Telegram).
const linked = isTelegram() ? fetchLinkedAccounts() : null;

/** Resolves with `promise`, or with `fallback` after `ms`. */
const within = <T,>(promise: Promise<T>, ms: number, fallback: T) =>
  Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

// Inside Telegram, restore the saved sign-in from CloudStorage before the first
// screen, since Telegram may clear localStorage when the Mini App closes. With
// nothing saved on this device, wait briefly for the linked customers too, so
// the app opens on all of them instead of the QR scanner.
const restored = linked
  ? restoreFromCloud()
      .then(reloadProfileDetails, () => undefined)
      .then(async () => {
        if (!isSignedIn()) await applyLinkedAccounts(await within(linked, 5000, []));
      })
  : null;

export default function RootLayout() {
  const [ready, setReady] = useState(restored === null);
  useEffect(() => {
    if (!restored) return;
    restored.finally(() => {
      setReady(true);
      telegramReady();
      // Add linked customers as soon as they arrive (no-op if already added).
      void linked?.then(applyLinkedAccounts);
      // The first cloud read gives up quickly so the app opens fast; read again
      // with more time, so a slow first read doesn't leave accounts out.
      void restoreFromCloud(10_000)
        .then((changed) => changed && reloadProfileDetails())
        // Retry a Telegram-id save that failed earlier (no-op once saved).
        .finally(linkTelegramToCustomer);
    });
  }, []);

  // Telegram keeps its own loading placeholder until telegramReady().
  if (!ready) return <View style={{ flex: 1, backgroundColor: '#f5f9ff' }} />;

  return (
    <LanguageProvider>
      <ThemeProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }} />
      </ThemeProvider>
    </LanguageProvider>
  );
}
