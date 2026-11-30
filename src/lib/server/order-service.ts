import "server-only";

import { ALL_CONCEPT_PRODUCTS } from "@/lib/concepts";
import {
  findLocalDemoProductByIdOrSlug,
  isLocalDemoCatalogueEnabled,
} from "@/lib/server/demo-catalogue-mode";
import { buildCartLineKey, isCartEnvelopeExpired } from "@/lib/cart-storage";
import { isValidProductSize } from "@/lib/validation";
import type { ProductSize } from "@/lib/brand";
import { upsertCustomerFromOrder } from "@/lib/customers-service";
import {
  incrementCouponUsedCount,
  validateCouponForOrder,
} from "@/lib/coupons-service";
import { markIncompleteOrderRecovered } from "@/lib/incomplete-orders-service";
import { computeCartPricing } from "@/lib/cart-pricing";
import { mergeSiteSettingsConfig } from "@/lib/site-settings-defaults";
import {
  getDeliveryChargeBDT,
  getDeliveryZoneLabel,
  isValidDeliveryZone,
  type DeliveryZone,
} from "@/lib/delivery";
import {
  isSupabaseConfigured,
  logSupabaseDiagnostic,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import {
  formatPaymentMethodLabel,
  isManualMfsMethod,
  isValidPaymentMethod,
  isValidPaymentStatus,
  isValidTrxId,
  normalizeTrxId,
  type PaymentMethodCode,
  type PaymentStatus,
} from "@/lib/payment-config";
import {
  isValidBangladeshPhone,
  MAX_QTY_PER_LINE,
  normalizeBangladeshPhone,
  normalizeOrderNumber,
  validateCustomPrint,
  validateGuestCheckoutCustomer,
} from "@/lib/validation";
import type {
  CartValidationItemResult,
  CartValidationResponse,
} from "@/types/cart";
import type {
  CreateOrderRequestPayload,
  OrderLineReceipt,
  OrderReceipt,
  OrderStatus,
} from "@/types/order";

export const KEY_LIVE_CHECKOUT_ENABLED = "LIVE_CHECKOUT_ENABLED";

/**
 * Fail-closed live checkout kill-switch.
 *
 * Live Supabase order submission (`rpc/create_guest_order_with_items`) stays
 * disabled unless `LIVE_CHECKOUT_ENABLED` is explicitly set to `"true"`.
 * Safe in-memory Conceptual Demo previews (`ALL_CONCEPT_PRODUCTS`) remain
 * unaffected because they never touch Supabase or create real orders.
 */
export function isLiveCheckoutEnabled(): boolean {
  return process.env[KEY_LIVE_CHECKOUT_ENABLED]?.trim() === "true";
}

/**
 * In-memory idempotency & demo preview registry (used only during server process
 * lifetime to prevent duplicate submissions and allow verifying Conceptual Demo
 * tracking previews on `/track-order` without writing fake records to a database).
 */
const demoPreviewByIdempotency = new Map<string, OrderReceipt>();
const demoPreviewByOrderNumber = new Map<string, OrderReceipt>();

/**
 * Order-tracking rate limiting (JV-P4-005)
 * ---------------------------------------------------------------------------
 * Two independent, process-local limiters protect `/api/orders/track`:
 *
 *   1. Per-client-IP sliding window — 10 requests / 60s. Only applied when the
 *      client identity comes from a *trusted* proxy configuration, because
 *      `x-forwarded-for` is client-controlled on an unprotected deployment.
 *   2. Per-Order-ID failed-lookup window — 5 failed (non-matching phone) attempts
 *      per normalized Order ID / 10 minutes. This is the primary brute-force
 *      defence and it never keys on the customer phone number.
 *
 * PRODUCTION LIMITATION (documented, not hidden): these counters live in the
 * memory of a single server process. Multiple serverless instances each keep
 * their own counters, so the effective production limit is per-instance. True
 * distributed limiting would require a shared store (e.g. Upstash Redis / a
 * Postgres table) and has deliberately NOT been added without owner approval.
 */
const trackRateLimitMap = new Map<string, number[]>();
const TRACK_RATE_WINDOW_MS = 60 * 1000;
const TRACK_RATE_MAX_ATTEMPTS = 10;

const trackOrderFailureMap = new Map<string, number[]>();
const TRACK_ORDER_ID_WINDOW_MS = 10 * 60 * 1000;
const TRACK_ORDER_ID_MAX_FAILED_ATTEMPTS = 5;
const TRACK_ORDER_ID_MAX_TRACKED_ENTRIES = 5000;

export function checkTrackOrderRateLimit(clientKey: string, now = Date.now()): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const existing = trackRateLimitMap.get(clientKey) ?? [];
  const active = existing.filter((ts) => now - ts < TRACK_RATE_WINDOW_MS);
  if (active.length >= TRACK_RATE_MAX_ATTEMPTS) {
    const oldest = active[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((TRACK_RATE_WINDOW_MS - (now - oldest)) / 1000),
    );
    trackRateLimitMap.set(clientKey, active);
    return { allowed: false, retryAfterSeconds };
  }
  active.push(now);
  trackRateLimitMap.set(clientKey, active);
  return { allowed: true, retryAfterSeconds: 0 };
}

export type TrackClientIdentity = {
  /** Stable, non-PII rate-limit key. Never contains a phone number. */
  key: string;
  /** True only when the identity came from a verified deployment proxy. */
  trusted: boolean;
  source: "vercel" | "configured_proxy" | "untrusted";
};

/**
 * Resolves the rate-limit identity for a tracking request.
 *
 * `x-forwarded-for` is ONLY honoured when the deployment explicitly declares a
 * trusted proxy (`JV_TRUSTED_PROXY=1`) or runs on Vercel (where the platform
 * overwrites `x-vercel-forwarded-for`). Otherwise the request is treated as
 * untrusted and the shared "untrusted" bucket (no IP limit) applies, so a
 * spoofed header can never buy extra attempts.
 */
export function getTrackClientIdentity(request: Request): TrackClientIdentity {
  if (process.env.VERCEL === "1") {
    const vercelIp = request.headers
      .get("x-vercel-forwarded-for")
      ?.split(",")[0]
      ?.trim();
    if (vercelIp) {
      return { key: `vercel:${vercelIp}`, trusted: true, source: "vercel" };
    }
  }

  if (process.env.JV_TRUSTED_PROXY === "1") {
    const hops = (request.headers.get("x-forwarded-for") ?? "").split(",");
    // Only the final hop is appended by our own proxy; earlier hops are
    // attacker-controlled and must never be used as an identity.
    const lastHop = hops[hops.length - 1]?.trim();
    if (lastHop) {
      return {
        key: `proxy:${lastHop}`,
        trusted: true,
        source: "configured_proxy",
      };
    }
  }

  return { key: "untrusted-client", trusted: false, source: "untrusted" };
}

/** Normalizes an Order ID for use as a rate-limit key (uppercase, no PII). */
function trackOrderKey(orderNumber: string): string {
  return normalizeOrderNumber(orderNumber);
}

function pruneTrackOrderFailureMap(now: number): void {
  if (trackOrderFailureMap.size <= TRACK_ORDER_ID_MAX_TRACKED_ENTRIES) return;
  for (const [key, timestamps] of trackOrderFailureMap) {
    if (timestamps.every((ts) => now - ts >= TRACK_ORDER_ID_WINDOW_MS)) {
      trackOrderFailureMap.delete(key);
    }
  }
  // Still oversized: drop the oldest entries (Map preserves insertion order).
  while (trackOrderFailureMap.size > TRACK_ORDER_ID_MAX_TRACKED_ENTRIES) {
    const oldestKey = trackOrderFailureMap.keys().next().value;
    if (oldestKey === undefined) break;
    trackOrderFailureMap.delete(oldestKey);
  }
}

/**
 * Secondary limiter: has this Order ID accumulated too many failed phone
 * attempts inside the 10-minute window?
 */
