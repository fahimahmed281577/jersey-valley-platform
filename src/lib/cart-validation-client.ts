"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProductSize } from "@/lib/brand";
import { getDeliveryChargeBDT, type DeliveryZone } from "@/lib/delivery";
import type {
  CartItem,
  CartValidationItemResult,
  CartValidationResponse,
} from "@/types/cart";

/**
 * PHASE 5 (JV-FIN-003) — Authoritative Cart & Checkout Validation Client
 * ---------------------------------------------------------------------------
 * Integrates `POST /api/cart/validate` across `/cart` and `/checkout` while:
 * - Keeping server-authoritative values distinct from cached `localStorage` items.
 * - Immediately invalidating prior validation results whenever cart items/quantities change.
 * - Aborting/ignoring out-of-order responses via `AbortController` + request sequence IDs.
 * - Detecting per-line price updates (`cachedUnitPriceBDT !== serverUnitPriceBDT`).
 * - Surfacing variant-wide stock warnings, unavailable items, expired carts, and
 *   recoverable server-unavailable states with an explicit retry action.
 */

export const SAFE_CATALOGUE_UNAVAILABLE_WARNING =
  "We could not verify live catalogue availability right now. Please try again shortly.";

export type CartValidationStatus =
  | "idle"
  | "checking"
  | "ready"
  | "invalid"
  | "expired"
  | "unavailable";

export type CartPriceChangeNotice = {
  lineKey: string;
  name: string;
  size: ProductSize;
  previousUnitPriceBDT: number;
  currentUnitPriceBDT: number;
};

export type EvaluatedCartValidation = {
  status: CartValidationStatus;
  mode: "live_supabase" | "conceptual_demo";
  expired: boolean;
  canProceed: boolean;
  byNormalizedLineKey: Map<string, CartValidationItemResult>;
  priceChanges: CartPriceChangeNotice[];
  warnings: string[];
  unavailableMessage: string | null;
  authoritativeSubtotalBDT: number | null;
  authoritativeDeliveryChargeBDT: number;
  authoritativeTotalBDT: number | null;
};

/**
 * Normalizes a cart `lineKey` (`productId::size::customName::customNumber`) so
 * lowercase UUIDs returned by `order-service.ts` always match client cart lines.
 */
export function normalizeCartLineLookupKey(lineKey: string): string {
  const parts = lineKey.split("::");
  if (parts.length === 0) return lineKey;
  const [productId, ...rest] = parts;
  return [productId.trim().toLowerCase(), ...rest].join("::");
}

/**
 * Deterministic signature of cart contents + expiry. Excludes `deliveryZone`
 * because delivery charges (`৳70` / `৳120`) are deterministic constants and
 * switching zones does not alter product prices or variant stock in Supabase.
 */
export function buildCartValidationSignature(
  expiresAt: number,
  items: readonly CartItem[],
): string {
  if (items.length === 0) return "empty";
  const itemPart = items
    .map(
      (item) =>
        `${normalizeCartLineLookupKey(item.lineKey)}@${item.quantity}@${
          item.unitPriceBDT ?? "null"
        }`,
    )
    .join("|");
  return `${expiresAt}::${itemPart}`;
}

function dedupeMessages(messages: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of messages) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function isCartValidationResponseShape(
  value: unknown,
): value is CartValidationResponse {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<CartValidationResponse>;
  return (
    typeof v.valid === "boolean" &&
    typeof v.expired === "boolean" &&
    (v.mode === "live_supabase" || v.mode === "conceptual_demo") &&
    Array.isArray(v.items) &&
    Array.isArray(v.warnings)
  );
}

/**
 * Pure evaluator mapping an HTTP status + JSON body from `POST /api/cart/validate`
 * against the current client cart lines and selected `deliveryZone`.
 */
