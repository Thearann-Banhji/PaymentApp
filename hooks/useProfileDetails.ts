import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { customer, INSTITUTE_ID } from "../constants/invoice";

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

// Saved in the app's documents folder; web keeps edits for the session only.
const persistent = Platform.OS !== "web";
const DETAILS_FILE = "profile.json";
const FIELDS = ["id", "institute", "contract", "contractId", "phone", "name", "alternativeName"] as const;
const defaults: ProfileDetails = {
  id: customer.id,
  institute: INSTITUTE_ID,
  contract: customer.contract,
  contractId: "",
  phone: customer.phone,
  name: customer.name,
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

function loadDetails(): ProfileDetails {
  if (!persistent) return defaults;
  try {
    const file = new File(Paths.document, DETAILS_FILE);
    if (!file.exists) return defaults;
    return normalize(JSON.parse(file.textSync()), defaults);
  } catch {
    return defaults;
  }
}

let details = loadDetails();
// Web keeps no file, so remember a sign-in for the current session only.
let signedInThisSession = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getDetails() {
  return details;
}

/** Saves a partial update merged over the current profile. */
export async function saveProfileDetails(next: Partial<ProfileDetails>) {
  const merged = { ...details, ...next };
  if (persistent) {
    await new File(Paths.document, DETAILS_FILE).write(JSON.stringify(merged));
  }
  details = merged;
  signedInThisSession = true;
  listeners.forEach((listener) => listener());
}

// Marks a name/phone edit made offline that still has to reach the server.
const PENDING_FILE = "profile-pending.json";
let pendingThisSession = false;

/** True when an offline edit still has to be sent to the server. */
export function hasPendingSync() {
  if (!persistent) return pendingThisSession;
  try {
    return new File(Paths.document, PENDING_FILE).exists;
  } catch {
    return false;
  }
}

export function setPendingSync(pending: boolean) {
  pendingThisSession = pending;
  if (!persistent) return;
  try {
    const file = new File(Paths.document, PENDING_FILE);
    if (pending) file.write("{}");
    else if (file.exists) file.delete();
  } catch (error) {
    console.error("Unable to update profile sync state.", error);
  }
}

/** True once a QR sign-in (or profile edit) has been saved on this device. */
export function isSignedIn() {
  if (!persistent) return signedInThisSession;
  try {
    return new File(Paths.document, DETAILS_FILE).exists;
  } catch {
    return false;
  }
}

/** Forgets the saved profile so the next launch shows sign-in. */
export function signOut() {
  if (persistent) {
    try {
      const file = new File(Paths.document, DETAILS_FILE);
      if (file.exists) file.delete();
    } catch (error) {
      console.error("Unable to clear profile.", error);
    }
  }
  setPendingSync(false);
  details = defaults;
  signedInThisSession = false;
  listeners.forEach((listener) => listener());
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