export function checkTrackOrderIdRateLimit(
  orderNumber: string,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  const key = trackOrderKey(orderNumber);
  const existing = trackOrderFailureMap.get(key) ?? [];
  const active = existing.filter((ts) => now - ts < TRACK_ORDER_ID_WINDOW_MS);

  if (active.length >= TRACK_ORDER_ID_MAX_FAILED_ATTEMPTS) {
    const oldest = active[0] ?? now;
    trackOrderFailureMap.set(key, active);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((TRACK_ORDER_ID_WINDOW_MS - (now - oldest)) / 1000),
      ),
    };
  }

  if (active.length !== existing.length) {
    trackOrderFailureMap.set(key, active);
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Records one failed (Order ID + phone) lookup. Stores no phone number. */
export function recordTrackOrderFailure(
  orderNumber: string,
  now = Date.now(),
): void {
  const key = trackOrderKey(orderNumber);
  const existing = trackOrderFailureMap.get(key) ?? [];
  const active = existing.filter((ts) => now - ts < TRACK_ORDER_ID_WINDOW_MS);
  active.push(now);
  trackOrderFailureMap.delete(key);
  trackOrderFailureMap.set(key, active);
  pruneTrackOrderFailureMap(now);
}

/** Clears the failure counter for an Order ID after a successful lookup. */
export function clearTrackOrderFailures(orderNumber: string): void {
  trackOrderFailureMap.delete(trackOrderKey(orderNumber));
}

/** Test/diagnostic helper — exposes the configured policy constants. */
export const TRACK_RATE_LIMIT_POLICY = {
  perClientIpWindowMs: TRACK_RATE_WINDOW_MS,
  perClientIpMaxRequests: TRACK_RATE_MAX_ATTEMPTS,
  perOrderIdWindowMs: TRACK_ORDER_ID_WINDOW_MS,
  perOrderIdMaxFailedAttempts: TRACK_ORDER_ID_MAX_FAILED_ATTEMPTS,
} as const;

type SupabaseProductRow = {
  id: string;
  slug: string;
  name: string;
  club: string;
  season: string;
  price_bdt: number;
  image_url?: string | null;
  is_active: boolean;
};

type SupabaseVariantRow = {
  id: string;
  product_id: string;
  size: string;
  stock_quantity: number;
  is_available: boolean;
};

type SupabaseOrderRow = {
  id: string;
  order_number: string;
  idempotency_key: string;
  customer_name: string;
  order_phone: string;
  delivery_zone: DeliveryZone;
  delivery_address: string;
  delivery_notes: string | null;
  payment_method: PaymentMethodCode;
  payment_status?: PaymentStatus | null;
  payment_sender_number?: string | null;
  payment_trx_id?: string | null;
  payment_screenshot_url?: string | null;
  subtotal_bdt: number;
  bundle_discount_bdt?: number | null;
  delivery_charge_bdt: number;
  total_bdt: number;
  status: OrderStatus;
  stock_deducted: boolean;
  created_at: string;
  courier_name?: string | null;
  courier_tracking_code?: string | null;
  courier_status?: string | null;
};

type SupabaseOrderItemRow = {
  product_id: string;
  product_name_snapshot: string;
  club_snapshot: string;
  season_snapshot: string;
  size: string;
  quantity: number;
  unit_price_bdt: number;
  line_total_bdt: number;
  custom_name: string;
  custom_number: string;
};

type SupabaseCreateOrderRpcResponse = {
  status: "created" | "replayed";
  order: SupabaseOrderRow;
};

/**
 * User-safe messages returned to the browser. Raw PostgREST / PostgreSQL error
 * text is never propagated to the client (see JV-P4-004).
 */
export const SAFE_CATALOGUE_ERROR_MESSAGE =
  "We could not verify live catalogue availability right now. Please try again shortly.";
export const SAFE_ORDER_ERROR_MESSAGE =
  "Unable to process your order at this moment. Please try again later.";

/**
 * UUID guard for live Supabase product IDs.
 * Conceptual placeholder IDs (e.g. "featured-home-01") must NEVER be sent to a
 * PostgREST UUID filter, otherwise PostgreSQL raises `22P02` (JV-P4-003).
 */
const LIVE_PRODUCT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidLiveProductId(productId: string): boolean {
  return LIVE_PRODUCT_ID_PATTERN.test(productId.trim());
}

const MAX_ECHOED_PRODUCT_ID = 64;

type CartLineRequest = {
  productId: string;
  kind: "conceptual" | "live";
  size: ProductSize;
  quantity: number;
  customPrint?: { name: string; number: string };
  lineKey: string;
};

type ParsedCartLines = {
  lines: CartLineRequest[];
  warnings: string[];
  hasConceptual: boolean;
  hasLive: boolean;
  hasUnknownProduct: boolean;
};

/**
 * Parses and classifies raw cart lines exactly once, so that Conceptual Demo Mode
 * and live Supabase mode can never share product records inside the same cart.
 */
function parseCartLines(rawItems: unknown): ParsedCartLines {
  const lines: CartLineRequest[] = [];
  const warnings: string[] = [];
  let hasConceptual = false;
  let hasLive = false;
  let hasUnknownProduct = false;

  const list = Array.isArray(rawItems) ? rawItems : [];

  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawProductId =
      typeof item.productId === "string" ? item.productId.trim() : "";
    const size = item.size;
    const quantity =
      typeof item.quantity === "number" ? Math.floor(item.quantity) : 0;

    if (!rawProductId || !isValidProductSize(size) || quantity < 1) {
      warnings.push("An invalid cart item was ignored.");
      continue;
    }

    let clampedQty = Math.min(quantity, MAX_QTY_PER_LINE);
    if (clampedQty !== quantity) {
      warnings.push(`Quantity for size ${size} was capped at ${MAX_QTY_PER_LINE}.`);
    }
    if (clampedQty < 1) clampedQty = 1;

    const customPrintObj =
      item.customPrint && typeof item.customPrint === "object"
        ? (item.customPrint as { name?: string; number?: string })
        : undefined;
    const printCheck = validateCustomPrint(
      customPrintObj?.name,
      customPrintObj?.number,
    );
    const customPrint =
      printCheck.cleanName || printCheck.cleanNumber
        ? { name: printCheck.cleanName, number: printCheck.cleanNumber }
        : undefined;

    const conceptMatch = ALL_CONCEPT_PRODUCTS.find(
      (p) => p.id === rawProductId || p.slug === rawProductId,
    );
    const localDemoMatch = isLocalDemoCatalogueEnabled()
      ? findLocalDemoProductByIdOrSlug(rawProductId)
      : null;
    const demoMatch = conceptMatch ?? localDemoMatch;

    if (demoMatch) {
      hasConceptual = true;
      lines.push({
        productId: demoMatch.id,
        kind: "conceptual",
        size,
        quantity: clampedQty,
        customPrint,
        lineKey: buildCartLineKey(demoMatch.id, size, customPrint),
      });
      continue;
    }

    if (isValidLiveProductId(rawProductId)) {
      hasLive = true;
      const liveProductId = rawProductId.toLowerCase();
      lines.push({
        productId: liveProductId,
        kind: "live",
        size,
        quantity: clampedQty,
        customPrint,
        lineKey: buildCartLineKey(liveProductId, size, customPrint),
      });
      continue;
    }

    // Neither an approved conceptual placeholder nor a well-formed UUID.
    hasUnknownProduct = true;
    warnings.push(
      `Product "${rawProductId.slice(0, MAX_ECHOED_PRODUCT_ID)}" was not found in the active dataset.`,
    );
  }

  return { lines, warnings, hasConceptual, hasLive, hasUnknownProduct };
}

/**
 * Validates a guest cart against 7-day expiration, product/size definitions,
 * and either live Supabase catalogue records or Conceptual Demo Mode rules.
 *
 * The two data sources stay strictly separated:
 *   • Conceptual Demo Mode — approved placeholders only, `unitPriceBDT: null`,
 *     never a price or stock value is invented.
 *   • Live Supabase Mode — active products + product_variants are read from the
 *     database; unit prices, stock availability and subtotal are authoritative
 *     server-side values. Client-supplied prices are ignored entirely.
 */