export function evaluateCartValidationResult(params: {
  items: readonly CartItem[];
  deliveryZone: DeliveryZone;
  httpStatus: number;
  payload: unknown;
}): EvaluatedCartValidation {
  const { items, deliveryZone, httpStatus, payload } = params;
  const authoritativeDeliveryChargeBDT = getDeliveryChargeBDT(deliveryZone);
  const fallbackMode: "live_supabase" | "conceptual_demo" = items.every(
    (i) => i.isConceptual,
  )
    ? "conceptual_demo"
    : "live_supabase";

  // Expired cart (HTTP 410 or explicit `expired: true`)
  if (
    httpStatus === 410 ||
    (isCartValidationResponseShape(payload) && payload.expired === true)
  ) {
    const warnings = isCartValidationResponseShape(payload)
      ? dedupeMessages(payload.warnings)
      : ["Your saved guest cart expired after 7 days."];
    return {
      status: "expired",
      mode: isCartValidationResponseShape(payload) ? payload.mode : fallbackMode,
      expired: true,
      canProceed: false,
      byNormalizedLineKey: new Map(),
      priceChanges: [],
      warnings,
      unavailableMessage: null,
      authoritativeSubtotalBDT: null,
      authoritativeDeliveryChargeBDT,
      authoritativeTotalBDT: null,
    };
  }

  // Non-200 HTTP error or unexpected JSON shape -> server validation unavailable
  if (httpStatus !== 200 || !isCartValidationResponseShape(payload)) {
    const errText =
      payload &&
      typeof payload === "object" &&
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : SAFE_CATALOGUE_UNAVAILABLE_WARNING;
    return {
      status: "unavailable",
      mode: fallbackMode,
      expired: false,
      canProceed: false,
      byNormalizedLineKey: new Map(),
      priceChanges: [],
      warnings: [],
      unavailableMessage: errText,
      authoritativeSubtotalBDT: null,
      authoritativeDeliveryChargeBDT,
      authoritativeTotalBDT: null,
    };
  }

  // Detect live Supabase unconfigured / upstream PostgREST read failure branch
  // (`order-service.ts:500-544` returns HTTP 200 with valid: false, items: [], warnings: [SAFE_CATALOGUE_ERROR_MESSAGE])
  const isServerCatalogueUnavailable =
    payload.mode === "live_supabase" &&
    !payload.valid &&
    payload.items.length === 0 &&
    payload.warnings.some((w) => w === SAFE_CATALOGUE_UNAVAILABLE_WARNING);

  if (isServerCatalogueUnavailable) {
    return {
      status: "unavailable",
      mode: "live_supabase",
      expired: false,
      canProceed: false,
      byNormalizedLineKey: new Map(),
      priceChanges: [],
      warnings: [],
      unavailableMessage: SAFE_CATALOGUE_UNAVAILABLE_WARNING,
      authoritativeSubtotalBDT: null,
      authoritativeDeliveryChargeBDT,
      authoritativeTotalBDT: null,
    };
  }

  const byNormalizedLineKey = new Map<string, CartValidationItemResult>();
  for (const serverItem of payload.items) {
    // Compute stockStatus from available flag and mode
    const stockStatus: "ok" | "low" | "oos" = serverItem.available ? "ok" : "oos";
    // currentUnitPriceBDT is the server-authoritative unit price
    const currentUnitPriceBDT = serverItem.unitPriceBDT;
    
    byNormalizedLineKey.set(
      normalizeCartLineLookupKey(serverItem.lineKey),
      {
        ...serverItem,
        currentUnitPriceBDT,
        stockStatus,
      },
    );
  }

  const priceChanges: CartPriceChangeNotice[] = [];
  for (const localItem of items) {
    const matched = byNormalizedLineKey.get(
      normalizeCartLineLookupKey(localItem.lineKey),
    );
    if (
      matched &&
      !localItem.isConceptual &&
      typeof localItem.unitPriceBDT === "number" &&
      typeof matched.unitPriceBDT === "number" &&
      localItem.unitPriceBDT !== matched.unitPriceBDT
    ) {
      priceChanges.push({
        lineKey: localItem.lineKey,
        name: localItem.name,
        size: localItem.size,
        previousUnitPriceBDT: localItem.unitPriceBDT,
        currentUnitPriceBDT: matched.unitPriceBDT,
      });
    }
  }

  const warnings = dedupeMessages(payload.warnings);
  const allClientLinesMatchedAndAvailable =
    items.length > 0 &&
    items.every((localItem) => {
      const matched = byNormalizedLineKey.get(
        normalizeCartLineLookupKey(localItem.lineKey),
      );
      return Boolean(matched && matched.available);
    });

  const isReady = payload.valid && allClientLinesMatchedAndAvailable;

  const authoritativeSubtotalBDT =
    isReady && payload.mode === "live_supabase" && typeof payload.subtotalBDT === "number"
      ? payload.subtotalBDT
      : null;

  const authoritativeTotalBDT =
    authoritativeSubtotalBDT !== null
      ? authoritativeSubtotalBDT + authoritativeDeliveryChargeBDT
      : null;

  return {
    status: isReady ? "ready" : "invalid",
    mode: payload.mode,
    expired: false,
    canProceed: isReady,
    byNormalizedLineKey,
    priceChanges,
    warnings,
    unavailableMessage: null,
    authoritativeSubtotalBDT,
    authoritativeDeliveryChargeBDT,
    authoritativeTotalBDT,
  };
}

