import { getProfileDetails, isSignedIn } from "../hooks/useProfileDetails";
import { updateCustomerTelegramId } from "./customers";
import { getItem, setItem } from "./storage";
import { getTelegramUserId } from "./telegram";

// "<institute>:<customer>:<telegram id>" last saved to the API, so it's sent once.
const LINKED_KEY = "telegram-linked";

/**
 * Inside Telegram, saves the user's Telegram id as `telegramId` on the signed-in
 * customer. Runs after sign-in and on each launch, so a failed attempt (e.g.
 * offline) is retried later. Never throws; sign-in doesn't depend on it.
 */
export async function linkTelegramToCustomer() {
  const telegramId = getTelegramUserId();
  if (!telegramId || !isSignedIn()) return;
  const { institute, id } = getProfileDetails();
  const marker = `${institute}:${id}:${telegramId}`;
  if (getItem(LINKED_KEY) === marker) return;
  try {
    await updateCustomerTelegramId(institute, id, telegramId);
    setItem(LINKED_KEY, marker);
  } catch (error) {
    console.warn("Unable to save Telegram id on customer.", error);
  }
}
