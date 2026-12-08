import type { Invoice } from "../constants/invoice";
import { rangeDates, type DateRange } from "./dateRange";
import { readOfflineCache, withOfflineCache } from "./offlineCache";

const RECEIVABLE_URL =
  "https://apis.banhji.com/transaction-billing/wcp-receivable/institute";

type ReceivableItem = {
  id: string;
  code: string;
  referenceNo: string;
  date: string;
  /** Base-currency (USD) value, despite `currency` naming the invoice's currency. */
  amount: number;
  currency: string;
  /** Base units per one unit of `currency` (e.g. 0.00025 USD per KHR). */
  txnRate?: number;
};

/** Converts the receivable's base-currency amount back into whole riel. */
function toRiel(item: ReceivableItem) {
  if (item.currency === "KHR" && item.txnRate && item.txnRate > 0) {
    return Math.round(item.amount / item.txnRate);
  }
  return item.amount;
}

/** Last day of the current month as YYYY-MM-DD. */
function endOfMonth() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
}

async function fetchCustomerInvoices(
  instituteId: string,
  customerId: string,
): Promise<Invoice[]> {
  const response = await fetch(`${RECEIVABLE_URL}/${instituteId}/list`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      asOf: endOfMonth(),
      tid: "",
      grid: "",
      key: {},
      id: customerId,
      type: "cus",
    }),
  });
  if (!response.ok) {
    throw new Error(`Invoice request failed (${response.status})`);
  }
  const body = (await response.json()) as { data?: ReceivableItem[] };
  return (body.data ?? []).map((item) => ({
    id: item.id,
    code: item.code,
    reference: item.referenceNo,
    date: item.date,
    amountInRiel: toRiel(item),
    currency: item.currency,
    amountUsd: item.amount,
  }));
}

const INVOICE_LIST_URL =
  "https://apis.banhji.com/transaction-billing/invoice/institute";

export type InvoiceHistoryItem = Invoice & {
  amount: number;
  currency: string;
  paid: boolean;
};

type InvoiceListItem = {
  id: string;
  referenceNo: string;
  date: string;
  /** Amount in txnCurrency; exchangeAmount is the base-currency value. */
  amount: number;
  exchangeAmount?: number;
  txnCurrency?: string;
  remainingAmount: number;
};

async function fetchInvoiceHistory(
  instituteId: string,
  customerId: string,
  range: DateRange,
): Promise<InvoiceHistoryItem[]> {
  const response = await fetch(`${INVOICE_LIST_URL}/${instituteId}/list`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      search: "",
      type: "Invoice funnel",
      ...rangeDates(range),
      key: {},
      isSummarize: 0,
      empId: "",
      id: customerId,
      segId: "",
      locId: "",
      status: 0,
      referenceNo: "",
      invType: "-",
    }),
  });
  if (!response.ok) {
    throw new Error(`Invoice list request failed (${response.status})`);
  }
  const body = (await response.json()) as { data?: InvoiceListItem[] };
  return (body.data ?? []).map((item) => ({
    id: item.id,
    code: "",
    reference: item.referenceNo,
    date: item.date.slice(0, 10),
    amountInRiel: item.amount,
    amount: item.exchangeAmount ?? item.amount,
    currency: "USD",
    paid: item.remainingAmount <= 0,
  }));
}

const unpaidKey = (instituteId: string, customerId: string) => `unpaid-${instituteId}-${customerId}`;

/** The last saved unpaid invoices, shown instantly while fresh ones load. */
export function getCachedCustomerInvoices(instituteId: string, customerId: string) {
  return readOfflineCache<Invoice[]>(unpaidKey(instituteId, customerId));
}

/** Unpaid invoices for the customer; falls back to the last saved copy when offline. */
export function getCustomerInvoices(
  instituteId: string,
  customerId: string,
): Promise<Invoice[]> {
  return withOfflineCache(unpaidKey(instituteId, customerId), () => fetchCustomerInvoices(instituteId, customerId));
}

/** Invoice history for the customer; falls back to the last saved copy when offline. */
export function getInvoiceHistory(
  instituteId: string,
  customerId: string,
  range: DateRange,
): Promise<InvoiceHistoryItem[]> {
  return withOfflineCache(`invoices-${instituteId}-${customerId}-${range}`, () => fetchInvoiceHistory(instituteId, customerId, range));
}