export async function requestAuthoritativeCartValidation(params: {
  expiresAt: number;
  deliveryZone: DeliveryZone;
  items: readonly CartItem[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<EvaluatedCartValidation> {
  const { expiresAt, deliveryZone, items, signal, fetchImpl = fetch } = params;
  const authoritativeDeliveryChargeBDT = getDeliveryChargeBDT(deliveryZone);
  const fallbackMode: "live_supabase" | "conceptual_demo" = items.every(
    (i) => i.isConceptual,
  )
    ? "conceptual_demo"
    : "live_supabase";

  try {
    const response = await fetchImpl("/api/cart/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        expiresAt,
        deliveryZone,
        items: items.map((item) => ({
          productId: item.productId,
          size: item.size,
          quantity: item.quantity,
          customPrint: item.customPrint,
        })),
      }),
      signal,
    });

    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    return evaluateCartValidationResult({
      items,
      deliveryZone,
      httpStatus: response.status,
      payload: data,
    });
  } catch (err) {
    if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") {
      throw err;
    }
    return {
      status: "unavailable",
      mode: fallbackMode,
      expired: false,
      canProceed: false,
      byNormalizedLineKey: new Map(),
      priceChanges: [],
      warnings: [],
      unavailableMessage:
        "Unable to reach the validation service. Please check your connection and retry.",
      authoritativeSubtotalBDT: null,
      authoritativeDeliveryChargeBDT,
      authoritativeTotalBDT: null,
    };
  }
}

export type UseAuthoritativeCartValidationResult = EvaluatedCartValidation & {
  signature: string;
  revalidateNow: () => Promise<EvaluatedCartValidation>;
  getValidationForItem: (lineKey: string) => CartValidationItemResult | undefined;
};

