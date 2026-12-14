import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import QRCode from "react-native-qrcode-svg";
import { useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PaymentLogo } from "../PaymentLogo";
import type { Invoice } from "../../constants/invoice";
import { useProfileDetails } from "../../hooks/useProfileDetails";
import { useLanguage } from "../../i18n/LanguageProvider";
import type { Translation } from "../../i18n/translations";
import {
  generateKhqr,
  type KhqrResult,
  type PaymentInvoice,
} from "../../services/khqr";
import {
  useTheme,
  useThemedStyles,
  type AccentColors,
} from "../../theme/ThemeProvider";
import { showAlert } from "../../services/dialog";
import { isTelegram, openTelegramLink } from "../../services/telegram";
import { useTelegramBackButton } from "../../hooks/useTelegramBackButton";

/** Opens a payment link; inside Telegram it must go through the Mini App API. */
async function openPaymentLink(url: string) {
  if (openTelegramLink(url)) return; // http(s) links
  if (isTelegram() && typeof location !== "undefined") {
    // Telegram's webview can't open bank app schemes (abamobilebank://) and on
    // Android shows ERR_UNKNOWN_URL_SCHEME. Open a tiny page in the phone's
    // browser instead, which hands the link to the bank app.
    openTelegramLink(`${location.origin}/open-app.html?u=${encodeURIComponent(url)}`, true);
    return;
  }
  await Linking.openURL(url);
}

// Saving to Photos and the share sheet need native modules.
const canSaveOrShareQr = Platform.OS !== "web";

type PaymentMethod = "aba" | "khqr";
type PaymentStep = "methods" | "aba" | "khqr";

const paymentMethods = [
  { id: "aba", label: "abaLabel", subtitle: "abaSubtitle" },
  { id: "khqr", label: "khqrLabel", subtitle: "khqrSubtitle" },
] as const satisfies readonly {
  id: PaymentMethod;
  label: keyof Translation["payment"];
  subtitle: keyof Translation["payment"];
}[];

function toPaymentInvoice(
  invoice: Invoice,
  customerId: string,
): PaymentInvoice {
  return {
    transactionId: invoice.id,
    invoiceNo: invoice.reference,
    tranId: invoice.code,
    customerId,
    amount: invoice.amountUsd ?? invoice.amountInRiel,
    currency: "USD",
  };
}

type Props = {
  invoice: Invoice | undefined;
  visible: boolean;
  onClose: () => void;
};