export async function validateCartOnServer(input: {
  expiresAt?: unknown;
  deliveryZone?: unknown;
  items?: unknown;
}): Promise<CartValidationResponse> {
  const deliveryZone: DeliveryZone = isValidDeliveryZone(input.deliveryZone)
    ? input.deliveryZone
    : "inside_sylhet";
  const deliveryChargeBDT = getDeliveryChargeBDT(deliveryZone);

  if (
    typeof input.expiresAt === "number" &&
    isCartEnvelopeExpired({ expiresAt: input.expiresAt })
  ) {
    return {
      valid: false,
      expired: true,
      mode: isSupabaseConfigured() ? "live_supabase" : "conceptual_demo",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: [],
      warnings: ["Your saved guest cart expired after 7 days."],
    };
  }

  const parsed = parseCartLines(input.items);
  const { lines, warnings } = parsed;

  if (lines.length === 0) {
    return {
      valid: false,
      expired: false,
      mode: "conceptual_demo",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: [],
      warnings:
        warnings.length > 0 ? warnings : ["Your cart is empty. Add at least one jersey."],
    };
  }

  // A cart may never mix conceptual placeholders with live catalogue records.
  if (parsed.hasConceptual && parsed.hasLive) {
    logSupabaseDiagnostic("cart-validate", {
      message: "rejected mixed conceptual/live cart",
    });
    return {
      valid: false,
      expired: false,
      mode: "live_supabase",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: [],
      warnings: [
        "Your cart mixes conceptual placeholder items with live catalogue items. Please keep one product type per cart.",
      ],
    };
  }

  // -------------------------------------------------------------------------
  // CONCEPTUAL DEMO MODE — no prices, no stock, no database access
  // -------------------------------------------------------------------------
  if (!parsed.hasLive) {
    const conceptualItems: CartValidationItemResult[] = lines.map((line) => ({
      lineKey: line.lineKey,
      productId: line.productId,
      size: line.size,
      quantity: line.quantity,
      unitPriceBDT: null,
      currentUnitPriceBDT: null,
      lineSubtotalBDT: null,
      isConceptual: true,
      available: true,
      stockStatus: "ok" as const,
      message: "Conceptual placeholder item (Price TBA).",
    }));

    return {
      valid: conceptualItems.length > 0 && warnings.length === 0,
      expired: false,
      mode: "conceptual_demo",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: conceptualItems,
      warnings,
    };
  }

  // -------------------------------------------------------------------------
  // LIVE SUPABASE MODE — authoritative catalogue prices & stock
  // -------------------------------------------------------------------------
  if (!isSupabaseConfigured()) {
    logSupabaseDiagnostic("cart-validate", {
      message: "live catalogue validation requested without Supabase configuration",
    });
    return {
      valid: false,
      expired: false,
      mode: "live_supabase",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: [],
      warnings: [SAFE_CATALOGUE_ERROR_MESSAGE],
    };
  }

  const liveLines = lines.filter((line) => line.kind === "live");
  const productIds = Array.from(new Set(liveLines.map((line) => line.productId)));
  const idFilter = `in.(${productIds.map((id) => `"${id}"`).join(",")})`;

  const [prodRes, varRes] = await Promise.all([
    supabaseRestRequest<SupabaseProductRow[]>(
      `products?id=${idFilter}&is_active=eq.true&select=id,slug,name,club,season,price_bdt,image_url,is_active`,
    ),
    supabaseRestRequest<SupabaseVariantRow[]>(
      `product_variants?product_id=${idFilter}&select=id,product_id,size,stock_quantity,is_available`,
    ),
  ]);

  if (prodRes.error || varRes.error || !prodRes.data || !varRes.data) {
    logSupabaseDiagnostic("cart-validate", {
      status: prodRes.status || varRes.status,
      message: prodRes.error ?? varRes.error ?? "live catalogue query failed",
    });
    return {
      valid: false,
      expired: false,
      mode: "live_supabase",
      deliveryZone,
      deliveryChargeBDT,
      subtotalBDT: null,
      totalBDT: null,
      items: [],
      warnings: [SAFE_CATALOGUE_ERROR_MESSAGE],
    };
  }

  const prodMap = new Map(prodRes.data.map((p) => [p.id.toLowerCase(), p]));
  const varMap = new Map(
    varRes.data.map((v) => [`${v.product_id.toLowerCase()}::${v.size}`, v]),
  );

  // Variant-wide requested quantity.
  // Supabase (supabase/schema.sql §8 step 2c) aggregates every cart line of a
  // variant — plain or custom-printed — before comparing against stock. The
  // pre-validation must apply the same rule, otherwise a legitimate multi-line
  // cart would pass here and then fail inside the order RPC with a generic 503.
  // Custom print changes the cart-line identity only, never the variant.
  const requestedByVariant = new Map<string, number>();
  for (const line of liveLines) {
    const lineVariant = varMap.get(`${line.productId}::${line.size}`);
    const variantKey = lineVariant
      ? lineVariant.id.toLowerCase()
      : `${line.productId}::${line.size}`;
    requestedByVariant.set(
      variantKey,
      (requestedByVariant.get(variantKey) ?? 0) + line.quantity,
    );
  }

  const liveItems: CartValidationItemResult[] = [];
  let subtotalBDT = 0;
  // One stock warning per variant, not per cart line.
  const stockWarnedVariants = new Set<string>();

  for (const line of liveLines) {
    const dbProd = prodMap.get(line.productId);
    if (!dbProd || dbProd.is_active !== true) {
      liveItems.push({
        lineKey: line.lineKey,
        productId: line.productId,
        size: line.size,
        quantity: line.quantity,
        unitPriceBDT: null,
        currentUnitPriceBDT: null,
        lineSubtotalBDT: null,
        isConceptual: false,
        available: false,
        stockStatus: "oos",
        message: "This jersey is no longer available.",
      });
      warnings.push(
        `A jersey in your cart (size ${line.size}) is no longer available and was removed from the total.`,
      );
      continue;
    }

    const unitPrice = dbProd.price_bdt;
    if (typeof unitPrice !== "number" || !Number.isFinite(unitPrice) || unitPrice < 0) {
      logSupabaseDiagnostic("cart-validate", {
        message: "live product has no usable price_bdt value",
      });
      liveItems.push({
        lineKey: line.lineKey,
        productId: line.productId,
        size: line.size,
        quantity: line.quantity,
        unitPriceBDT: null,
        currentUnitPriceBDT: null,
        lineSubtotalBDT: null,
        isConceptual: false,
        available: false,
        stockStatus: "oos",
        message: "This jersey is not currently priced for sale.",
      });
      warnings.push(
        `A jersey in your cart (size ${line.size}) has no confirmed price. Please try again shortly.`,
      );
      continue;
    }

    const dbVar = varMap.get(`${line.productId}::${line.size}`);
    if (!dbVar || dbVar.is_available !== true) {
      liveItems.push({
        lineKey: line.lineKey,
        productId: line.productId,
        size: line.size,
        quantity: line.quantity,
        unitPriceBDT: unitPrice,
        currentUnitPriceBDT: unitPrice,
        lineSubtotalBDT: null,
        isConceptual: false,
        available: false,
        stockStatus: "oos",
        message: `Size ${line.size} is not available for this jersey.`,
      });
      warnings.push(`Size ${line.size} is out of stock. Please choose another size.`);
      continue;
    }

    const stock = dbVar.stock_quantity;
    const variantKey = dbVar.id.toLowerCase();
    // Everything the cart asks for from this variant, across all cart lines.
    const requestedForVariant =
      requestedByVariant.get(variantKey) ?? line.quantity;

    if (typeof stock !== "number" || !Number.isFinite(stock)) {
      liveItems.push({
        lineKey: line.lineKey,
        productId: line.productId,
        size: line.size,
        quantity: line.quantity,
        unitPriceBDT: unitPrice,
        currentUnitPriceBDT: unitPrice,
        lineSubtotalBDT: null,
        isConceptual: false,
        available: false,
        stockStatus: "oos",
        message: `Size ${line.size} is out of stock.`,
      });
      if (!stockWarnedVariants.has(variantKey)) {
        stockWarnedVariants.add(variantKey);
        warnings.push(`Size ${line.size} is out of stock. Please choose another size.`);
      }
      continue;
    }

    // Variant-wide availability: the SUM of all lines of this variant must fit
    // into the stock that is actually available.
    if (requestedForVariant > stock) {
      const availableUnits = Math.max(0, Math.floor(stock));
      liveItems.push({
        lineKey: line.lineKey,
        productId: line.productId,
        size: line.size,
        quantity: line.quantity,
        unitPriceBDT: unitPrice,
        currentUnitPriceBDT: unitPrice,
        lineSubtotalBDT: null,
        isConceptual: false,
        available: false,
        stockStatus: availableUnits > 0 ? "low" : "oos",
        message:
          availableUnits > 0
            ? `Only ${availableUnits} left in size ${line.size}, but your cart requests ${requestedForVariant} across all lines.`
            : `Size ${line.size} is out of stock.`,
      });
      if (!stockWarnedVariants.has(variantKey)) {
        stockWarnedVariants.add(variantKey);
        warnings.push(
          availableUnits > 0
            ? `Insufficient availability for size ${line.size}: your cart requests ${requestedForVariant} across all lines, but only ${availableUnits} are available. Please reduce the quantity or choose another size.`
            : `Size ${line.size} is out of stock. Please choose another size.`,
        );
      }
      continue;
    }

    const lineSubtotalBDT = unitPrice * line.quantity;
    subtotalBDT += lineSubtotalBDT;

    liveItems.push({
      lineKey: line.lineKey,
      productId: line.productId,
      size: line.size,
      quantity: line.quantity,
      unitPriceBDT: unitPrice,
      currentUnitPriceBDT: unitPrice,
      lineSubtotalBDT,
      isConceptual: false,
      available: true,
      stockStatus: "ok",
      imageUrl: typeof dbProd.image_url === "string" && dbProd.image_url.trim().length > 0 ? dbProd.image_url.trim() : null,
      message: "Verified against the live Jersey Valley catalogue.",
    });
  }

  const allAvailable =
    liveItems.length > 0 && liveItems.every((item) => item.available);
  const resolvedSubtotal = allAvailable ? subtotalBDT : null;

  return {
    valid: allAvailable && warnings.length === 0 && !parsed.hasUnknownProduct,
    expired: false,
    mode: "live_supabase",
    deliveryZone,
    deliveryChargeBDT,
    subtotalBDT: resolvedSubtotal,
    totalBDT:
      resolvedSubtotal !== null ? resolvedSubtotal + deliveryChargeBDT : null,
    items: liveItems,
    warnings,
  };
}

