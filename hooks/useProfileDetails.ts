import { useSyncExternalStore } from "react";
import { flushToCloud, getJson, getItem, hasItem, removeItem, setItem, setJson } from "../services/storage";

export type ProfileDetails = {
  /** Customer id */
  id: string;
  institute: string;
  contract: string;
  contractId: string;
  phone: string;
  name: string;
  alternativeName: string;
};

// Saved on the device (documents folder on native, localStorage on web/Telegram).
const DETAILS_KEY = "profile.json";
// Every customer signed in on this device (one Telegram user may pay for several).
const ACCOUNTS_KEY = "profile-accounts.json";
// "1" when every account's transactions are shown together (the default), "0" for one account.
const VIEW_ALL_KEY = "account-view-all";
// JSON list of account keys signed out here; the Telegram sync doesn't re-add them.
const HIDDEN_KEY = "profile-hidden.json";
// JSON list of account keys whose offline edit still has to be sent.
const PENDING_KEY = "profile-pending.json";
const FIELDS = ["id", "institute", "contract", "contractId", "phone", "name", "alternativeName"] as const;
// No demo data: before sign-in (or for fields the QR doesn't carry) values are
// empty, so only the scanned code and the customer API fill the profile.
const defaults: ProfileDetails = {
  id: "",
  institute: "",
  contract: "",
  contractId: "",
  phone: "",
  name: "",
  alternativeName: "",
};

/** Fills missing or non-string fields from `fallback`. */
function normalize(raw: Record<string, unknown>, fallback: ProfileDetails): ProfileDetails {
  const result = { ...fallback };
  for (const key of FIELDS) {
    const value = raw[key];
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value).trim();
      if (text) result[key] = text;
    }
  }
  return result;
}

/** Identifies a customer account: the same customer id can exist in two institutes. */
export function accountKey(account: Pick<ProfileDetails, "institute" | "id">) {
  return `${account.institute}:${account.id}`;
}

let details: ProfileDetails = defaults;
let accounts: ProfileDetails[] = [];
let signedIn = false;
let viewAll = getItem(VIEW_ALL_KEY) !== "0";

/** (Re)reads the saved profile, e.g. after Telegram CloudStorage restored it. */
export function reloadProfileDetails() {
  const saved = getJson<Record<string, unknown>>(DETAILS_KEY);
  details = saved ? normalize(saved, defaults) : defaults;
  signedIn = saved !== null;
  const list = getJson<unknown>(ACCOUNTS_KEY);
  accounts = Array.isArray(list)
    ? list
        .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
        .map((item) => normalize(item, defaults))
        .filter((item) => item.id && item.institute)
    : [];
  // A list merged from another device may still hold accounts signed out here.
  const hidden = hiddenKeys();
  const currentKey = signedIn ? accountKey(details) : "";
  accounts = accounts.filter((a) => accountKey(a) === currentKey || !hidden.includes(accountKey(a)));
  // Older installs saved only the current profile: start the list with it.
  if (signedIn && details.id && !accounts.some((a) => accountKey(a) === accountKey(details))) {
    accounts = [...accounts, details];
  }
  listeners.forEach((listener) => listener());
}
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
reloadProfileDetails();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getDetails() {
  return details;
}

/** Makes `next` the current profile and keeps the account list in step with it. */
async function setCurrent(next: ProfileDetails) {
  if (!setJson(DETAILS_KEY, next)) throw new Error("Unable to save profile.");
  const key = accountKey(next);
  const index = accounts.findIndex((account) => accountKey(account) === key);
  accounts = index === -1 ? [...accounts, next] : accounts.map((a, i) => (i === index ? next : a));
  setJson(ACCOUNTS_KEY, accounts);
  details = next;
  signedIn = true;
  notify();
  // In Telegram, make sure the backup is saved before the user can close the app.
  await Promise.all([flushToCloud(DETAILS_KEY), flushToCloud(ACCOUNTS_KEY)]);
}

/** Saves a partial update merged over the current profile. */
export async function saveProfileDetails(next: Partial<ProfileDetails>) {
  await setCurrent({ ...details, ...next });
}

/**
 * Signs in with a scanned profile and keeps the other accounts. A customer
 * already on this device keeps its saved name/phone unless the code has new ones.
 */
export async function addAccount(profile: ProfileDetails) {
  setHidden(accountKey(profile), false);
  const known = accounts.find((account) => accountKey(account) === accountKey(profile));
  const filled = Object.fromEntries(Object.entries(profile).filter(([, value]) => value !== ""));
  await setCurrent({ ...defaults, ...known, ...filled });
}

