import { ErrorBoundaryProps, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { reloadProfileDetails } from '../hooks/useProfileDetails';
import { LanguageProvider } from '../i18n/LanguageProvider';
import { reloadIfOutdated } from '../services/appUpdate';
import { restoreFromCloud } from '../services/storage';
import { linkTelegramToCustomer, syncTelegramAccounts } from '../services/telegramLink';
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

// Inside Telegram, restore the saved sign-in from CloudStorage before the first
// screen, since Telegram may clear localStorage when the Mini App closes.
const restored = isTelegram()
  ? restoreFromCloud().then(reloadProfileDetails, () => undefined)
  : null;

export default function RootLayout() {
  const [ready, setReady] = useState(restored === null);
  useEffect(() => {
    if (!restored) return;
    restored.finally(() => {
      setReady(true);
      telegramReady();
      // The first cloud read gives up quickly so the app opens fast; read again
      // with more time, so a slow first read doesn't leave accounts out.
      void restoreFromCloud(10_000)
        .then((changed) => changed && reloadProfileDetails())
        // Retry a Telegram-id save that failed earlier (no-op once saved), then
        // load every customer linked to this Telegram user.
        .finally(() => linkTelegramToCustomer().finally(syncTelegramAccounts));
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