function generateOrderNumber(isDemo: boolean): string {
  const now = new Date();
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return isDemo
    ? `JV-DEMO-${yy}${mm}${dd}-${suffix}`
    : `JV-${yy}${mm}${dd}-${suffix}`;
}

/**
 * Rebuilds a live Supabase order receipt from the persisted database rows.
 * Used for idempotent replays so a duplicate submission never inserts again.
 */
async function buildLiveReceiptFromDatabase(
  order: SupabaseOrderRow,
): Promise<OrderReceipt | null> {
  const itemsRes = await supabaseRestRequest<SupabaseOrderItemRow[]>(
    `order_items?order_id=eq.${encodeURIComponent(order.id)}&select=*`,
  );

  if (itemsRes.error || !itemsRes.data) {
    logSupabaseDiagnostic("order-replay", {
      status: itemsRes.status,
      postgrestCode: itemsRes.postgrestCode,
      message: itemsRes.error ?? "order items could not be read",
    });
    return null;
  }

  const items: OrderLineReceipt[] = itemsRes.data.map((row) => ({
    lineKey: `${row.product_id}::${row.size}::${row.custom_name}::${row.custom_number}`,
    productId: row.product_id,
    slug: row.product_id,
    name: row.product_name_snapshot,
    club: row.club_snapshot,
    season: row.season_snapshot,
    size: row.size as OrderLineReceipt["size"],
    quantity: row.quantity,
    unitPriceBDT: row.unit_price_bdt,
    lineSubtotalBDT: row.line_total_bdt,
    isConceptual: false,
    customPrint:
      row.custom_name || row.custom_number
        ? { name: row.custom_name, number: row.custom_number }
        : undefined,
    colourway: ALL_CONCEPT_PRODUCTS[0].colourway,
  }));

  const methodCode: PaymentMethodCode = isValidPaymentMethod(order.payment_method)
    ? order.payment_method
    : "COD";
  const resolvedPaymentStatus: PaymentStatus = isValidPaymentStatus(order.payment_status)
    ? order.payment_status
    : isManualMfsMethod(methodCode)
      ? "pending_verification"
      : "unpaid";

  return {
    mode: "live_supabase",
    isDemonstrationPreview: false,
    orderNumber: order.order_number,
    idempotencyKey: order.idempotency_key,
    status: order.status,
    stockDeducted: order.stock_deducted,
    stockPolicyNote:
      "Initial status is Order Placed. Stock is not deducted at checkout; atomic stock deduction occurs upon Admin confirmation.",
    paymentMethod: formatPaymentMethodLabel(methodCode) as OrderReceipt["paymentMethod"],
    paymentMethodCode: methodCode,
    paymentStatus: resolvedPaymentStatus,
    createdAt: order.created_at,
    customer: {
      customerName: order.customer_name,
      orderPhone: order.order_phone,
      deliveryZone: order.delivery_zone,
      deliveryZoneLabel: getDeliveryZoneLabel(order.delivery_zone),
      deliveryAddress: order.delivery_address,
      deliveryNotes: order.delivery_notes ?? undefined,
    },
    items,
    totals: {
      itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
      subtotalBDT: order.subtotal_bdt,
      bundleDiscountBDT:
        typeof order.bundle_discount_bdt === "number"
          ? order.bundle_discount_bdt
          : 0,
      deliveryChargeBDT: order.delivery_charge_bdt,
      totalBDT: order.total_bdt,
    },
  };
}

/**
 * Processes an order submission request:
 * - Strictly validates customer fields, 7-day cart expiry, idempotency key, and line items.
 * - Computes Sylhet delivery charges on the server (`inside_sylhet` -> ৳70, `outside_sylhet` -> ৳120).
 * - If items are conceptual placeholders (`ALL_CONCEPT_PRODUCTS`), DOES NOT create a real database
 *   order or invent prices; returns a clearly labeled Conceptual Demo Order Preview (`isDemonstrationPreview: true`).
 * - If live Supabase credentials AND real priced catalogue records exist in Supabase PostgreSQL,
 *   inserts the order with initial status `'Order Placed'` and `stock_deducted = false` (no stock deduction at checkout).
 */
export async function processOrderSubmission(
  payload: unknown,
): Promise<
  | { ok: true; status: number; receipt: OrderReceipt }
  | {
      ok: false;
      status: number;
      error: string;
      fieldErrors?: Record<string, string>;
    }
