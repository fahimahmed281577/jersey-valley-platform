import type { OrderReceipt, OrderStatus } from "@/types/order";

/**
 * PHASE 5 (JV-FIN-004) — Order Receipt Storage & Tracking URL Privacy Helpers
 * ---------------------------------------------------------------------------
 * Rules enforced:
 * 1. Live commercial receipts (`mode === "live_supabase"`, `isDemonstrationPreview === false`)
 *    are NEVER written to persistent `localStorage`.
 * 2. Live receipts are stored exclusively in tab-scoped `sessionStorage` inside a
 *    versioned envelope carrying an explicit `expiresAt` timestamp (30 minutes TTL).
 *    Expired or malformed envelopes are immediately purged upon read.
 * 3. Persistent `localStorage` demo history (`jv_demo_orders_history_v1`) is reserved
 *    strictly for genuine conceptual demo previews (`isDemonstrationPreview === true`
 *    and `mode === "conceptual_demo"` and `JV-DEMO-` order prefix). Any legacy live
 *    records encountered in `jv_demo_orders_history_v1` or `jv_demo_orders_v1` are
 *    scrubbed on access without disturbing legitimate demo previews or unrelated keys.
 * 4. Order tracking URLs contain ONLY the `order` query parameter (`/track-order?order=...`)
 *    and never embed `phone`, `order_phone`, or any other customer PII.
 */

export const LAST_ORDER_STORAGE_KEY = "jv_last_order_receipt_v1";
export const DEMO_ORDERS_HISTORY_KEY = "jv_demo_orders_history_v1";
export const LEGACY_DEMO_ORDERS_KEY = "jv_demo_orders_v1";

/** Explicit 30-minute tab-session lifetime for live confirmation receipts. */
export const LIVE_ORDER_RECEIPT_TTL_MS = 30 * 60 * 1000;
export const MAX_DEMO_HISTORY_ITEMS = 20;

const VALID_ORDER_STATUSES: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
];

export type SessionOrderReceiptEnvelope = {
  version: 1;
  savedAt: number;
  expiresAt: number;
  receipt: OrderReceipt;
};

function getSafeSessionStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function getSafeLocalStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isValidOrderReceiptShape(value: unknown): value is OrderReceipt {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<OrderReceipt>;

  if (r.mode !== "live_supabase" && r.mode !== "conceptual_demo") return false;
  if (typeof r.isDemonstrationPreview !== "boolean") return false;

  // Enforce strict mode/flag consistency so a live record can never masquerade as demo or vice versa
  if (r.mode === "live_supabase" && r.isDemonstrationPreview !== false) {
    return false;
  }
  if (r.mode === "conceptual_demo" && r.isDemonstrationPreview !== true) {
    return false;
  }

  if (typeof r.orderNumber !== "string" || r.orderNumber.trim().length < 6) {
    return false;
  }
  if (!VALID_ORDER_STATUSES.includes(r.status as OrderStatus)) return false;
  if (typeof r.stockDeducted !== "boolean") return false;
  if (
    r.paymentMethod !== "Cash on Delivery" &&
    r.paymentMethod !== "bKash" &&
    r.paymentMethod !== "Nagad"
  ) {
    return false;
  }
  if (typeof r.createdAt !== "string" || !r.createdAt.trim()) return false;

  const customer = r.customer;
  if (
    !customer ||
    typeof customer !== "object" ||
    typeof customer.customerName !== "string" ||
    !customer.customerName.trim() ||
    typeof customer.orderPhone !== "string" ||
    !customer.orderPhone.trim() ||
    (customer.deliveryZone !== "inside_sylhet" &&
      customer.deliveryZone !== "outside_sylhet") ||
    typeof customer.deliveryZoneLabel !== "string" ||
    typeof customer.deliveryAddress !== "string" ||
    !customer.deliveryAddress.trim()
  ) {
    return false;
  }

  const totals = r.totals;
  if (
    !totals ||
    typeof totals !== "object" ||
    typeof totals.itemCount !== "number" ||
    typeof totals.deliveryChargeBDT !== "number" ||
    (totals.subtotalBDT !== null && typeof totals.subtotalBDT !== "number") ||
    (totals.totalBDT !== null && typeof totals.totalBDT !== "number")
  ) {
    return false;
  }

  if (!Array.isArray(r.items) || r.items.length === 0) return false;

  return true;
}

