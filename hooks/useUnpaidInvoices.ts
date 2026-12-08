import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Invoice } from "../constants/invoice";
import { useProfileDetails } from "./useProfileDetails";
import { getCachedCustomerInvoices, getCustomerInvoices } from "../services/invoices";

/** Switching back to a tab reloads only when the data is older than this. */
export const REFOCUS_RELOAD_MS = 60_000;

/** The customer's unpaid invoices, plus their count and total, with retry and pull-to-refresh. */
export function useUnpaidInvoices() {
  const { institute, id } = useProfileDetails();
  // Start from the last saved list so the screen isn't empty while loading.
  const [invoices, setInvoices] = useState<Invoice[]>(() => getCachedCustomerInvoices(institute, id) ?? []);
  const [loading, setLoading] = useState(() => getCachedCustomerInvoices(institute, id) === null);
  const lastLoaded = useRef(0);
  const [error, setError] = useState(false);

  const fetchInvoices = useCallback(
    () =>
      getCustomerInvoices(institute, id)
        .then((items) => {
          lastLoaded.current = Date.now();
          setInvoices(items);
          setError(false);
        })
        .catch((err) => {
          console.error("Unable to load invoices.", err);
          setError(true);
        })
        .finally(() => setLoading(false)),
    [institute, id],
  );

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