> {
  if (!payload || typeof payload !== "object") {
    return { ok: false, status: 400, error: "Invalid order request payload." };
  }

  const body = payload as Partial<CreateOrderRequestPayload>;
  const idempotencyKey =
    typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";

  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 120) {
    return {
      ok: false,
      status: 400,
      error: "A valid idempotencyKey is required to prevent duplicate submissions.",
    };
  }

  // Check 7-day cart expiration on the server
  if (
    typeof body.cartExpiresAt === "number" &&
    isCartEnvelopeExpired({ expiresAt: body.cartExpiresAt })
  ) {
    return {
      ok: false,
      status: 410,
      error:
        "Your guest cart has expired after 7 days. Please refresh your cart and re-select your jerseys.",
    };
  }

  if (!isValidPaymentMethod(body.paymentMethod)) {
    return {
      ok: false,
      status: 400,
      error: "Select a valid payment method (Cash on Delivery, bKash, or Nagad).",
    };
  }

  const paymentMethodCode: PaymentMethodCode = body.paymentMethod;
  const isManualMfs = isManualMfsMethod(paymentMethodCode);

  let sanitizedManualProof:
    | { senderNumber: string; trxId: string; screenshotUrl: string }
    | undefined;

  if (isManualMfs) {
    const rawProof = body.paymentProof;
    const proofErrors: Record<string, string> = {};
    const rawSender =
      typeof rawProof?.senderNumber === "string" ? rawProof.senderNumber.trim() : "";
    const rawTrxId =
      typeof rawProof?.trxId === "string" ? rawProof.trxId.trim() : "";
    const rawScreenshotUrl =
      typeof rawProof?.screenshotUrl === "string"
        ? rawProof.screenshotUrl.trim()
        : "";

    if (!rawSender || !isValidBangladeshPhone(rawSender)) {
      proofErrors.paymentSenderNumber =
        "Enter the 11-digit Bangladesh mobile number used to send the payment.";
    }
    if (!rawTrxId || !isValidTrxId(rawTrxId)) {
      proofErrors.paymentTrxId =
        "Enter a valid alphanumeric Transaction ID (6–24 characters).";
    }
    const validProofPath =
      (rawScreenshotUrl.startsWith("payment-proofs/") ||
        rawScreenshotUrl.startsWith("demo://payment-proofs/")) &&
      !rawScreenshotUrl.includes("..");
    if (!validProofPath) {
      proofErrors.paymentScreenshot =
        "Upload a valid payment confirmation screenshot before placing your order.";
    }

    if (Object.keys(proofErrors).length > 0) {
      return {
        ok: false,
        status: 400,
        error: "Please complete all required bKash/Nagad payment verification details.",
        fieldErrors: proofErrors,
      };
    }

    sanitizedManualProof = {
      senderNumber: normalizeBangladeshPhone(rawSender),
      trxId: normalizeTrxId(rawTrxId),
      screenshotUrl: rawScreenshotUrl,
    };
  }

  // Server-side customer field validation
  const customerValidation = validateGuestCheckoutCustomer(body.customer ?? {});
  if (!customerValidation.valid || !customerValidation.sanitized) {
    return {
      ok: false,
      status: 400,
      error: "Please correct the highlighted customer and delivery fields.",
      fieldErrors: customerValidation.errors as Record<string, string>,
    };
  }

  const sanitizedCustomer = customerValidation.sanitized;
  const deliveryChargeBDT = getDeliveryChargeBDT(sanitizedCustomer.deliveryZone);
  const deliveryZoneLabel = getDeliveryZoneLabel(sanitizedCustomer.deliveryZone);

  // Server-side line item validation
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Your cart is empty. Add at least one jersey before placing an order.",
    };
  }

  // Check in-memory idempotency replay for demo preview
  const existingDemo = demoPreviewByIdempotency.get(idempotencyKey);
  if (existingDemo) {
    return { ok: true, status: 200, receipt: existingDemo };
  }

  // Validate each item and check whether items belong to conceptual placeholders or live Supabase
  const validatedLineInputs: Array<{
    productId: string;
    slug: string;
    size: typeof rawItems[number]["size"];
    quantity: number;
    customPrint?: { name: string; number: string };
  }> = [];

  for (const item of rawItems) {
    if (
      !item ||
      typeof item.productId !== "string" ||
      !isValidProductSize(item.size) ||
      typeof item.quantity !== "number" ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > MAX_QTY_PER_LINE
    ) {
      return {
        ok: false,
        status: 400,
        error: `Invalid product, size, or quantity (must be 1–${MAX_QTY_PER_LINE}).`,
      };
    }

    const printCheck = validateCustomPrint(
      item.customPrint?.name,
      item.customPrint?.number,
    );
    if (!printCheck.valid) {
      return {
        ok: false,
        status: 400,
        error: printCheck.error ?? "Invalid custom name or number print.",
      };
    }

    validatedLineInputs.push({
      productId: item.productId,
      slug: typeof item.slug === "string" ? item.slug : item.productId,
      size: item.size,
      quantity: item.quantity,
      customPrint:
        printCheck.cleanName || printCheck.cleanNumber
          ? { name: printCheck.cleanName, number: printCheck.cleanNumber }
          : undefined,
    });
  }

  // -------------------------------------------------------------------------
  // Product ID classification (JV-P4-003)
  // -------------------------------------------------------------------------
  // Conceptual placeholder IDs must never reach a PostgREST UUID filter, and a
  // cart may never mix conceptual placeholders with live catalogue records.
  let conceptualLineCount = 0;
  let liveLineCount = 0;
  let unknownLineCount = 0;

  for (const line of validatedLineInputs) {
    const concept = ALL_CONCEPT_PRODUCTS.find(
      (c) => c.id === line.productId || c.slug === line.slug,
    );
    const localDemo = isLocalDemoCatalogueEnabled()
      ? findLocalDemoProductByIdOrSlug(line.productId) ??
        findLocalDemoProductByIdOrSlug(line.slug)
      : null;
    if (concept || localDemo) {
      conceptualLineCount += 1;
    } else if (isValidLiveProductId(line.productId)) {
      liveLineCount += 1;
    } else {
      unknownLineCount += 1;
    }
  }

  if (unknownLineCount > 0) {
    return {
      ok: false,
      status: 400,
      error:
        "One or more cart items could not be recognised. Please refresh your cart and try again.",
    };
  }

  if (conceptualLineCount > 0 && liveLineCount > 0) {
    return {
      ok: false,
      status: 400,
      error:
        "Your cart mixes conceptual placeholder items with live catalogue items. Please order one product type at a time.",
    };
  }

  const areAllConceptual = liveLineCount === 0;

  // Fail-closed live checkout kill-switch: reject live order submissions with
  // HTTP 503 BEFORE any Supabase query, mutation, or RPC unless explicitly enabled.
  if (!areAllConceptual && !isLiveCheckoutEnabled()) {
    return {
      ok: false,
      status: 503,
      error:
        "Live checkout is currently disabled in this environment. No order was placed.",
    };
  }

  // If Supabase is configured AND items are real UUID products (not conceptual placeholders),
  // execute live Supabase PostgreSQL order insertion with status = 'Order Placed' and stock_deducted = false.
  if (isSupabaseConfigured() && !areAllConceptual) {
    // 1. Check idempotency_key in Supabase orders table
    const idempRes = await supabaseRestRequest<SupabaseOrderRow[]>(
      `orders?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*`,
    );
    if (idempRes.error) {
      return {
        ok: false,
        status: 503,
        error: SAFE_ORDER_ERROR_MESSAGE,
      };
    }
    if (idempRes.data && idempRes.data.length > 0) {
      const replayReceipt = await buildLiveReceiptFromDatabase(idempRes.data[0]);
      if (!replayReceipt) {
        return { ok: false, status: 503, error: SAFE_ORDER_ERROR_MESSAGE };
      }
      return { ok: true, status: 200, receipt: replayReceipt };
    }

    // 2. Query authoritative products & product_variants from Supabase PostgreSQL
    const productIds = Array.from(
      new Set(validatedLineInputs.map((i) => i.productId)),
    );
    const inList = productIds.map((id) => `"${id}"`).join(",");
    const prodRes = await supabaseRestRequest<SupabaseProductRow[]>(
      `products?id=in.(${encodeURIComponent(inList)})&is_active=eq.true&select=*`,
    );
    const varRes = await supabaseRestRequest<SupabaseVariantRow[]>(
      `product_variants?product_id=in.(${encodeURIComponent(inList)})&select=*`,
    );

    if (prodRes.error || varRes.error || !prodRes.data || !varRes.data) {
      logSupabaseDiagnostic("create-order", {
        status: prodRes.status || varRes.status,
        postgrestCode: prodRes.postgrestCode ?? varRes.postgrestCode,
        message: prodRes.error ?? varRes.error ?? "live catalogue query failed",
      });
      return {
        ok: false,
        status: 503,
        error: SAFE_CATALOGUE_ERROR_MESSAGE,
      };
    }

    const prodMap = new Map(prodRes.data.map((p) => [p.id.toLowerCase(), p]));
    const varMap = new Map(
      varRes.data.map((v) => [`${v.product_id.toLowerCase()}::${v.size}`, v]),
    );

    // Variant-wide requested quantity, mirroring supabase/schema.sql §8 step 2c.
    // The browser sends one payload entry per cart line, and several lines may
    // legitimately share a variant (plain + custom-printed jerseys). Stock is
    // per variant, so the pre-check must compare the SUM, otherwise a valid
    // multi-line cart reaches the RPC and comes back as a generic 503.
    const requestedByVariant = new Map<string, number>();
    for (const line of validatedLineInputs) {
      const lineVariant = varMap.get(
        `${line.productId.toLowerCase()}::${line.size}`,
      );
      const variantKey = lineVariant
        ? lineVariant.id.toLowerCase()
        : `${line.productId.toLowerCase()}::${line.size}`;
      requestedByVariant.set(
        variantKey,
        (requestedByVariant.get(variantKey) ?? 0) + line.quantity,
      );
    }

    let liveSubtotalBDT = 0;
    const preparedLines: Array<{
      lineReceipt: OrderLineReceipt;
      variantId: string;
    }> = [];

    for (const line of validatedLineInputs) {
      const dbProd = prodMap.get(line.productId.toLowerCase());
      if (!dbProd || dbProd.is_active !== true) {
        return {
          ok: false,
          status: 409,
          error:
            "A jersey in your cart is no longer available. Please refresh your cart and try again.",
        };
      }
      const dbVar = varMap.get(`${line.productId.toLowerCase()}::${line.size}`);
      if (!dbVar || dbVar.is_available !== true) {
        return {
          ok: false,
          status: 409,
          error: `Insufficient stock for ${dbProd.name} (Size ${line.size}). Please reduce the quantity or choose another size.`,
        };
      }

      // Aggregate availability for this variant across every cart line. The
      // database RPC remains the final authority; this only turns a certain
      // rejection into a precise 409 instead of a generic 503.
      const requestedForVariant =
        requestedByVariant.get(dbVar.id.toLowerCase()) ?? line.quantity;
      const stockNow =
        typeof dbVar.stock_quantity === "number" &&
        Number.isFinite(dbVar.stock_quantity)
          ? dbVar.stock_quantity
          : Number.POSITIVE_INFINITY;

      if (requestedForVariant > stockNow) {
        const availableUnits = Math.max(0, Math.floor(stockNow));
        return {
          ok: false,
          status: 409,
          error:
            availableUnits > 0
              ? `Only ${availableUnits} left of ${dbProd.name} (Size ${line.size}), but your cart requests ${requestedForVariant} across all lines. Please reduce the quantity or choose another size.`
              : `Insufficient stock for ${dbProd.name} (Size ${line.size}). Please reduce the quantity or choose another size.`,
        };
      }

      const lineTotal = dbProd.price_bdt * line.quantity;
      liveSubtotalBDT += lineTotal;

      preparedLines.push({
        variantId: dbVar.id,
        lineReceipt: {
          lineKey: buildCartLineKey(line.productId, line.size, line.customPrint),
          productId: dbProd.id,
          slug: dbProd.slug,
          name: dbProd.name,
          club: dbProd.club,
          season: dbProd.season,
          size: line.size,
          quantity: line.quantity,
          unitPriceBDT: dbProd.price_bdt,
          lineSubtotalBDT: lineTotal,
          isConceptual: false,
          // Public catalogue image for the confirmation receipt's 1:1 thumbnail.
          imageUrl:
            typeof dbProd.image_url === "string" && dbProd.image_url.trim().length > 0
              ? dbProd.image_url.trim()
              : null,
          customPrint: line.customPrint,
          colourway: ALL_CONCEPT_PRODUCTS[0].colourway,
        },
      });
    }

    // Authoritative server-side bundle & free-delivery calculation via shared computeCartPricing
    // (active when live site_settings exists)
    let bundleDiscountBDT = 0;
    let effectiveDeliveryChargeBDT = deliveryChargeBDT;

    const liveSettingsRes = await supabaseRestRequest<
      Array<{ config?: unknown }>
    >("site_settings?id=eq.default&select=config&limit=1", {
      quietMissingTable: true,
    });
    if (
      !liveSettingsRes.error &&
      Array.isArray(liveSettingsRes.data) &&
      liveSettingsRes.data.length > 0
    ) {
      const mergedSettings = mergeSiteSettingsConfig(
        liveSettingsRes.data[0]?.config,
      );
      const serverPricing = computeCartPricing({
        items: preparedLines.map(({ lineReceipt }) => ({
          quantity: lineReceipt.quantity,
          unitPriceBDT: lineReceipt.unitPriceBDT,
          isConceptual: false,
        })),
        deliveryZone: sanitizedCustomer.deliveryZone,
        subtotalOverrideBdt: liveSubtotalBDT,
        promotionsConfig: {
          freeDeliveryMinQty: mergedSettings.operations.freeDeliveryMinQty,
          bundle2DiscountBdt: mergedSettings.operations.bundle2DiscountBdt,
          bundle3DiscountBdt: mergedSettings.operations.bundle3DiscountBdt,
        },
      });
      bundleDiscountBDT = serverPricing.bundleDiscountBdt;
      effectiveDeliveryChargeBDT = serverPricing.deliveryFeeBdt;
    }

    // Authoritative server-side coupon validation (never trust client discounts)
    let appliedCoupon: { id: string; code: string; usedCount: number } | null =
      null;
    let couponDiscountBDT = 0;
    const requestedCouponCode =
      typeof body.couponCode === "string" ? body.couponCode.trim() : "";

    if (requestedCouponCode.length > 0) {
      const couponCheck = await validateCouponForOrder({
        rawCode: requestedCouponCode,
        subtotalAfterBundleBDT: Math.max(0, liveSubtotalBDT - bundleDiscountBDT),
        deliveryChargeBDT: effectiveDeliveryChargeBDT,
      });
      if (!couponCheck.ok) {
        return {
          ok: false,
          status: 400,
          error: couponCheck.error,
        };
      }
      appliedCoupon = {
        id: couponCheck.coupon.id,
        code: couponCheck.coupon.code,
        usedCount: couponCheck.coupon.usedCount,
      };
      couponDiscountBDT = couponCheck.preview.couponDiscountBDT;
      if (couponCheck.preview.freeShippingApplied) {
        effectiveDeliveryChargeBDT = 0;
      }
    }

    const totalBDT =
      Math.max(0, liveSubtotalBDT - bundleDiscountBDT - couponDiscountBDT) +
      effectiveDeliveryChargeBDT;

    // 3. Persist the parent order and ALL of its order items atomically through a
    //    single PostgreSQL RPC (`create_guest_order_with_items`, see
    //    supabase/schema.sql §8). The function inserts both tables inside one
    //    transaction and rolls back completely on any failure, so an order can
    //    never be stored without its items (JV-P4-002).
    //
    //    The RPC always writes status = 'Order Placed' and stock_deducted = false
    //    and never deducts or reserves stock.
    //
    //    NOTE: if the RPC has not been applied to the database yet, submission
    //    fails safely. The previous two-request insert is deliberately NOT kept
    //    as a fallback because it could leave an incomplete parent order.
    // Always transmit the COMPLETE parameter set — including the three manual-MFS
    // proof parameters (null for COD) and the bundle-discount parameter — so that
    // exactly ONE `create_guest_order_with_items` overload matches. Sending only
    // the 11 base parameters is ambiguous when a 14-parameter (MFS) overload with
    // defaulted proof parameters also exists, which makes PostgREST return
    // PGRST203 ("could not choose the best candidate function") and surfaces to
    // the customer as a generic order failure.
    const rpcBaseParams = {
      p_idempotency_key: idempotencyKey,
      p_customer_name: sanitizedCustomer.customerName,
      p_order_phone: sanitizedCustomer.orderPhone,
      p_delivery_zone: sanitizedCustomer.deliveryZone,
      p_delivery_address: sanitizedCustomer.deliveryAddress,
      p_delivery_notes: sanitizedCustomer.deliveryNotes || null,
      p_payment_method: paymentMethodCode,
      p_payment_sender_number:
        isManualMfs && sanitizedManualProof
          ? sanitizedManualProof.senderNumber
          : null,
      p_payment_trx_id:
        isManualMfs && sanitizedManualProof ? sanitizedManualProof.trxId : null,
      p_payment_screenshot_url:
        isManualMfs && sanitizedManualProof
          ? sanitizedManualProof.screenshotUrl
          : null,
      p_subtotal_bdt: liveSubtotalBDT,
      p_delivery_charge_bdt: effectiveDeliveryChargeBDT,
      p_total_bdt: totalBDT,
      p_items: preparedLines.map(({ lineReceipt, variantId }) => ({
        product_id: lineReceipt.productId,
        variant_id: variantId,
        product_name_snapshot: lineReceipt.name,
        club_snapshot: lineReceipt.club,
        season_snapshot: lineReceipt.season,
        size: lineReceipt.size,
        quantity: lineReceipt.quantity,
        unit_price_bdt: lineReceipt.unitPriceBDT,
        line_total_bdt: lineReceipt.lineSubtotalBDT,
        custom_name: lineReceipt.customPrint?.name ?? "",
        custom_number: lineReceipt.customPrint?.number ?? "",
      })),
    };
    const rpcBundleParams = {
      ...rpcBaseParams,
      p_bundle_discount_bdt: bundleDiscountBDT,
    };

    let rpcRes = await supabaseRestRequest<
      SupabaseCreateOrderRpcResponse | SupabaseCreateOrderRpcResponse[]
    >("rpc/create_guest_order_with_items", {
      method: "POST",
      body: JSON.stringify(rpcBundleParams),
    });

    // Backward/forward-compatible fallback: if the bundle-aware (15-parameter)
    // overload is not deployed yet, PostgREST answers PGRST202 (no such function)
    // or PGRST203 (ambiguous overloads). Retry once with the legacy 14-parameter
    // signature so standard (non-bundle) orders keep working with zero downtime.
    if (
      rpcRes.error &&
      (rpcRes.postgrestCode === "PGRST202" ||
        rpcRes.postgrestCode === "PGRST203")
    ) {
      rpcRes = await supabaseRestRequest<
        SupabaseCreateOrderRpcResponse | SupabaseCreateOrderRpcResponse[]
      >("rpc/create_guest_order_with_items", {
        method: "POST",
        body: JSON.stringify(rpcBaseParams),
      });
    }

    const rpcPayload = Array.isArray(rpcRes.data) ? rpcRes.data[0] : rpcRes.data;

    if (rpcRes.error) {
      // Distinguish "RPC not deployed yet" from a generic failure so the owner
      // sees an explicit log line while the customer only sees a safe message.
      logSupabaseDiagnostic("create-order", {
        status: rpcRes.status,
        postgrestCode: rpcRes.postgrestCode,
        message:
          rpcRes.postgrestCode === "PGRST202" || rpcRes.status === 404
            ? "create_guest_order_with_items RPC is missing. Apply supabase/schema.sql section 8."
            : "atomic order creation RPC failed",
      });
      return { ok: false, status: 503, error: SAFE_ORDER_ERROR_MESSAGE };
    }

    if (!rpcPayload?.order) {
      logSupabaseDiagnostic("create-order", {
        message: "atomic order creation RPC returned no order payload",
      });
      return { ok: false, status: 503, error: SAFE_ORDER_ERROR_MESSAGE };
    }

    // A concurrent duplicate submission won the race: return the persisted order
    // exactly as stored, without inserting anything else.
    if (rpcPayload.status === "replayed") {
      const replayReceipt = await buildLiveReceiptFromDatabase(rpcPayload.order);
      if (!replayReceipt) {
        return { ok: false, status: 503, error: SAFE_ORDER_ERROR_MESSAGE };
      }
      return { ok: true, status: 200, receipt: replayReceipt };
    }

    const createdOrder = rpcPayload.order;

    const receipt: OrderReceipt = {
      mode: "live_supabase",
      isDemonstrationPreview: false,
      orderNumber: createdOrder.order_number,
      idempotencyKey: createdOrder.idempotency_key || idempotencyKey,
      status: createdOrder.status ?? "Order Placed",
      stockDeducted: createdOrder.stock_deducted ?? false,
      stockPolicyNote:
        "Initial status is Order Placed. Stock is not deducted at checkout; atomic stock deduction occurs upon Admin confirmation.",
      paymentMethod: formatPaymentMethodLabel(paymentMethodCode) as OrderReceipt["paymentMethod"],
      paymentMethodCode,
      paymentStatus: isManualMfs ? "pending_verification" : "unpaid",
      createdAt: createdOrder.created_at ?? new Date().toISOString(),
      customer: {
        customerName: sanitizedCustomer.customerName,
        orderPhone: sanitizedCustomer.orderPhone,
        deliveryZone: sanitizedCustomer.deliveryZone,
        deliveryZoneLabel,
        deliveryAddress: sanitizedCustomer.deliveryAddress,
        deliveryNotes: sanitizedCustomer.deliveryNotes || undefined,
      },
      items: preparedLines.map((p) => p.lineReceipt),
      totals: {
        itemCount: preparedLines.reduce((acc, p) => acc + p.lineReceipt.quantity, 0),
        subtotalBDT: liveSubtotalBDT,
        ...(bundleDiscountBDT > 0 ? { bundleDiscountBDT } : {}),
        ...(appliedCoupon
          ? { couponCode: appliedCoupon.code, couponDiscountBDT }
          : {}),
        deliveryChargeBDT: effectiveDeliveryChargeBDT,
        totalBDT,
      },
    };

    // Persist discount metadata on the created order + increment coupon used_count
    if ((bundleDiscountBDT > 0 || appliedCoupon) && createdOrder.id) {
      try {
        await supabaseRestRequest(
          `orders?id=eq.${encodeURIComponent(createdOrder.id)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({
              bundle_discount_bdt: bundleDiscountBDT,
              coupon_code: appliedCoupon?.code ?? null,
              coupon_discount_bdt: couponDiscountBDT,
            }),
            quietMissingTable: true,
          },
        );
      } catch {
        // Non-blocking if Phase 7 columns aren't migrated yet
      }
    }
    if (appliedCoupon) {
      await incrementCouponUsedCount(appliedCoupon.id, appliedCoupon.usedCount);
    }

    // Non-blocking customer directory upsert (resilient: never breaks checkout)
    await upsertCustomerFromOrder({
      orderId: createdOrder.id ?? null,
      fullName: sanitizedCustomer.customerName,
      phone: sanitizedCustomer.orderPhone,
      address: sanitizedCustomer.deliveryAddress,
      deliveryZone: sanitizedCustomer.deliveryZone,
      totalBDT,
      createdAt: receipt.createdAt,
    });

    // Non-blocking abandoned checkout recovery mark
    const draftSessionToken =
      typeof body.draftSessionToken === "string" ? body.draftSessionToken : null;
    await markIncompleteOrderRecovered({
      sessionToken: draftSessionToken,
      phone: sanitizedCustomer.orderPhone,
      convertedOrderId: createdOrder.id ?? null,
    });

    return { ok: true, status: 201, receipt };
  }

  // Live catalogue ordering requires Supabase. Reject safely instead of silently
  // degrading a priced cart into the conceptual demo flow.
  if (!areAllConceptual) {
    logSupabaseDiagnostic("create-order", {
      message: "live order requested while Supabase is not configured",
    });
    return {
      ok: false,
      status: 503,
      error: SAFE_CATALOGUE_ERROR_MESSAGE,
    };
  }

  // ---------------------------------------------------------------------------
  // CONCEPTUAL UI DEMONSTRATION MODE
  // ---------------------------------------------------------------------------
  // Per owner instructions:
  //   - Never invent product prices, stock quantities, or financial totals.
  //   - Do not create real database orders using conceptual product data.
  //   - Return a clearly labeled Conceptual Demo Order Summary (`isDemonstrationPreview: true`)
  //     with initial status "Order Placed", `stockDeducted: false`, confirmed Sylhet
  //     delivery charge (৳70 / ৳120), and `Price TBA` merchandise placeholders.
  const demoLineReceipts: OrderLineReceipt[] = [];
  for (const line of validatedLineInputs) {
    const concept = ALL_CONCEPT_PRODUCTS.find(
      (c) => c.id === line.productId || c.slug === line.slug,
    );
    const localDemo = isLocalDemoCatalogueEnabled()
      ? findLocalDemoProductByIdOrSlug(line.productId) ??
        findLocalDemoProductByIdOrSlug(line.slug)
      : null;
    const demoItem = concept ?? localDemo;
    if (!demoItem) {
      return {
        ok: false,
        status: 400,
        error:
          "One or more conceptual placeholder items could not be rebuilt. Please refresh your cart.",
      };
    }

    demoLineReceipts.push({
      lineKey: buildCartLineKey(demoItem.id, line.size, line.customPrint),
      productId: demoItem.id,
      slug: demoItem.slug,
      name: demoItem.name,
      club: demoItem.club,
      season: demoItem.season,
      size: line.size,
      quantity: line.quantity,
      unitPriceBDT: null,
      lineSubtotalBDT: null,
      isConceptual: true,
      customPrint: line.customPrint,
      colourway: demoItem.colourway,
    });
  }

  const demoOrderNumber = generateOrderNumber(true);
  const demoReceipt: OrderReceipt = {
    mode: "conceptual_demo",
    isDemonstrationPreview: true,
    orderNumber: demoOrderNumber,
    idempotencyKey,
    status: "Order Placed",
    stockDeducted: false,
    stockPolicyNote:
      "Conceptual UI Demonstration Preview — No real database order or financial transaction was created. In live production, orders start at 'Order Placed' and stock is deducted atomically only upon Admin confirmation.",
    paymentMethod: formatPaymentMethodLabel(paymentMethodCode) as OrderReceipt["paymentMethod"],
    paymentMethodCode,
    paymentStatus: isManualMfs ? "pending_verification" : "unpaid",
    createdAt: new Date().toISOString(),
    customer: {
      customerName: sanitizedCustomer.customerName,
      orderPhone: sanitizedCustomer.orderPhone,
      deliveryZone: sanitizedCustomer.deliveryZone,
      deliveryZoneLabel,
      deliveryAddress: sanitizedCustomer.deliveryAddress,
      deliveryNotes: sanitizedCustomer.deliveryNotes || undefined,
    },
    items: demoLineReceipts,
    totals: {
      itemCount: demoLineReceipts.reduce((sum, item) => sum + item.quantity, 0),
      subtotalBDT: null,
      deliveryChargeBDT,
      totalBDT: null,
    },
  };

  demoPreviewByIdempotency.set(idempotencyKey, demoReceipt);
  demoPreviewByOrderNumber.set(demoOrderNumber.toUpperCase(), demoReceipt);

  return { ok: true, status: 200, receipt: demoReceipt };
}

/**
 * Looks up an order by BOTH `Order ID` (`orderNumber`) AND `order_phone` (`orderPhone`).
 * No OTP and no customer login.
 */
export async function lookupOrderByIdAndPhone(input: {
  orderNumber: string;
  orderPhone: string;
}): Promise<{ found: boolean; mode: "conceptual_demo" | "live_supabase"; order?: OrderReceipt }> {
  const cleanOrderNumber = normalizeOrderNumber(input.orderNumber);
  const cleanPhone = normalizeBangladeshPhone(input.orderPhone);

  // 1. Check live Supabase PostgreSQL when configured
  // Exact-match filter (D2.1): the order number is normalized to uppercase
  // above and stored values are always uppercase (`JV-…`), so `eq` matches
  // everything the previous `ilike` did while letting the planner use the
  // order_number unique index instead of a sequential scan.
  if (isSupabaseConfigured() && !cleanOrderNumber.startsWith("JV-DEMO-")) {
    const orderRes = await supabaseRestRequest<SupabaseOrderRow[]>(
      `orders?order_number=eq.${encodeURIComponent(cleanOrderNumber)}&order_phone=eq.${encodeURIComponent(cleanPhone)}&select=*`,
    );

    if (orderRes.error) {
      // Diagnose on the server only. The caller still receives a neutral
      // "not found" response so order existence can never be enumerated.
      logSupabaseDiagnostic("track-order", {
        status: orderRes.status,
        postgrestCode: orderRes.postgrestCode,
        message: orderRes.error,
      });
    }

    if (orderRes.data && orderRes.data.length > 0) {
      const row = orderRes.data[0];
      const itemsRes = await supabaseRestRequest<SupabaseOrderItemRow[]>(
        `order_items?order_id=eq.${encodeURIComponent(row.id)}&select=*`,
      );
      if (itemsRes.error) {
        logSupabaseDiagnostic("track-order", {
          status: itemsRes.status,
          postgrestCode: itemsRes.postgrestCode,
          message: itemsRes.error,
        });
      }
      const items: OrderLineReceipt[] = (itemsRes.data ?? []).map((item) => ({
        lineKey: `${item.product_id}::${item.size}::${item.custom_name}::${item.custom_number}`,
        productId: item.product_id,
        slug: item.product_id,
        name: item.product_name_snapshot,
        club: item.club_snapshot,
        season: item.season_snapshot,
        size: item.size as OrderLineReceipt["size"],
        quantity: item.quantity,
        unitPriceBDT: item.unit_price_bdt,
        lineSubtotalBDT: item.line_total_bdt,
        isConceptual: false,
        customPrint:
          item.custom_name || item.custom_number
            ? { name: item.custom_name, number: item.custom_number }
            : undefined,
        colourway: ALL_CONCEPT_PRODUCTS[0].colourway,
      }));

      const trackedMethodCode: PaymentMethodCode = isValidPaymentMethod(
        row.payment_method,
      )
        ? row.payment_method
        : "COD";
      const trackedPaymentStatus: PaymentStatus = isValidPaymentStatus(
        row.payment_status,
      )
        ? row.payment_status
        : isManualMfsMethod(trackedMethodCode)
          ? "pending_verification"
          : "unpaid";

      // PRIVACY RULE: Public /track-order receipt NEVER exposes raw
      // payment_sender_number or payment_screenshot_url.
      return {
        found: true,
        mode: "live_supabase",
        order: {
          mode: "live_supabase",
          isDemonstrationPreview: false,
          orderNumber: row.order_number,
          idempotencyKey: row.idempotency_key,
          status: row.status,
          stockDeducted: row.stock_deducted,
          stockPolicyNote:
            "Stock is deducted atomically only upon Admin confirmation.",
          paymentMethod: formatPaymentMethodLabel(
            trackedMethodCode,
          ) as OrderReceipt["paymentMethod"],
          paymentMethodCode: trackedMethodCode,
          paymentStatus: trackedPaymentStatus,
          createdAt: row.created_at,
          customer: {
            customerName: row.customer_name,
            orderPhone: row.order_phone,
            deliveryZone: row.delivery_zone,
            deliveryZoneLabel: getDeliveryZoneLabel(row.delivery_zone),
            deliveryAddress: row.delivery_address,
            deliveryNotes: row.delivery_notes ?? undefined,
          },
          items,
          totals: {
            itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
            subtotalBDT: row.subtotal_bdt,
            deliveryChargeBDT: row.delivery_charge_bdt,
            totalBDT: row.total_bdt,
          },
          ...(row.courier_tracking_code
            ? {
                courier: {
                  name: row.courier_name?.trim() || "Courier",
                  trackingCode: row.courier_tracking_code.trim(),
                  status: row.courier_status?.trim() || undefined,
                },
              }
            : {}),
        },
      };
    }
  }

  // 2. Check in-memory Conceptual Demo Preview registry (requires BOTH Order ID AND order_phone to match)
  const demoMatch = demoPreviewByOrderNumber.get(cleanOrderNumber);
  if (demoMatch && demoMatch.customer.orderPhone === cleanPhone) {
    return {
      found: true,
      mode: "conceptual_demo",
      order: demoMatch,
    };
  }

  return {
    found: false,
    mode: isSupabaseConfigured() ? "live_supabase" : "conceptual_demo",
  };
}
