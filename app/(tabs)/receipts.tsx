import { useCallback } from "react";
import { DocumentCard } from "../../components/DocumentCard";
import { RangeListScreen } from "../../components/RangeListScreen";
import { loadForAccounts, ownedKey, useViewedAccounts } from "../../hooks/useViewedAccounts";
import { useLanguage } from "../../i18n/LanguageProvider";
import type { DateRange } from "../../services/dateRange";
import { getReceipts, type Receipt } from "../../services/receipts";

export default function ReceiptsScreen() {
  const accounts = useViewedAccounts();
  const many = accounts.length > 1;
  const { t, formatDate, formatRiel } = useLanguage();
  const fetchReceipts = useCallback(
    (range: DateRange) =>
      loadForAccounts(accounts, (account) => getReceipts(account.institute, account.id, range)),
    [accounts],
  );

  return (
    <RangeListScreen
      title={t.tabs.receipts}
      subtitle={t.receipts.subtitle}
      emptyText={t.receipts.empty}
      fetchItems={fetchReceipts}
      renderItem={(receipt: Receipt) => (
        <DocumentCard
          key={ownedKey(receipt)}
          icon="receipt-outline"
          title={receipt.reference}
          subtitle={[many && receipt.customerName, formatDate(receipt.date), receipt.method]
            .filter(Boolean)
            .join(" · ")}
          statusLabel={t.receipts.paid}
          paid
          footerLabel={t.receipts.forInvoice(receipt.invoiceReference)}
          amount={formatRiel(receipt.amountInRiel)}
        />
      )}
    />
  );
}
