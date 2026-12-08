import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DateRange } from "../services/dateRange";
import { REFOCUS_RELOAD_MS } from "./useUnpaidInvoices";

export type RangeListState<T> =
  | { status: "loading" }
  | { status: "error" }
  | { status: "done"; items: T[] };

/** Loads a list for the selected date range, with retry, refresh on tab focus and stale-response protection. */
export function useRangeList<T>(fetchItems: (range: DateRange) => Promise<T[]>) {
  const [range, setRange] = useState<DateRange>("month");
  const [reloadCount, setReloadCount] = useState(0);
  const [state, setState] = useState<RangeListState<T>>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const lastLoaded = useRef(0);

  useEffect(() => {
    // Ignore responses from a range the user has already switched away from.
    let current = true;
    fetchItems(range)
      .then((items) => {
        lastLoaded.current = Date.now();
        if (current) setState({ status: "done", items });
      })
      .catch((error) => {
        console.error("Unable to load list.", error);
        if (current) setState({ status: "error" });
      })
      .finally(() => current && setRefreshing(false));
    return () => {
      current = false;
    };
  }, [fetchItems, range, reloadCount]);

  const selectRange = (next: DateRange) => {
    if (next === range) return;
    setState({ status: "loading" });
    setRange(next);
  };

  // Reload when the tab is opened again and the data is stale; the first focus is covered by the initial load.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current && Date.now() - lastLoaded.current > REFOCUS_RELOAD_MS) {
        setReloadCount((count) => count + 1);
      }
      focusedOnce.current = true;
    }, []),
  );

  const retry = () => {
    setState({ status: "loading" });
    setReloadCount((count) => count + 1);
  };

  // Pull-to-refresh: keeps the current list on screen while reloading.
  const refresh = () => {
    setRefreshing(true);
    setReloadCount((count) => count + 1);
  };

  return { range, selectRange, state, retry, refresh, refreshing };
}