/**
 * Adds accounts found on the server (e.g. every customer linked to this Telegram
 * user) without changing the current one; saved name/phone of known accounts
 * are filled in only where empty. When nobody is signed in, the first becomes current.
 */
export async function mergeAccounts(found: Partial<ProfileDetails>[]) {
  const hidden = hiddenKeys();
  const incoming = found
    .map((item) => normalize(item, defaults))
    .filter((item) => item.id && item.institute && !hidden.includes(accountKey(item)));
  if (!incoming.length) return;
  let changed = false;
  const next = [...accounts];
  for (const item of incoming) {
    const index = next.findIndex((account) => accountKey(account) === accountKey(item));
    if (index === -1) {
      next.push(item);
      changed = true;
      continue;
    }
    const known = next[index];
    const filled = { ...known };
    for (const field of FIELDS) if (!filled[field] && item[field]) filled[field] = item[field];
    if (FIELDS.some((field) => filled[field] !== known[field])) {
      next[index] = filled;
      changed = true;
    }
  }
  if (!signedIn) {
    accounts = next;
    await setCurrent(next[0]);
    return;
  }
  if (!changed) return;
  accounts = next;
  const current = accounts.find((account) => accountKey(account) === accountKey(details));
  if (current && current !== details) {
    await setCurrent(current);
    return;
  }
  setJson(ACCOUNTS_KEY, accounts);
  notify();
  await flushToCloud(ACCOUNTS_KEY);
}

/** Makes another saved account the current one. */
export async function switchAccount(key: string) {
  const account = accounts.find((item) => accountKey(item) === key);
  if (account && key !== accountKey(details)) await setCurrent(account);
}

/** Shows every account's transactions together (true) or only the current account's. */
export function setViewAll(next: boolean) {
  if (next === viewAll) return;
  viewAll = next;
  setItem(VIEW_ALL_KEY, next ? "1" : "0");
  notify();
}

const getViewAll = () => viewAll;

/** True when "All accounts" is selected; follows setViewAll. */
export function useViewAll() {
  return useSyncExternalStore(subscribe, getViewAll);
}

const getAccounts = () => accounts;

/** All accounts signed in on this device, the current one included. */
export function useAccounts() {
  return useSyncExternalStore(subscribe, getAccounts);
}

function hiddenKeys(): string[] {
  const saved = getJson<unknown>(HIDDEN_KEY);
  return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === "string") : [];
}

function setHidden(key: string, hidden: boolean) {
  const others = hiddenKeys().filter((item) => item !== key);
  setJson(HIDDEN_KEY, hidden ? [...others, key] : others);
}

function pendingKeys(): string[] {
  const saved = getJson<unknown>(PENDING_KEY);
  if (Array.isArray(saved)) return saved.filter((key): key is string => typeof key === "string");
  // Older installs saved "{}" for the (only) current account.
  return hasItem(PENDING_KEY) ? [accountKey(details)] : [];
}

/** True when an offline edit of the current account still has to be sent to the server. */
export function hasPendingSync() {
  return pendingKeys().includes(accountKey(details));
}

export function setPendingSync(pending: boolean, key = accountKey(details)) {
  const others = pendingKeys().filter((item) => item !== key);
  const next = pending ? [...others, key] : others;
  if (next.length) setJson(PENDING_KEY, next);
  else removeItem(PENDING_KEY);
}

/** True once a QR sign-in (or profile edit) has been saved on this device. */
export function isSignedIn() {
  return signedIn;
}

const getSignedIn = () => signedIn;

/** Reactive sign-in state; re-renders on sign-in, sign-out and restore. */
export function useSignedIn() {
  return useSyncExternalStore(subscribe, getSignedIn);
}

/**
 * Signs the current account out. When other accounts are saved, the next one
 * becomes current and this returns true; otherwise sign-in shows next launch.
 */
export async function signOut(): Promise<boolean> {
  const key = accountKey(details);
  setPendingSync(false, key);
  // Stays signed out even though the server still links it to this Telegram user.
  setHidden(key, true);
  accounts = accounts.filter((account) => accountKey(account) !== key);
  if (accounts.length) {
    await setCurrent(accounts[0]);
    return true;
  }
  removeItem(ACCOUNTS_KEY);
  removeItem(DETAILS_KEY);
  details = defaults;
  signedIn = false;
  notify();
  return false;
}

