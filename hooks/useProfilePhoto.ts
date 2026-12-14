import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { getItem, removeItem, setItem } from "../services/storage";
import { accountKey, getProfileDetails, isSignedIn, useProfileDetails } from "./useProfileDetails";

// Each account has its own photo. Native copies it into the documents folder so
// it survives restarts; web (incl. Telegram) keeps a small data URI in localStorage.
const isWeb = Platform.OS === "web";
const safe = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, "_");
const webKey = (key: string) => `profile-photo-${safe(key)}`;
const photoFile = (key: string) => new File(Paths.document, `profile-photo-${safe(key)}.jpg`);

function savedPhotoUri(key: string) {
  if (isWeb) return getItem(webKey(key));
  try {
    const file = photoFile(key);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

/** Older installs kept one photo for the only account: give it to the current account. */
async function migrateLegacyPhoto() {
  if (!isSignedIn()) return;
  const key = accountKey(getProfileDetails());
  try {
    if (isWeb) {
      const legacy = getItem("profile-photo");
      if (legacy && setItem(webKey(key), legacy)) removeItem("profile-photo");
      return;
    }
    const legacy = new File(Paths.document, "profile-photo.jpg");
    if (!legacy.exists) return;
    await legacy.move(photoFile(key));
    // Show the moved photo if it was read as missing meanwhile.
    photos.delete(key);
    listeners.forEach((listener) => listener());
  } catch (error) {
    console.warn("Unable to move the saved profile photo.", error);
  }
}

// Photo per account key, read from storage on first use; null when none.
const photos = new Map<string, string | null>();
const listeners = new Set<() => void>();
void migrateLegacyPhoto();

function setPhoto(key: string, uri: string | null) {
  photos.set(key, uri);
  listeners.forEach((listener) => listener());
}

function photoFor(key: string) {
  if (!photos.has(key)) photos.set(key, savedPhotoUri(key));
  return photos.get(key) ?? null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the photo library for the current account; returns false if the user denied access. */
export async function pickProfilePhoto(): Promise<boolean> {
  const key = accountKey(getProfileDetails());
  if (!isWeb) {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return false;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: "images",
    allowsEditing: true,
    aspect: [1, 1],
    // Smaller on web so the data URI fits in localStorage.
    quality: isWeb ? 0.4 : 0.7,
  });
  if (result.canceled) return true;

  const picked = result.assets[0].uri;
  if (isWeb) {
    // Too large for storage: still show it for this session.
    if (picked.startsWith("data:")) setItem(webKey(key), picked);
    setPhoto(key, picked);
    return true;
  }
  const destination = photoFile(key);
  await new File(picked).copy(destination, { overwrite: true });
  // Same file path every time, so bust the image cache with a version query.
  setPhoto(key, `${destination.uri}?v=${Date.now()}`);
  return true;
}

/** Removes the current account's photo. */
export function removeProfilePhoto() {
  const key = accountKey(getProfileDetails());
  if (isWeb) {
    removeItem(webKey(key));
  } else {
    try {
      const file = photoFile(key);
      if (file.exists) file.delete();
    } catch (error) {
      console.error("Unable to remove profile photo.", error);
    }
  }
  setPhoto(key, null);
}

/** URI of an account's photo, or null; updates everywhere when it changes. */
export function usePhotoFor(key: string) {
  return useSyncExternalStore(subscribe, () => photoFor(key));
}

/** Current account's photo URI, or null; follows account switches. */
export function useProfilePhoto() {
  return usePhotoFor(accountKey(useProfileDetails()));
}
