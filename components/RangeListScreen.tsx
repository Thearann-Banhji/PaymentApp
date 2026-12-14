import { LinearGradient } from "expo-linear-gradient";
import type { ReactElement } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TabHeader } from "./AccountSwitcher";
import { useRangeList } from "../hooks/useRangeList";
import type { DateRange } from "../services/dateRange";
import { ListStatus } from "./ListStatus";
import { RangeFilter } from "./RangeFilter";
import { useTheme } from "../theme/ThemeProvider";
import { isTelegram } from "../services/telegram";

type Props<T> = {
  title: string;
  subtitle: string;
  emptyText: string;
  /** Must be stable (useCallback), or the list refetches every render. */
  fetchItems: (range: DateRange) => Promise<T[]>;
  renderItem: (item: T) => ReactElement;
};

/** Shared layout for the Invoices and Receipts tabs: header, range filter, status and list. */
const pullToRefresh = !isTelegram();

export function RangeListScreen<T>({
  title,
  subtitle,
  emptyText,
  fetchItems,
  renderItem,
}: Props<T>) {
  const { colors: c } = useTheme();
  const { range, selectRange, state, retry, refresh, refreshing } = useRangeList(fetchItems);

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <LinearGradient colors={["#f5f9ff", "#edf5ff"]} style={styles.background}>
        <ScrollView
          contentContainerStyle={styles.content}
          // Pull-to-refresh fires during normal scrolling in Telegram's webview.
          refreshControl={
            pullToRefresh ? <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[c.primary]}
              tintColor={c.primary}
            /> : undefined
          }
        >
          <TabHeader title={title} />
          <Text style={styles.subtitle}>{subtitle}</Text>

          <RangeFilter value={range} onChange={selectRange} />
          <ListStatus state={state} emptyText={emptyText} onRetry={retry} />

          {state.status === "done" && state.items.map(renderItem)}
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: "#f5f9ff", flex: 1 },
  background: { flex: 1 },
  content: { padding: 22 },
  subtitle: { color: "#7489ad", fontSize: 14, lineHeight: 21, marginTop: 7 },
});
