import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DateRange } from "../services/dateRange";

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

  useEffect(() => {
    // Ignore responses from a range the user has already switched away from.
    let current = true;
    fetchItems(range)
      .then((items) => current && setState({ status: "done", items }))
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

  // Reload whenever the tab is opened again; the first focus is covered by the initial load.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) setReloadCount((count) => count + 1);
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
