import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { getItem, removeItem, setItem } from "../services/storage";

// Native copies the photo into the documents folder so it survives restarts.
// Web (incl. Telegram) keeps a small data URI in localStorage instead.
const PHOTO_NAME = "profile-photo.jpg";
const WEB_KEY = "profile-photo";
const isWeb = Platform.OS === "web";

function savedPhotoUri() {
  if (isWeb) return getItem(WEB_KEY);
  try {
    const file = new File(Paths.document, PHOTO_NAME);
    return file.exists ? file.uri : null;
  } catch {
    return null;
  }
}

let photoUri: string | null = savedPhotoUri();
const listeners = new Set<() => void>();

function setPhoto(uri: string | null) {
  photoUri = uri;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the photo library; returns false if the user denied access. */
export async function pickProfilePhoto(): Promise<boolean> {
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
    if (picked.startsWith("data:")) setItem(WEB_KEY, picked);
    setPhoto(picked);
    return true;
  }
  const destination = new File(Paths.document, PHOTO_NAME);
  await new File(picked).copy(destination, { overwrite: true });
  // Same file path every time, so bust the image cache with a version query.
  setPhoto(`${destination.uri}?v=${Date.now()}`);
  return true;
}

export function removeProfilePhoto() {
  if (isWeb) {
    removeItem(WEB_KEY);
  } else {
    try {
      const file = new File(Paths.document, PHOTO_NAME);
      if (file.exists) file.delete();
    } catch (error) {
      console.error("Unable to remove profile photo.", error);
    }
  }
  setPhoto(null);
}

/** Current profile photo URI, or null; updates everywhere when it changes. */
export function useProfilePhoto() {
  return useSyncExternalStore(subscribe, () => photoUri);
}