/** Decodes a base64 string, or returns null when it isn't valid base64. */
function decodeBase64(text: string): string | null {
  try {
    return /^[A-Za-z0-9+/_-]+={0,2}$/.test(text)
      ? decodeURIComponent(escape(atob(text.replace(/-/g, "+").replace(/_/g, "/"))))
      : null;
  } catch {
    return null;
  }
}

/** Reads `a=1&b=2` (the query part of a link, or the whole text) into an object. */
function parseQuery(text: string): Record<string, string> {
  const query = text.includes("?") ? text.slice(text.indexOf("?") + 1) : text;
  const result: Record<string, string> = {};
  for (const pair of query.split("#")[0].split("&")) {
    const [key, ...rest] = pair.split("=");
    if (key && rest.length) {
      try {
        result[decodeURIComponent(key)] = decodeURIComponent(rest.join("=").replace(/\+/g, " "));
      } catch {
        // Skip malformed pairs.
      }
    }
  }
  return result;
}

/** Turns the QR text into an object: JSON, base64 JSON, or a link/query string. */
function readQrObject(data: string, depth = 0): Record<string, unknown> | null {
  const text = data.trim();
  try {
    const raw = JSON.parse(text);
    if (raw && typeof raw === "object") return raw;
    // A JSON string holding JSON (double-encoded).
    if (typeof raw === "string" && depth < 2) return readQrObject(raw, depth + 1);
  } catch {
    // Not JSON; try the other formats.
  }
  if (depth < 2) {
    const decoded = decodeBase64(text);
    if (decoded) {
      const fromBase64 = readQrObject(decoded, depth + 1);
      if (fromBase64) return fromBase64;
    }
  }
  const query = parseQuery(text);
  if (!Object.keys(query).length) return null;
  // A link may carry the whole profile in one parameter, e.g. ?data=<json or base64>.
  if (depth < 2) {
    for (const key of ["data", "d", "q", "payload", "profile", "token"]) {
      const nested = query[key] ? readQrObject(query[key], depth + 1) : null;
      if (nested) return nested;
    }
  }
  return query;
}

/**
 * Parses a sign-in QR payload with id, institute, contract, contractId, phone
 * and name, given as JSON, base64 JSON or a link's query string. Returns null
 * when it isn't a valid profile code.
 */
export function parseProfileQr(data: string): ProfileDetails | null {
  const raw = readQrObject(data);
  if (!raw) return null;
  const empty: ProfileDetails = {
    id: "",
    institute: "",
    contract: "",
    contractId: "",
    phone: "",
    name: "",
    alternativeName: "",
  };
  const parsed = normalize(withAliases(raw), empty);
  return parsed.id && parsed.institute ? parsed : null;
}

// Other names generated codes use for each profile field, checked in order.
const ALIASES: Record<(typeof FIELDS)[number], string[]> = {
  id: ["id", "customerId", "customer_id", "cusId", "cus_id", "personId"],
  institute: ["institute", "insttitute", "instituteId", "institute_id", "instId", "inst_id", "inst"],
  contract: ["contract", "contractNo", "contractNumber", "contract_no", "contractRef"],
  contractId: ["contractId", "contract_id"],
  phone: ["phone", "phoneNumber", "phone_number", "mobile", "tel"],
  name: ["name", "customerName", "customer_name", "fullName", "full_name"],
  alternativeName: ["alternativeName", "alternative_name", "altName"],
};

/**
 * Maps alternative key names onto the profile fields. Also looks inside a
 * nested `data` or `customer` object, e.g. {"customer":{"id":"cus-…"}}.
 */
function withAliases(raw: Record<string, unknown>): Record<string, unknown> {
  const sources = [raw];
  for (const key of ["data", "customer", "profile"]) {
    const nested = raw[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      sources.push(nested as Record<string, unknown>);
    }
  }
  const result: Record<string, unknown> = {};
  for (const field of FIELDS) {
    for (const source of sources) {
      const key = ALIASES[field].find((name) => {
        const value = source[name];
        return (typeof value === "string" && value.trim() !== "") || typeof value === "number";
      });
      if (key) {
        result[field] = source[key];
        break;
      }
    }
  }
  return result;
}

/** Current profile (from QR sign-in or Profile edits); updates everywhere when saved. */
export function useProfileDetails() {
  return useSyncExternalStore(subscribe, getDetails);
}

/** Non-hook access for code outside React render. */
export { getDetails as getProfileDetails };
