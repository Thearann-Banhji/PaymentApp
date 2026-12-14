import { useMemo } from "react";
import {
  useAccounts,
  useProfileDetails,
  useViewAll,
  type ProfileDetails,
} from "./useProfileDetails";

/**
 * Accounts whose transactions the tabs show: every saved account while
 * "All accounts" is selected (the default), otherwise only the current one.
 */
export function useViewedAccounts(): ProfileDetails[] {
  const viewAll = useViewAll();
  const accounts = useAccounts();
  const current = useProfileDetails();
  return useMemo(
    () => (viewAll && accounts.length > 1 ? accounts : [current]),
    [viewAll, accounts, current],
  );
}

type Owned = { date: string; instituteId?: string; customerId?: string; customerName?: string };

/**
 * Runs `load` for each account in parallel and merges the results, newest
 * first, tagging each item with its customer. Fails only when every account
 * fails, so one unreachable customer doesn't hide the others.
 */
export async function loadForAccounts<T extends Owned>(
  accounts: ProfileDetails[],
  load: (account: ProfileDetails) => Promise<T[]>,
): Promise<T[]> {
  const results = await Promise.allSettled(accounts.map(load));
  // Retry customers whose request failed (e.g. a flaky connection while
  // Telegram opens), so none is silently left out of "All accounts".
  for (let attempt = 1; attempt <= 2 && results.some((r) => r.status === "rejected"); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    await Promise.all(
      results.map(async (result, index) => {
        if (result.status === "fulfilled") return;
        try {
          results[index] = { status: "fulfilled", value: await load(accounts[index]) };
        } catch (reason) {
          results[index] = { status: "rejected", reason };
        }
      }),
    );
  }
  const failed = results.find((result) => result.status === "rejected");
  if (failed && results.every((result) => result.status === "rejected")) throw failed.reason;
  const items = results.flatMap((result, index) => {
    if (result.status === "rejected") {
      console.warn("Unable to load one account.", result.reason);
      return [];
    }
    const account = accounts[index];
    return result.value.map((item) => ({
      ...item,
      instituteId: account.institute,
      customerId: account.id,
      customerName: account.name || account.id,
    }));
  });
  return accounts.length > 1 ? items.sort((a, b) => b.date.localeCompare(a.date)) : items;
}

/** Key unique across accounts (two customers can have the same invoice id). */
export const ownedKey = (item: { customerId?: string; id: string }) => `${item.customerId ?? ""}:${item.id}`;
