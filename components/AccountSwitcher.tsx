import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  accountKey,
  switchAccount,
  useAccounts,
  useProfileDetails,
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
  return (
    <View>
      {accounts.map((account) => (
        <AccountRow
          key={accountKey(account)}
          account={account}
          current={accountKey(account) === currentKey}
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
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.profile.switchAccount}
        onPress={() => setOpen(true)}
        style={({ pressed }) => pressed && styles.pressed}
      >
        {children ?? (
          <View style={styles.pill}>
            <View style={styles.pillAvatar}>
              {photo ? (
                <Image source={{ uri: photo }} style={styles.photo} />
              ) : (
                <Ionicons name="person" size={14} color={c.primary} />
              )}
            </View>
            <Text numberOfLines={1} style={styles.pillName}>
              {profile.name || profile.id}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#6f84a8" />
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
    pill: {
      alignItems: 'center',
      alignSelf: 'flex-end',
      backgroundColor: '#ffffff',
      borderColor: '#e0eafa',
      borderRadius: 16,
      borderWidth: 1,
      flexDirection: 'row',
      gap: 6,
      maxWidth: 200,
      paddingLeft: 4,
      paddingRight: 10,
      paddingVertical: 4,
    },
    pillAvatar: {
      alignItems: 'center',
      backgroundColor: c.soft,
      borderRadius: 12,
      height: 24,
      justifyContent: 'center',
      overflow: 'hidden',
      width: 24,
    },
    pillName: { color: '#142c54', flexShrink: 1, fontSize: 12, fontWeight: '700' },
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