/**
 * True strictly for genuine Conceptual Demo Preview receipts (`JV-DEMO-...`).
 * Live commercial orders always return `false`.
 */
export function isGenuineDemoReceipt(value: unknown): value is OrderReceipt {
  if (!isValidOrderReceiptShape(value)) return false;
  return (
    value.isDemonstrationPreview === true &&
    value.mode === "conceptual_demo" &&
    value.orderNumber.trim().toUpperCase().startsWith("JV-DEMO-")
  );
}

/**
 * Strips non-display internal request metadata (`idempotencyKey`) before writing
 * to tab `sessionStorage`, avoiding unnecessary token retention.
 */
export function sanitizeReceiptForStorage(receipt: OrderReceipt): OrderReceipt {
  return {
    ...receipt,
    idempotencyKey: "",
  };
}

function scrubDemoStorageKey(storage: Storage, key: string): OrderReceipt[] {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      storage.removeItem(key);
      return [];
    }

    if (!Array.isArray(parsed)) {
      storage.removeItem(key);
      return [];
    }

    const validDemos = parsed
      .filter(isGenuineDemoReceipt)
      .map(sanitizeReceiptForStorage)
      .slice(0, MAX_DEMO_HISTORY_ITEMS);

    // If non-demo (e.g., legacy live PII) records were present, rewrite or remove immediately
    if (validDemos.length !== parsed.length) {
      if (validDemos.length === 0) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, JSON.stringify(validDemos));
      }
    }

    return validDemos;
  } catch {
    return [];
  }
}

/**
 * Reads persistent demo order history while scrubbing any legacy live-order PII
 * from both `jv_demo_orders_history_v1` and `jv_demo_orders_v1`.
 */
export function loadSanitizedDemoOrderHistory(options?: {
  localStorage?: Storage | null;
}): OrderReceipt[] {
  const local = getSafeLocalStorage(options?.localStorage);
  if (!local) return [];

  const currentDemos = scrubDemoStorageKey(local, DEMO_ORDERS_HISTORY_KEY);
  const legacyDemos = scrubDemoStorageKey(local, LEGACY_DEMO_ORDERS_KEY);

  if (legacyDemos.length === 0) return currentDemos;

  const seen = new Set(currentDemos.map((r) => r.orderNumber.toUpperCase()));
  const merged = [...currentDemos];
  for (const item of legacyDemos) {
    const upper = item.orderNumber.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      merged.push(item);
    }
  }
  return merged.slice(0, MAX_DEMO_HISTORY_ITEMS);
}

/**
 * Stores a newly created receipt safely:
 * - Always writes a short-lived (`LIVE_ORDER_RECEIPT_TTL_MS`) envelope to tab `sessionStorage`.
 * - Writes to `localStorage[DEMO_ORDERS_HISTORY_KEY]` ONLY when `isGenuineDemoReceipt(receipt)` is true.
 * - Also scrubs any legacy live PII from demo `localStorage` keys if present.
 */
export function saveSubmittedOrderReceipt(
  receipt: OrderReceipt,
  options?: {
    now?: number;
    ttlMs?: number;
    sessionStorage?: Storage | null;
    localStorage?: Storage | null;
  },
): void {
  if (!isValidOrderReceiptShape(receipt)) return;

  const now = options?.now ?? Date.now();
  const ttlMs = options?.ttlMs ?? LIVE_ORDER_RECEIPT_TTL_MS;
  const sanitized = sanitizeReceiptForStorage(receipt);

  const session = getSafeSessionStorage(options?.sessionStorage);
  if (session) {
    try {
      const envelope: SessionOrderReceiptEnvelope = {
        version: 1,
        savedAt: now,
        expiresAt: now + ttlMs,
        receipt: sanitized,
      };
      session.setItem(LAST_ORDER_STORAGE_KEY, JSON.stringify(envelope));
    } catch {
      // ignore storage quota errors
    }
  }

  const local = getSafeLocalStorage(options?.localStorage);
  if (local) {
    // Always scrub any legacy live PII in demo keys first
    const existingDemos = loadSanitizedDemoOrderHistory({ localStorage: local });

    if (isGenuineDemoReceipt(sanitized)) {
      try {
        const upperOrder = sanitized.orderNumber.toUpperCase();
        const deduped = existingDemos.filter(
          (r) => r.orderNumber.toUpperCase() !== upperOrder,
        );
        local.setItem(
          DEMO_ORDERS_HISTORY_KEY,
          JSON.stringify([sanitized, ...deduped].slice(0, MAX_DEMO_HISTORY_ITEMS)),
        );
      } catch {
        // ignore storage quota errors
      }
    }
  }
}

