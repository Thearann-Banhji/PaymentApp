import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Invoice } from "../constants/invoice";
import { loadForAccounts, useViewedAccounts } from "./useViewedAccounts";
import { getCachedCustomerInvoices, getCustomerInvoices } from "../services/invoices";

/** Switching back to a tab reloads only when the data is older than this. */
export const REFOCUS_RELOAD_MS = 60_000;

/** Last saved unpaid invoices of the shown accounts, or null when none is saved. */
function cachedInvoices(accounts: ReturnType<typeof useViewedAccounts>) {
  const lists = accounts.map((a) => getCachedCustomerInvoices(a.institute, a.id));
  return lists.every((list) => list === null) ? null : lists.flatMap((list) => list ?? []);
}

/**
 * Unpaid invoices of the shown accounts (all of them by default), plus their
 * count and total, with retry and pull-to-refresh.
 */
export function useUnpaidInvoices() {
  const accounts = useViewedAccounts();
  // Start from the last saved list so the screen isn't empty while loading.
  const [invoices, setInvoices] = useState<Invoice[]>(() => cachedInvoices(accounts) ?? []);
  const [loading, setLoading] = useState(() => cachedInvoices(accounts) === null);
  const lastLoaded = useRef(0);
  const [error, setError] = useState(false);

  // Numbers each load: the account list can change while one is in flight (it
  // fills in from Telegram's cloud copy at launch), and a slower, older load
  // must not overwrite the newer one with fewer customers.
  const latestRequest = useRef(0);
  const fetchInvoices = useCallback(() => {
    const request = ++latestRequest.current;
    const isLatest = () => request === latestRequest.current;
    return loadForAccounts(accounts, (account) => getCustomerInvoices(account.institute, account.id))
      .then((items) => {
        if (!isLatest()) return;
        lastLoaded.current = Date.now();
        setInvoices(items);
        setError(false);
      })
      .catch((err) => {
        if (!isLatest()) return;
        console.error("Unable to load invoices.", err);
        setError(true);
      })
      .finally(() => isLatest() && setLoading(false));
  }, [accounts]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  // Reload when the tab is opened again and the data is stale; the first focus is covered by the initial load.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current && Date.now() - lastLoaded.current > REFOCUS_RELOAD_MS) fetchInvoices();
      focusedOnce.current = true;
    }, [fetchInvoices]),
  );

  const retry = () => {
    setLoading(true);
    setError(false);
    fetchInvoices();
  };

  // Pull-to-refresh: keeps the current list on screen while reloading.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    fetchInvoices().finally(() => setRefreshing(false));
  };

  const totalAmount = useMemo(
    () => invoices.reduce((sum, invoice) => sum + (invoice.amountUsd ?? invoice.amountInRiel), 0),
    [invoices],
  );

  return { invoices, loading, error, retry, refresh, refreshing, totalAmount };
}
