import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  accountKey,
  setViewAll,
  switchAccount,
  useAccounts,
  useProfileDetails,
  useViewAll,
  type ProfileDetails,
} from '../hooks/useProfileDetails';
import { usePhotoFor, useProfilePhoto } from '../hooks/useProfilePhoto';
import { useLanguage } from '../i18n/LanguageProvider';
import { linkTelegramToCustomer } from '../services/telegramLink';
import { useTheme, useThemedStyles, type AccentColors } from '../theme/ThemeProvider';

/** One saved customer; tapping it makes it the current account. */
function AccountRow({
  account,
  current,
  onDone,
}: {
  account: ProfileDetails;
  current: boolean;
  onDone?: () => void;
}) {
  const { colors: c } = useTheme();
  const styles = useThemedStyles(createStyles);
  const key = accountKey(account);
  const photo = usePhotoFor(key);
  const select = async () => {
    onDone?.();
    // Picking one account shows only its transactions.
    setViewAll(false);
    if (current) return;
    try {
      await switchAccount(key);
      void linkTelegramToCustomer();
    } catch (error) {
      console.error('Unable to switch account.', error);
    }
  };
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: current }}
      onPress={select}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.avatar}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.photo} />
        ) : (
          <Ionicons name="person" size={20} color={c.primary} />
        )}
      </View>
      <View style={styles.copy}>
        <Text numberOfLines={1} style={styles.name}>
          {account.name || account.id}
        </Text>
        {!!(account.contract || account.alternativeName) && (
          <Text numberOfLines={1} style={styles.caption}>
            {account.contract || account.alternativeName}
          </Text>
        )}
      </View>
      {current && <Ionicons name="checkmark-circle" size={22} color={c.primary} />}
    </Pressable>
  );
}

/** Every saved account plus "Add account"; used on Profile and in the switcher sheet. */
export function AccountList({ onDone }: { onDone?: () => void }) {
  const { colors: c } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const { t } = useLanguage();
  const accounts = useAccounts();
  const currentKey = accountKey(useProfileDetails());
  const all = useViewAll() && accounts.length > 1;
  return (
    <View>
      {accounts.length > 1 && (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: all }}
          onPress={() => {
            onDone?.();
            setViewAll(true);
          }}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <View style={styles.avatar}>
            <Ionicons name="people" size={20} color={c.primary} />
          </View>
          <View style={styles.copy}>
            <Text numberOfLines={1} style={styles.name}>
              {t.profile.allAccounts}
            </Text>
            <Text numberOfLines={1} style={styles.caption}>
              {t.profile.accountCount(accounts.length)}
            </Text>
          </View>
          {all && <Ionicons name="checkmark-circle" size={22} color={c.primary} />}
        </Pressable>
      )}
      {accounts.map((account) => (
        <AccountRow
          key={accountKey(account)}
          account={account}
          current={!all && accountKey(account) === currentKey}
          onDone={onDone}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onDone?.();
          router.push('/sign-in?add=1');
        }}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.avatar}>
          <Ionicons name="add" size={22} color={c.primary} />
        </View>
        <Text style={[styles.name, styles.copy, { color: c.primary }]}>{t.profile.addAccount}</Text>
      </Pressable>
    </View>
  );
}

/**
 * Opens a sheet to switch account from any tab. Pass `children` to use a custom
 * trigger (e.g. Home's name and photo); the default is a small avatar button.
 */
export function AccountSwitcher({ children }: { children?: ReactNode }) {
  const { colors: c } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const profile = useProfileDetails();
  const photo = useProfilePhoto();
  const viewAll = useViewAll();
  const accountCount = useAccounts().length;
  const all = viewAll && accountCount > 1;
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.profile.switchAccount}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}
      >
        {children ?? (
          <View style={styles.pill}>
            <Text numberOfLines={1} style={styles.pillName}>
              {all ? t.profile.allAccounts : profile.name || profile.id}
            </Text>
            <View style={styles.pillAvatar}>
              {all ? (
                <Ionicons name="people" size={22} color={c.primary} />
              ) : photo ? (
                <Image source={{ uri: photo }} style={styles.photo} />
              ) : (
                <Ionicons name="person" size={24} color={c.primary} />
              )}
            </View>
          </View>
        )}
      </Pressable>
      <Modal animationType="fade" transparent visible={open} onRequestClose={close}>
        <Pressable accessibilityLabel={t.profile.cancel} onPress={close} style={styles.backdrop} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle}>{t.profile.switchAccount}</Text>
          <ScrollView style={styles.sheetList}>
            <AccountList onDone={close} />
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const createStyles = (c: AccentColors) =>
  StyleSheet.create({
    row: { alignItems: 'center', flexDirection: 'row', marginTop: 12 },
    pressed: { opacity: 0.8 },
    avatar: {
      alignItems: 'center',
      backgroundColor: c.soft,
      borderRadius: 19,
      height: 38,
      justifyContent: 'center',
      overflow: 'hidden',
      width: 38,
    },
    photo: { height: '100%', width: '100%' },
    copy: { flex: 1, marginHorizontal: 12 },
    name: { color: '#142c54', fontSize: 15, fontWeight: '700' },
    caption: { color: '#8295b5', fontSize: 12, marginTop: 2 },
    trigger: { flexShrink: 1, maxWidth: '62%' },
    pill: {
      alignItems: 'center',
      backgroundColor: '#ffffff',
      borderColor: '#e0eafa',
      borderRadius: 26,
      borderWidth: 1,
      flexDirection: 'row',
      paddingLeft: 14,
      paddingRight: 4,
      paddingVertical: 4,
    },
    pillName: { color: '#142c54', flexShrink: 1, fontSize: 14, fontWeight: '700', marginRight: 8 },
    pillAvatar: {
      alignItems: 'center',
      backgroundColor: c.soft,
      borderRadius: 21,
      height: 42,
      justifyContent: 'center',
      overflow: 'hidden',
      width: 42,
    },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(16, 40, 79, 0.35)' },
    sheet: {
      backgroundColor: '#ffffff',
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      bottom: 0,
      left: 0,
      maxHeight: '70%',
      paddingHorizontal: 20,
      paddingTop: 10,
      position: 'absolute',
      right: 0,
    },
    handle: {
      alignSelf: 'center',
      backgroundColor: '#d9e3f2',
      borderRadius: 2,
      height: 4,
      marginBottom: 12,
      width: 40,
    },
    sheetTitle: { color: '#10284f', fontSize: 17, fontWeight: '700' },
    sheetList: { marginBottom: 4 },
  });

/** The header every tab shares: page title on the left, account switcher on the right. */
export function TabHeader({ title }: { title: string }) {
  return (
    <View style={headerStyles.header}>
      <Text numberOfLines={1} style={headerStyles.title}>
        {title}
      </Text>
      <AccountSwitcher />
    </View>
  );
}

const headerStyles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  title: { color: '#10284f', flexShrink: 1, fontSize: 18, fontWeight: '700' },
});
