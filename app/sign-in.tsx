import { Ionicons } from '@expo/vector-icons';
import {
  CameraView,
  scanFromURLAsync,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import {
  accountKey,
  addAccount,
  getProfileDetails,
  parseProfileQr,
  saveProfileDetails,
  useSignedIn,
} from '../hooks/useProfileDetails';
import { useTelegramBackButton } from '../hooks/useTelegramBackButton';
import { useLanguage } from '../i18n/LanguageProvider';
import { useTheme, useThemedStyles, type AccentColors } from '../theme/ThemeProvider';
import { showAlert } from '../services/dialog';
import { fetchCustomerContact } from '../services/customers';
import { linkTelegramToCustomer } from '../services/telegramLink';
import { canScanWithTelegram, getTelegram, scanQrWithTelegram, takeStartParam } from '../services/telegram';

export default function SignInScreen() {
  const { colors: c } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const { t } = useLanguage();
  const signedIn = useSignedIn();
  const [scanned, setScanned] = useState(false);
  // Text of a rejected code, shown so the code's format can be checked.
  const [rejectedText, setRejectedText] = useState('');
  // The camera can emit several scan events before the re-render unmounts it.
  const scanLock = useRef(false);

  const handleCodeScanned = async ({ data }: BarcodeScanningResult) => {
    if (scanLock.current) return;
    scanLock.current = true;
    const profile = parseProfileQr(data);
    if (!profile) {
      console.warn('Rejected sign-in QR:', data);
      setRejectedText(data);
      setScanned(true);
      return;
    }
    try {
      // Other accounts stay saved, so one Telegram user can switch between customers.
      await addAccount(profile);
      // In the background: load the real name/phone from the customer record,
      // then (in Telegram) save the Telegram id on the customer.
      const key = accountKey(profile);
      fetchCustomerContact(profile.institute, profile.id)
        .then((contact) =>
          // Skip if the user already switched to another account.
          accountKey(getProfileDetails()) !== key
            ? undefined
            : saveProfileDetails({
                ...(contact.name && { name: contact.name }),
                ...(contact.alternativeName && { alternativeName: contact.alternativeName }),
                ...(contact.phone && { phone: contact.phone }),
              }),
        )
        .catch((error) => console.warn('Unable to load customer details.', error))
        .finally(() => void linkTelegramToCustomer());
      router.replace('/');
    } catch (error) {
      console.error('Unable to save scanned profile.', error);
      setScanned(true);
    }
  };

  // billflow://sign-in?code=<same text as the QR> signs in without the camera,
  // as does a Telegram link t.me/<bot>/<app>?startapp=<base64url code>.
  // `add=1` (from Profile → Add account) scans another customer while signed in.
  const { code: codeParam, add } = useLocalSearchParams<{ code?: string; add?: string }>();
  const adding = signedIn && add === '1';
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  useTelegramBackButton(adding, close);
  // "Add account" scans a new code; it never reuses the launch link's code.
  const [startParam] = useState(() => (add === '1' ? undefined : takeStartParam()));
  const code = codeParam ?? startParam;
  useEffect(() => {
    // Deferred so the handler's state updates happen outside the effect body.
    if (code) Promise.resolve().then(() => handleCodeScanned({ data: code } as BarcodeScanningResult));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Zoom helps when the code is small or far away (e.g. on a monitor).
  const [zoomed, setZoomed] = useState(false);

  // Fallback when the live camera can't read the code: pick a photo or screenshot of it.
  const scanFromPhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1 });
      if (result.canceled) return;
      const [code] = await scanFromURLAsync(result.assets[0].uri, ['qr']);
      if (code) {
        scanLock.current = false;
        await handleCodeScanned(code);
      } else {
        showAlert(t.signIn.scanFromPhoto, t.signIn.noQrInPhoto);
      }
    } catch (error) {
      console.error('Unable to scan QR from photo.', error);
      showAlert(t.signIn.scanFromPhoto, t.signIn.noQrInPhoto);
    }
  };

  // True while Telegram's scanner is open, so it's never opened twice.
  const scannerOpen = useRef(false);
  const scanWithTelegram = async () => {
    if (scannerOpen.current) return;
    scannerOpen.current = true;
    let data: string | null = null;
    try {
      // Only a valid sign-in code closes the scanner; other QR codes are ignored.
      data = await scanQrWithTelegram(t.signIn.pointCamera, (text) => parseProfileQr(text) !== null);
    } catch (error) {
      console.warn('Telegram QR scanner unavailable.', error);
    } finally {
      scannerOpen.current = false;
    }
    if (data) {
      scanLock.current = false;
      await handleCodeScanned({ data } as BarcodeScanningResult);
    }
  };
  // Inside Telegram the native scanner replaces the in-page camera.
  const [inTelegram] = useState(canScanWithTelegram);
  // In Telegram, open the scanner by itself (unless a sign-in link already
  // carries the code): shortly after the screen appears, so Telegram has
  // finished starting, and again whenever the user returns to the Mini App.
  const autoScan = inTelegram && !code && (!signedIn || adding);
  useEffect(() => {
    if (!autoScan) return;
    const timer = setTimeout(scanWithTelegram, 400);
    const app = getTelegram();
    const onActivated = () => scanWithTelegram();
    app?.onEvent('activated', onActivated); // Bot API 8.0+; ignored by older apps.
    return () => {
      clearTimeout(timer);
      app?.offEvent('activated', onActivated);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScan]);

  // Already signed in (e.g. Telegram reopened on /sign-in): go home, don't scan again.
  // A sign-in link with a code still adds/switches account.
  if (signedIn && !code && !adding) return <Redirect href="/" />;

  const rescan = () => {
    scanLock.current = false;
    setRejectedText('');
    setScanned(false);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <LinearGradient colors={['#f5f9ff', '#edf5ff']} style={styles.background}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {adding && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.profile.cancel}
              onPress={close}
              style={styles.closeButton}
            >
              <Ionicons name="close" size={22} color="#10284f" />
            </Pressable>
          )}
          <LanguageSwitcher />
          <View style={styles.brand}>
            <View style={styles.brandIcon}>
              <Ionicons name="receipt" size={26} color="#ffffff" />
            </View>
            <Text style={styles.brandName}>Banhji</Text>
          </View>

          <Text style={styles.title}>{t.signIn.title}</Text>
          <Text style={styles.subtitle}>{t.signIn.subtitle}</Text>

          <View style={styles.scannerCard}>
            {inTelegram && !scanned ? (
              <View style={styles.cameraPlaceholder}>
                <View style={styles.cameraIcon}>
                  <Ionicons name="qr-code-outline" size={32} color={c.primary} />
                </View>
                <Text style={styles.cameraTitle}>{t.signIn.ready}</Text>
                <Text style={styles.cameraHint}>{t.signIn.pointCamera}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={scanWithTelegram}
                  style={({ pressed }) => [styles.permissionButton, pressed && styles.pressed]}
                >
                  <Text style={styles.permissionButtonText}>{t.signIn.scanButton}</Text>
                </Pressable>
              </View>
            ) : permission?.granted && !scanned ? (
              <View style={styles.cameraFrame}>
                <CameraView
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={handleCodeScanned}
                  zoom={zoomed ? 0.35 : 0}
                  style={StyleSheet.absoluteFill}
                />
                <View pointerEvents="none" style={styles.scanTarget}>
                  <View style={styles.scanLine} />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={zoomed ? t.signIn.zoomOut : t.signIn.zoomIn}
                  onPress={() => setZoomed((value) => !value)}
                  style={styles.zoomButton}
                >
                  <Ionicons name={zoomed ? 'remove' : 'add'} size={16} color="#ffffff" />
                  <Text style={styles.zoomButtonText}>{zoomed ? '1x' : '2x'}</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.cameraPlaceholder}>
                <View style={styles.cameraIcon}>
                  <Ionicons
                    name={scanned ? 'alert-circle-outline' : 'camera-outline'}
                    size={32}
                    color={c.primary}
                  />
                </View>
                <Text style={styles.cameraTitle}>
                  {scanned
                    ? t.signIn.detected
                    : permission?.granted
                      ? t.signIn.ready
                      : t.signIn.needCamera}
                </Text>
                <Text style={styles.cameraHint}>
                  {scanned
                    ? t.signIn.detectedMessage
                    : permission?.granted
                      ? t.signIn.pointCamera
                      : t.signIn.allowHint}
                </Text>
                {scanned && rejectedText !== '' && (
                  <Text selectable numberOfLines={4} style={styles.cameraHint}>
                    {rejectedText}
                  </Text>
                )}
                {!permission?.granted && !inTelegram && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={requestPermission}
                    style={({ pressed }) => [
                      styles.permissionButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.permissionButtonText}>{t.signIn.allowButton}</Text>
                  </Pressable>
                )}
                {scanned && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={rescan}
                    style={styles.rescanButton}
                  >
                    <Text style={styles.rescanButtonText}>{t.signIn.scanAgain}</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={scanFromPhoto}
            style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}
          >
            <Ionicons name="image-outline" size={18} color={c.primary} />
            <Text style={styles.photoButtonText}>{t.signIn.scanFromPhoto}</Text>
          </Pressable>

          <View style={styles.secureNote}>
            <Ionicons name="shield-checkmark-outline" size={19} color="#7188ad" />
            <Text style={styles.secureNoteText}>{t.signIn.secureNote}</Text>
          </View>
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const createStyles = (c: AccentColors) =>
  StyleSheet.create({
  closeButton: { alignSelf: 'flex-start', padding: 6 },
  safeArea: { backgroundColor: '#f5f9ff', flex: 1 },
  background: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingBottom: 20, paddingTop: 16 },
  zoomButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(16, 40, 79, 0.6)',
    borderRadius: 16,
    bottom: 10,
    flexDirection: 'row',
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    position: 'absolute',
    right: 10,
  },
  zoomButtonText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  photoButton: {
    alignItems: 'center',
    alignSelf: 'center',
    borderColor: c.primary,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  photoButtonText: { color: c.primary, fontSize: 14, fontWeight: '600' },
  brand: { alignItems: 'center', flexDirection: 'row', justifyContent: 'center', marginBottom: 30, marginTop: 8 },
  brandIcon: {
    alignItems: 'center',
    backgroundColor: c.primaryStrong,
    borderRadius: 13,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  brandName: { color: '#142c54', fontSize: 22, fontWeight: '800', marginLeft: 11 },
  title: { color: '#10284f', fontSize: 26, fontWeight: '700', textAlign: 'center' },
  subtitle: { color: '#7489ad', fontSize: 14, lineHeight: 21, marginTop: 8, textAlign: 'center' },
  scannerCard: {
    alignSelf: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#dfeafa',
    borderRadius: 20,
    borderWidth: 1,
    height: 286,
    marginTop: 26,
    overflow: 'hidden',
    padding: 12,
    width: '100%',
  },
  cameraFrame: { borderRadius: 13, flex: 1, overflow: 'hidden' },
  scanTarget: {
    alignItems: 'center',
    borderColor: 'rgba(255,255,255,0.9)',
    borderRadius: 18,
    borderWidth: 2,
    height: 190,
    justifyContent: 'center',
    left: '14%',
    overflow: 'hidden',
    position: 'absolute',
    top: '15%',
    width: '72%',
  },
  scanLine: { backgroundColor: '#63a2ff', height: 2, width: '88%' },
  cameraPlaceholder: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  cameraIcon: {
    alignItems: 'center',
    backgroundColor: c.soft,
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    width: 56,
  },
  cameraTitle: { color: '#142c54', fontSize: 16, fontWeight: '700', marginTop: 13 },
  cameraHint: { color: '#7489ad', fontSize: 12, lineHeight: 18, marginTop: 7, textAlign: 'center' },
  permissionButton: {
    backgroundColor: c.primaryStrong,
    borderRadius: 11,
    marginTop: 15,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  permissionButtonText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  rescanButton: { marginTop: 12, paddingHorizontal: 12, paddingVertical: 8 },
  rescanButtonText: { color: c.primary, fontSize: 13, fontWeight: '700' },
  secureNote: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    marginTop: 16,
    paddingHorizontal: 3,
  },
  secureNoteText: { color: '#7188ad', flex: 1, fontSize: 11, lineHeight: 16, marginLeft: 8 },
  pressed: { opacity: 0.82 },
});