/** Bottom sheet for paying one invoice: choose ABA or KHQR, then pay. */
export function PaymentSheet({ invoice, visible, onClose }: Props) {
  const { colors: c } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { t, formatAmount } = useLanguage();
  const p = t.payment;
  const profile = useProfileDetails();
  const amount = invoice ? formatAmount(invoice.amountUsd ?? invoice.amountInRiel, "USD") : "";
  const demoQrValue = invoice
    ? `BILLFLOW-DEMO|${invoice.reference}|USD|${invoice.amountUsd ?? invoice.amountInRiel}`
    : "";
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>("khqr");
  const [paymentStep, setPaymentStep] = useState<PaymentStep>("methods");
  const [khqr, setKhqr] = useState<KhqrResult | null>(null);
  const [khqrLoading, setKhqrLoading] = useState(false);
  const [khqrError, setKhqrError] = useState<string | null>(null);

  // The QR card (code + amount) is captured as a PNG for saving or sharing.
  const qrCardRef = useRef<ComponentRef<typeof View>>(null);
  const captureQr = () =>
    captureRef(qrCardRef, { format: "png", quality: 1, result: "tmpfile" });

  const saveQr = async () => {
    try {
      const { status } = await requestPermissionsAsync(true, ["photo"]);
      if (status !== "granted") {
        showAlert(p.saveQr, p.qrPermissionMessage);
        return;
      }
      await Asset.create(await captureQr());
      showAlert(p.qrSavedTitle, p.qrSavedMessage);
    } catch (error) {
      console.error("Unable to save QR.", error);
      showAlert(p.saveQr, p.qrSaveFailed);
    }
  };

  const shareQr = async () => {
    try {
      await Sharing.shareAsync(await captureQr(), {
        mimeType: "image/png",
        dialogTitle: invoice?.reference,
      });
    } catch (error) {
      console.error("Unable to share QR.", error);
      showAlert(p.shareQr, p.qrShareFailed);
    }
  };

  // One KHQR/deeplink request per invoice, shared by both methods and retries
  // after success (the API registers a payment each time).
  const khqrRequest = useRef<{ key: string; promise: Promise<KhqrResult> } | null>(null);
  // The finished result, readable synchronously so a tap can open ABA at once.
  const khqrReady = useRef<{ key: string; result: KhqrResult } | null>(null);
  // In "All accounts" the invoice may belong to another customer than the current one.
  const institute = invoice?.instituteId ?? profile.institute;
  const customerId = invoice?.customerId ?? profile.id;
  const khqrKey = () => `${institute}:${customerId}:${invoice?.reference}`;
  const getKhqr = () => {
    const key = khqrKey();
    if (khqrRequest.current?.key !== key) {
      const promise = generateKhqr(institute, toPaymentInvoice(invoice!, customerId));
      promise.then(
        (result) => {
          if (khqrRequest.current?.promise === promise) khqrReady.current = { key, result };
        },
        () => {
          if (khqrRequest.current?.promise === promise) khqrRequest.current = null;
        },
      );
      khqrRequest.current = { key, promise };
    }
    return khqrRequest.current.promise;
  };

  const loadKhqr = async () => {
    if (!invoice) return;
    setKhqr(null);
    setKhqrError(null);
    setKhqrLoading(true);
    try {
      setKhqr(await getKhqr());
    } catch (error) {
      console.error("Unable to generate KHQR.", error);
      setKhqrError(error instanceof Error ? error.message : String(error));
    } finally {
      setKhqrLoading(false);
    }
  };

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await Clipboard.setStringAsync(value);
      showAlert(t.copy.copied, t.copy.copiedMessage(label));
    } catch (error) {
      console.error("Unable to copy to clipboard.", error);
      showAlert(t.copy.failed, t.copy.retry);
    }
  };

  const closePayment = () => {
    onClose();
    setPaymentStep("methods");
  };

  const payWithAba = async () => {
    if (!invoice) return;
    // Link already fetched (prefetched when ABA was selected): open it right
    // inside this tap. Telegram only opens links during a user tap.
    const ready = khqrReady.current?.key === khqrKey() ? khqrReady.current.result : null;
    if (ready?.deeplink) {
      openPaymentLink(ready.deeplink).catch(() => setKhqrError(p.openAbaFailed));
      if (Platform.OS === "web") {
        setKhqr(ready);
        setPaymentStep("khqr");
      }
      return;
    }
    setKhqrError(null);
    setKhqrLoading(true);
    try {
      const result = await getKhqr();
      if (Platform.OS === "web") {
        // Telegram/browsers may block opening ABA Mobile, so show the KHQR
        // (scannable by ABA Mobile) with an "Open ABA" button instead.
        setKhqr(result);
        setPaymentStep("khqr");
      }
      if (!result.deeplink) {
        if (Platform.OS === "web") return;
        throw new Error(p.openAbaFailed);
      }
      await openPaymentLink(result.deeplink);
    } catch (error) {
      console.error("Unable to open ABA Mobile.", error);
      setKhqrError(error instanceof Error ? error.message : p.openAbaFailed);
    } finally {
      setKhqrLoading(false);
    }
  };

  // Telegram's header back button steps back, then closes the sheet.
  useTelegramBackButton(visible, () => {
    if (paymentStep === "methods") closePayment();
    else setPaymentStep("methods");
  });

  const continueToPayment = () => {
    setPaymentStep(selectedMethod);
    if (selectedMethod === "khqr") loadKhqr();
    else payWithAba();
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={closePayment}
      transparent
      visible={visible}
    >
      <View style={styles.modalOverlay}>
        <Pressable
          accessibilityLabel={p.closeOptions}
          onPress={closePayment}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.paymentSheet,
            { paddingBottom: Math.max(insets.bottom, 24) },
          ]}
        >
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeadingRow}>
            <View style={styles.sheetTitleArea}>
              {paymentStep !== "methods" && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={p.back}
                  hitSlop={10}
                  onPress={() => setPaymentStep("methods")}
                  style={styles.backButton}
                >
                  <Ionicons name="arrow-back" size={20} color={c.primary} />
                </Pressable>
              )}
              <View>
                <Text style={styles.sheetTitle}>
                  {paymentStep === "methods"
                    ? p.chooseTitle
                    : paymentStep === "aba"
                      ? p.abaTitle
                      : p.khqrTitle}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {invoice?.reference} · {amount}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={p.close}
              hitSlop={12}
              onPress={closePayment}
            >
              <Ionicons name="close-circle" size={27} color="#a5b4ca" />
            </Pressable>
          </View>

          {paymentStep === "methods" ? (
            <>
              {paymentMethods.map((method) => {
                const isSelected = selectedMethod === method.id;
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                    key={method.id}
                    onPress={() => {
                      setSelectedMethod(method.id);
                      // Fetch the ABA link now, so "Continue" can open ABA instantly.
                      if (method.id === "aba" && invoice) getKhqr().catch(() => undefined);
                    }}
                    style={[
                      styles.paymentMethod,
                      isSelected && styles.paymentMethodSelected,
                    ]}
                  >
                    <PaymentLogo provider={method.id} />
                    <View style={styles.methodCopy}>
                      <Text style={styles.paymentMethodLabel}>
                        {p[method.label]}
                      </Text>
                      <Text style={styles.methodSubtitle}>
                        {p[method.subtitle]}
                      </Text>
                    </View>
                    <Ionicons
                      name={isSelected ? "radio-button-on" : "radio-button-off"}
                      size={21}
                      color={isSelected ? c.primary : "#a5b4ca"}
                    />
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                onPress={continueToPayment}
                style={({ pressed }) => [
                  styles.confirmButton,
                  pressed && styles.payButtonPressed,
                ]}
              >
                <Text style={styles.confirmButtonText}>
                  {selectedMethod === "khqr" ? p.generateKhqr : p.continueAba}
                </Text>
              </Pressable>
            </>
          ) : paymentStep === "aba" ? (
            <View style={styles.providerPanel}>
              <View style={styles.providerIcon}>
                <PaymentLogo provider="aba" size={64} />
              </View>
              <Text style={styles.providerTitle}>{p.abaPanelTitle}</Text>
              <Text style={styles.providerDescription}>
                {p.abaPanelDescription}
              </Text>
              {khqrLoading ? (
                <ActivityIndicator
                  size="large"
                  color={c.primary}
                  style={styles.providerButton}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={payWithAba}
                  style={({ pressed }) => [
                    styles.confirmButton,
                    styles.providerButton,
                    pressed && styles.payButtonPressed,
                  ]}
                >
                  <Text style={styles.confirmButtonText}>{p.openAba}</Text>
                </Pressable>
              )}
              {khqrError && !khqrLoading && (
                <Text style={styles.qrErrorText}>{khqrError}</Text>
              )}
            </View>
          ) : (
            <View style={styles.qrPanel}>
              <View ref={qrCardRef} collapsable={false} style={styles.qrCard}>
                <View style={styles.qrFrame}>
                  {khqrLoading ? (
                    <View style={styles.qrPlaceholder}>
                      <ActivityIndicator size="large" color={c.primary} />
                    </View>
                  ) : khqrError ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={loadKhqr}
                      style={styles.qrPlaceholder}
                    >
                      <Ionicons name="refresh" size={32} color="#e1251b" />
                      <Text style={styles.qrErrorText}>{khqrError}</Text>
                    </Pressable>
                  ) : khqr?.image ? (
                    <Image
                      source={{ uri: khqr.image }}
                      style={styles.qrImage}
                      resizeMode="contain"
                    />
                  ) : (
                    <QRCode
                      value={khqr?.qrString ?? demoQrValue}
                      size={196}
                      color="#142c54"
                      backgroundColor="#ffffff"
                    />
                  )}
                </View>
                <Text style={styles.qrAmount}>{amount}</Text>
              </View>
              {canSaveOrShareQr && !khqrLoading && !khqrError && (
                <View style={styles.qrActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={saveQr}
                    style={({ pressed }) => [
                      styles.qrActionButton,
                      pressed && styles.payButtonPressed,
                    ]}
                  >
                    <Ionicons
                      name="download-outline"
                      size={18}
                      color={c.primary}
                    />
                    <Text style={styles.qrActionText}>{p.saveQr}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={shareQr}
                    style={({ pressed }) => [
                      styles.qrActionButton,
                      pressed && styles.payButtonPressed,
                    ]}
                  >
                    <Ionicons
                      name="share-social-outline"
                      size={18}
                      color={c.primary}
                    />
                    <Text style={styles.qrActionText}>{p.shareQr}</Text>
                  </Pressable>
                </View>
              )}
              {khqr?.deeplink && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    openPaymentLink(khqr.deeplink!).catch(() =>
                      showAlert(p.abaTitle, p.openAbaFailed),
                    )
                  }
                  style={({ pressed }) => [
                    styles.confirmButton,
                    styles.providerButton,
                    pressed && styles.payButtonPressed,
                  ]}
                >
                  <Text style={styles.confirmButtonText}>{p.openAba}</Text>
                </Pressable>
              )}
              {/* Demo-only notice; hidden once the API returned a real QR. */}
              {!khqrLoading && !khqrError && !khqr?.image && !khqr?.qrString && (
                <Text style={styles.providerDescription}>{p.qrDescription}</Text>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  copyToClipboard(
                    invoice?.reference ?? "",
                    t.fields.invoiceReference,
                  )
                }
                style={styles.copyReferenceButton}
              >
                <Ionicons name="copy-outline" size={17} color={c.primary} />
                <Text style={styles.copyReferenceText}>{p.copyReference}</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (c: AccentColors) =>
  StyleSheet.create({
    payButtonPressed: { opacity: 0.82 },
    modalOverlay: {
      backgroundColor: "rgba(12, 29, 58, 0.42)",
      flex: 1,
      justifyContent: "flex-end",
    },
    paymentSheet: {
      backgroundColor: "#ffffff",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 22,
      paddingTop: 12,
    },
    sheetHandle: {
      alignSelf: "center",
      backgroundColor: "#dbe4f0",
      borderRadius: 3,
      height: 5,
      marginBottom: 20,
      width: 42,
    },
    sheetHeadingRow: {
      alignItems: "flex-start",
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 20,
    },
    sheetTitleArea: { alignItems: "center", flex: 1, flexDirection: "row" },
    backButton: { marginRight: 12, paddingVertical: 5 },
    sheetTitle: { color: "#142c54", fontSize: 20, fontWeight: "700" },
    sheetSubtitle: { color: "#7489ad", fontSize: 13, marginTop: 5 },
    paymentMethod: {
      alignItems: "center",
      borderColor: "#e5edf8",
      borderRadius: 12,
      borderWidth: 1,
      flexDirection: "row",
      marginBottom: 10,
      paddingHorizontal: 14,
      paddingVertical: 15,
    },
    paymentMethodSelected: { backgroundColor: c.softer, borderColor: c.border },
    methodCopy: { flex: 1, marginLeft: 12 },
    paymentMethodLabel: { color: "#142c54", fontSize: 14, fontWeight: "600" },
    methodSubtitle: { color: "#8295b5", fontSize: 11, marginTop: 3 },
    confirmButton: {
      alignItems: "center",
      backgroundColor: c.primaryStrong,
      borderRadius: 13,
      height: 54,
      justifyContent: "center",
      marginTop: 7,
    },
    confirmButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "700" },
    demoNote: {
      color: "#8091aa",
      fontSize: 11,
      lineHeight: 16,
      marginTop: 12,
      textAlign: "center",
    },
    providerPanel: { alignItems: "center", paddingTop: 4 },
    providerIcon: { marginBottom: 14 },
    providerTitle: { color: "#142c54", fontSize: 17, fontWeight: "700" },
    providerDescription: {
      color: "#7489ad",
      fontSize: 12,
      lineHeight: 18,
      marginTop: 8,
      textAlign: "center",
    },
    providerButton: { alignSelf: "stretch", marginTop: 18 },
    qrPanel: { alignItems: "center", paddingTop: 2 },
    qrFrame: {
      alignItems: "center",
      backgroundColor: "#ffffff",
      borderColor: "#e5edf8",
      borderRadius: 17,
      borderWidth: 1,
      marginTop: 16,
      padding: 15,
    },
    qrPlaceholder: {
      alignItems: "center",
      height: 196,
      justifyContent: "center",
      width: 196,
    },
    qrImage: { height: 288, width: 196 },
    qrErrorText: {
      color: "#e1251b",
      fontSize: 11,
      marginTop: 8,
      textAlign: "center",
    },
    qrAmount: {
      color: c.primary,
      fontSize: 23,
      fontWeight: "800",
      marginTop: 15,
    },
    qrCard: { alignItems: "center", backgroundColor: "#ffffff", padding: 12 },
    qrActions: { flexDirection: "row", gap: 10, marginTop: 14 },
    qrActionButton: {
      alignItems: "center",
      borderColor: c.primary,
      borderRadius: 12,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    qrActionText: { color: c.primary, fontSize: 13, fontWeight: "600" },
    copyReferenceButton: {
      alignItems: "center",
      flexDirection: "row",
      marginTop: 14,
      padding: 8,
    },
    copyReferenceText: {
      color: c.primary,
      fontSize: 12,
      fontWeight: "600",
      marginLeft: 7,
    },
  });