export function useAuthoritativeCartValidation(params: {
  isHydrated: boolean;
  expiresAt: number;
  deliveryZone: DeliveryZone;
  items: readonly CartItem[];
  onExpired?: () => void;
}): UseAuthoritativeCartValidationResult {
  const { isHydrated, expiresAt, deliveryZone, items, onExpired } = params;

  const signature = useMemo(
    () => buildCartValidationSignature(expiresAt, items),
    [expiresAt, items],
  );

  const [settled, setSettled] = useState<{
    signature: string;
    result: EvaluatedCartValidation;
  } | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const latestParamsRef = useRef({ expiresAt, deliveryZone, items, signature, onExpired });
  latestParamsRef.current = { expiresAt, deliveryZone, items, signature, onExpired };

  const executeValidation = useCallback(async (): Promise<EvaluatedCartValidation> => {
    const current = latestParamsRef.current;
    const authoritativeDeliveryChargeBDT = getDeliveryChargeBDT(
      current.deliveryZone,
    );

    if (current.items.length === 0) {
      const idleResult: EvaluatedCartValidation = {
        status: "idle",
        mode: "conceptual_demo",
        expired: false,
        canProceed: false,
        byNormalizedLineKey: new Map(),
        priceChanges: [],
        warnings: [],
        unavailableMessage: null,
        authoritativeSubtotalBDT: 0,
        authoritativeDeliveryChargeBDT,
        authoritativeTotalBDT: authoritativeDeliveryChargeBDT,
      };
      setSettled({ signature: "empty", result: idleResult });
      return idleResult;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;
    const reqSignature = current.signature;

    // Immediately mark previous settled result stale when manually retrying
    setSettled((prev) => (prev?.signature === reqSignature ? null : prev));

    const evaluated = await requestAuthoritativeCartValidation({
      expiresAt: current.expiresAt,
      deliveryZone: current.deliveryZone,
      items: current.items,
      signal: controller.signal,
    });

    // Disregard obsolete responses if a newer request started or cart changed
    if (
      seq !== requestSeqRef.current ||
      latestParamsRef.current.signature !== reqSignature
    ) {
      return evaluated;
    }

    setSettled({ signature: reqSignature, result: evaluated });

    if (evaluated.status === "expired" && typeof latestParamsRef.current.onExpired === "function") {
      latestParamsRef.current.onExpired();
    }

    return evaluated;
  }, []);

  useEffect(() => {
    if (!isHydrated) return;

    if (items.length === 0) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }

    let cancelled = false;
    executeValidation().catch(() => {
      // AbortError is expected when cart mutates rapidly
      if (!cancelled) {
        // handled inside requestAuthoritativeCartValidation
      }
    });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [isHydrated, signature, items.length, executeValidation]);

  const effective = useMemo<EvaluatedCartValidation>(() => {
    const authoritativeDeliveryChargeBDT = getDeliveryChargeBDT(deliveryZone);
    const fallbackMode: "live_supabase" | "conceptual_demo" =
      items.length === 0 || items.every((i) => i.isConceptual)
        ? "conceptual_demo"
        : "live_supabase";

    if (!isHydrated || items.length === 0) {
      return {
        status: "idle",
        mode: fallbackMode,
        expired: false,
        canProceed: false,
        byNormalizedLineKey: new Map(),
        priceChanges: [],
        warnings: [],
        unavailableMessage: null,
        authoritativeSubtotalBDT: items.length === 0 ? 0 : null,
        authoritativeDeliveryChargeBDT,
        authoritativeTotalBDT: items.length === 0 ? authoritativeDeliveryChargeBDT : null,
      };
    }

    // Never treat a settled result from an older cart signature as current
    if (!settled || settled.signature !== signature) {
      return {
        status: "checking",
        mode: fallbackMode,
        expired: false,
        canProceed: false,
        byNormalizedLineKey: new Map(),
        priceChanges: [],
        warnings: [],
        unavailableMessage: null,
        authoritativeSubtotalBDT: null,
        authoritativeDeliveryChargeBDT,
        authoritativeTotalBDT: null,
      };
    }

    // Recompute delivery charge & total synchronously if the customer toggled deliveryZone
    const subtotal = settled.result.authoritativeSubtotalBDT;
    return {
      ...settled.result,
      authoritativeDeliveryChargeBDT,
      authoritativeTotalBDT:
        subtotal !== null ? subtotal + authoritativeDeliveryChargeBDT : null,
    };
  }, [isHydrated, items, signature, settled, deliveryZone]);

  const getValidationForItem = useCallback(
    (lineKey: string): CartValidationItemResult | undefined =>
      effective.byNormalizedLineKey.get(normalizeCartLineLookupKey(lineKey)),
    [effective.byNormalizedLineKey],
  );

  return {
    ...effective,
    signature,
    revalidateNow: executeValidation,
    getValidationForItem,
  };
}
