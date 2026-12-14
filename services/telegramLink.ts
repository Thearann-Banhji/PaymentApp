import { getProfileDetails, isSignedIn } from "../hooks/useProfileDetails";
import { updateCustomerTelegramId } from "./customers";
import { getJson, getItem, setJson } from "./storage";
import { getTelegramUserId } from "./telegram";

// JSON list of "<institute>:<customer>:<telegram id>" already saved to the API,
// so each customer is sent once even when the user switches between accounts.
const LINKED_KEY = "telegram-linked";

function linkedMarkers(): string[] {
  const saved = getJson<unknown>(LINKED_KEY);
  if (Array.isArray(saved)) return saved.filter((item): item is string => typeof item === "string");
  // Older installs saved a single marker as plain text.
  const single = getItem(LINKED_KEY);
  return single ? [single] : [];
}

/**
 * Inside Telegram, saves the user's Telegram id as `telegramId` on the current
 * customer. One Telegram user may link several customers. Runs after sign-in,
 * account switch and each launch, so a failed attempt (e.g. offline) is retried
 * later. Never throws; sign-in doesn't depend on it.
 */
export async function linkTelegramToCustomer() {
  const telegramId = getTelegramUserId();
  if (!telegramId || !isSignedIn()) return;
  const { institute, id } = getProfileDetails();
  const marker = `${institute}:${id}:${telegramId}`;
  if (linkedMarkers().includes(marker)) return;
  try {
    await updateCustomerTelegramId(institute, id, telegramId);
    setJson(LINKED_KEY, [...linkedMarkers().filter((item) => item !== marker), marker]);
  } catch (error) {
    console.warn("Unable to save Telegram id on customer.", error);
  }
}