/**
 * Loads a confirmation receipt for `/checkout/success`:
 * 1. Reads tab-scoped `sessionStorage[LAST_ORDER_STORAGE_KEY]`, enforcing `version === 1`,
 *    valid `OrderReceipt` shape, and `now <= expiresAt`. Expired or invalid entries are
 *    immediately removed from `sessionStorage`.
 * 2. Falls back to `localStorage` demo history ONLY when `orderParam` explicitly names a
 *    `JV-DEMO-...` conceptual preview order. Live orders are never read from `localStorage`.
 */
export function loadConfirmationReceipt(options?: {
  orderParam?: string | null;
  now?: number;
  sessionStorage?: Storage | null;
  localStorage?: Storage | null;
}): OrderReceipt | null {
  const now = options?.now ?? Date.now();
  const normalizedOrderParam = options?.orderParam?.trim().toUpperCase() || "";

  const session = getSafeSessionStorage(options?.sessionStorage);
  if (session) {
    try {
      const raw = session.getItem(LAST_ORDER_STORAGE_KEY);
      if (raw !== null) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          session.removeItem(LAST_ORDER_STORAGE_KEY);
          parsed = null;
        }

        const env = parsed as Partial<SessionOrderReceiptEnvelope> | null;
        const validEnvelope =
          Boolean(env) &&
          env?.version === 1 &&
          typeof env.savedAt === "number" &&
          Number.isFinite(env.savedAt) &&
          typeof env.expiresAt === "number" &&
          Number.isFinite(env.expiresAt) &&
          now <= env.expiresAt &&
          isValidOrderReceiptShape(env.receipt);

        if (!validEnvelope || !env?.receipt) {
          // Reject and purge expired, unversioned, or malformed session receipts
          session.removeItem(LAST_ORDER_STORAGE_KEY);
        } else if (
          !normalizedOrderParam ||
          env.receipt.orderNumber.trim().toUpperCase() === normalizedOrderParam
        ) {
          return env.receipt;
        }
      }
    } catch {
      // ignore sessionStorage read errors
    }
  }

  // Fallback to persistent demo history ONLY for explicit JV-DEMO-* preview orders
  if (normalizedOrderParam.startsWith("JV-DEMO-")) {
    const demos = loadSanitizedDemoOrderHistory({
      localStorage: options?.localStorage,
    });
    const match = demos.find(
      (r) => r.orderNumber.trim().toUpperCase() === normalizedOrderParam,
    );
    if (match) return match;
  }

  return null;
}

/**
 * Looks up a local Conceptual Demo preview order on `/track-order` (used only when
 * the dev server restarted and `orderNumber` is `JV-DEMO-...`), requiring BOTH
 * `orderNumber` and normalized `order_phone` to match.
 */
export function findDemoOrderInLocalHistory(params: {
  orderNumber: string;
  normalizedPhone: string;
  localStorage?: Storage | null;
}): OrderReceipt | null {
  const cleanId = params.orderNumber.trim().toUpperCase();
  if (!cleanId.startsWith("JV-DEMO-") || !params.normalizedPhone) {
    return null;
  }

  const demos = loadSanitizedDemoOrderHistory({
    localStorage: params.localStorage,
  });
  return (
    demos.find(
      (r) =>
        r.orderNumber.trim().toUpperCase() === cleanId &&
        r.customer.orderPhone === params.normalizedPhone,
    ) ?? null
  );
}

/**
 * Builds a privacy-safe tracking link containing ONLY the Order ID (`?order=...`).
 * Never includes `phone`, `order_phone`, customer name, or address in the URL.
 */
export function buildOrderTrackingHref(orderNumber: string): string {
  const clean = orderNumber.trim();
  return `/track-order?order=${encodeURIComponent(clean)}`;
}

/**
 * Builds the post-checkout receipt link. The confirmed receipt itself is read
 * from tab-scoped `sessionStorage`, so the URL carries only the Order ID.
 */
export function buildOrderConfirmationHref(orderNumber: string): string {
  const clean = orderNumber.trim();
  return `/order-confirmation?order=${encodeURIComponent(clean)}`;
}
