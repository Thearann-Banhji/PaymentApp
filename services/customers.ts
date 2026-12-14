// Same as billz's VUE_APP_API; set EXPO_PUBLIC_API_URL=https://dev-apis.banhji.com for dev data.
const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://apis.banhji.com";
const CUSTOMER_URL = `${API_URL}/entity-customer/customer/institute`;

type Customer = Record<string, unknown> & {
  id?: string;
  name?: string;
  alternativeName?: string;
  contactAddress?: Record<string, unknown>;
};

/** fetch rejects with a TypeError when there is no connection (not on HTTP errors). */
export function isNetworkError(error: unknown) {
  return error instanceof TypeError;
}

const headers = {
  Accept: "application/json",
  "Content-Type": "application/json",
};

/** Full customer record, as billz IndividualCustomer.vue loads it. */
async function fetchCustomer(instituteId: string, customerId: string): Promise<Customer> {
  const response = await fetch(`${CUSTOMER_URL}/${instituteId}/list/${customerId}`, { headers });
  if (!response.ok) {
    throw new Error(`Customer request failed (${response.status})`);
  }
  const body = (await response.json()) as { statusCode?: number; data?: Customer[] | Customer };
  if (body.statusCode !== undefined && body.statusCode !== 200) {
    throw new Error(`Customer request failed (${body.statusCode})`);
  }
  const customer = Array.isArray(body.data) ? body.data[0] : body.data;
  // An unknown id still answers 200 with `data: [{}]`; never save over that.
  if (!customer?.id) throw new Error(`Customer ${customerId} not found`);
  // Older records store an empty note as an object; the Vue page resets it the same way.
  if (typeof customer.noteOnInvoice === "object") customer.noteOnInvoice = "";
  return customer;
}

/** Name, Alternative Name and phone from the customer record (empty when missing). */
export async function fetchCustomerContact(instituteId: string, customerId: string) {
  const customer = await fetchCustomer(instituteId, customerId);
  const phone = customer.contactAddress?.phoneNumber;
  return {
    name: typeof customer.name === "string" ? customer.name.trim() : "",
    alternativeName:
      typeof customer.alternativeName === "string" ? customer.alternativeName.trim() : "",
    phone: typeof phone === "string" || typeof phone === "number" ? String(phone).trim() : "",
  };
}

/**
 * Updates the customer's name, Alternative Name and phone. The `add` endpoint saves the whole
 * record (an existing `id` updates it), so the current one is loaded first and
 * only these fields change.
 */
export async function updateCustomerContact(
  instituteId: string,
  customerId: string,
  changes: { name: string; alternativeName: string; phone: string },
) {
  const customer = await fetchCustomer(instituteId, customerId);
  const response = await fetch(`${CUSTOMER_URL}/${instituteId}/add`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...customer,
      id: customer.id || customerId,
      name: changes.name,
      alternativeName: changes.alternativeName,
      contactAddress: { ...customer.contactAddress, phoneNumber: changes.phone },
    }),
  });
  const body = (await response.json().catch(() => ({}))) as { statusCode?: number };
  if (!response.ok || (body.statusCode !== undefined && body.statusCode !== 201)) {
    throw new Error(`Customer update failed (${body.statusCode ?? response.status})`);
  }
}

/**
 * Saves the Telegram user id on the customer record (field `telegramId`),
 * using the same load-then-save as updateCustomerContact. Skips the save when
 * the record already has this id.
 */
export async function updateCustomerTelegramId(
  instituteId: string,
  customerId: string,
  telegramId: string,
) {
  const customer = await fetchCustomer(instituteId, customerId);
  if (String(customer.telegramId ?? "") === telegramId) return;
  const response = await fetch(`${CUSTOMER_URL}/${instituteId}/add`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...customer, id: customer.id || customerId, telegramId }),
  });
  const body = (await response.json().catch(() => ({}))) as { statusCode?: number };
  if (!response.ok || (body.statusCode !== undefined && body.statusCode !== 201)) {
    throw new Error(`Customer Telegram update failed (${body.statusCode ?? response.status})`);
  }
}

export type TelegramAccount = {
  id: string;
  institute: string;
  name: string;
  alternativeName: string;
  phone: string;
};

/**
 * Customers (in any institute) linked to the Telegram user who opened the Mini App.
 * The server reads the user from the signed `initData`, never from a plain id.
 */
export async function fetchTelegramAccounts(initData: string): Promise<TelegramAccount[]> {
  const response = await fetch(`${API_URL}/entity-customer/customer/telegram/accounts`, {
    method: "POST",
    headers,
    body: JSON.stringify({ initData }),
  });
  if (!response.ok) throw new Error(`Telegram accounts request failed (${response.status})`);
  const body = (await response.json()) as { data?: unknown };
  if (!Array.isArray(body.data)) return [];
  return body.data.filter(
    (item): item is TelegramAccount =>
      !!item && typeof item.id === "string" && typeof item.institute === "string",
  );
}
