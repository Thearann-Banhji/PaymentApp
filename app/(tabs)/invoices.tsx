import { useCallback } from "react";
import { DocumentCard } from "../../components/DocumentCard";
import { RangeListScreen } from "../../components/RangeListScreen";
import { loadForAccounts, ownedKey, useViewedAccounts } from "../../hooks/useViewedAccounts";
import { useLanguage } from "../../i18n/LanguageProvider";
import type { DateRange } from "../../services/dateRange";
import {
  getInvoiceHistory,
  type InvoiceHistoryItem,
} from "../../services/invoices";

export default function InvoicesScreen() {
  const accounts = useViewedAccounts();
  const many = accounts.length > 1;
  const { t, formatDate, formatAmount } = useLanguage();
  const fetchInvoices = useCallback(
    (range: DateRange) =>
      loadForAccounts(accounts, (account) => getInvoiceHistory(account.institute, account.id, range)),
    [accounts],
  );

  return (
    <RangeListScreen
      title={t.tabs.invoices}
      subtitle={t.invoices.subtitle}
      emptyText={t.invoices.empty}
      fetchItems={fetchInvoices}
      renderItem={(invoice: InvoiceHistoryItem) => (
        <DocumentCard
          key={ownedKey(invoice)}
          icon="document-text-outline"
          title={invoice.reference}
          subtitle={
            many
              ? `${invoice.customerName} · ${t.invoices.issued(formatDate(invoice.date))}`
              : t.invoices.issued(formatDate(invoice.date))
          }
          statusLabel={invoice.paid ? t.invoices.paid : t.invoices.unpaid}
          paid={invoice.paid}
          footerLabel={invoice.paid ? t.invoices.amount : t.invoices.amountDue}
          amount={formatAmount(invoice.amount, invoice.currency)}
        />
      )}
    />
  );
}
