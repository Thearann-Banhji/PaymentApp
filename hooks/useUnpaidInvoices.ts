import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Invoice } from "../constants/invoice";
import { useProfileDetails } from "./useProfileDetails";
import { getCustomerInvoices } from "../services/invoices";

/** The customer's unpaid invoices, plus their count and total, with retry and pull-to-refresh. */
export function useUnpaidInvoices() {
  const { institute, id } = useProfileDetails();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchInvoices = useCallback(
    () =>
      getCustomerInvoices(institute, id)
        .then((items) => {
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

  // Reload whenever the tab is opened again; the first focus is covered by the initial load.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) fetchInvoices();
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
