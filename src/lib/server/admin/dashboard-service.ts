import "server-only";

import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import { getDeliveryZoneLabel, isValidDeliveryZone } from "@/lib/delivery";
import {
  isManualMfsMethod,
  isValidPaymentMethod,
  isValidPaymentStatus,
  type PaymentMethodCode,
  type PaymentStatus,
} from "@/lib/payment-config";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import {
  logSupabaseDiagnostic,
  SUPABASE_ERROR_NOT_CONFIGURED,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import { LOW_STOCK_THRESHOLD } from "@/types/catalogue";
import type { OrderStatus } from "@/types/order";
import type {
  AdminDashboardData,
  AdminDashboardKpis,
  AdminDashboardResult,
  AdminDataError,
  AdminLowStockVariantRow,
  AdminRecentOrderRow,
} from "@/types/admin";

/**
 * PHASE C — Read-Only Admin Dashboard Overview Service (Exact Counts & Bounded Pagination).
 * ---------------------------------------------------------------------------
 * Rules enforced:
 * - Strictly SELECT-only (`GET`) via `supabaseRestRequest<T>()` (`cache: "no-store"`).
 * - Zero INSERT, UPDATE, DELETE, or RPC calls.
 * - Exact database counts via PostgREST `Prefer: count=exact` (`Content-Range`)
 *   with minimal 1-row / 25-row payloads instead of truncated 5,000-row scans.
 * - Bounded pagination (`DELIVERED_COD_PAGE_SIZE = 1000`, `DELIVERED_COD_MAX_PAGES = 100`)
 *   for summing `total_bdt` across `status = 'Delivered'` orders. If `MAX_PAGES`
 *   is reached before all delivered rows are read, `deliveredSumTruncated` is set
 *   to `true` and `deliveredTotalBDT` is set to `null` (partial sums are never
 *   presented as complete).
 * - Missing or malformed `Content-Range` headers fail closed (`ADMIN_DB_UNAVAILABLE`)
 *   and are never silently coerced to `0`.
 * - Consistency note: Multiple independent `SELECT` requests represent live
 *   operational reads, not a single transactional PostgreSQL snapshot.
 */

export const RECENT_ORDERS_LIMIT = 10;
export const LOW_STOCK_ALERT_DISPLAY_LIMIT = 25;
export const DELIVERED_COD_PAGE_SIZE = 1_000;
export const DELIVERED_COD_MAX_PAGES = 100;
export const MAX_DASHBOARD_SCAN_ROWS = 5_000;

const EXACT_COUNT_HEADERS = {
  Prefer: "count=exact",
} as const;

const VALID_ORDER_STATUSES: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Shipped",
  "Delivered",
  "Cancelled",
];

type RawIdOnlyRow = {
  id: unknown;
};

type RawDeliveredOrderPageRow = {
  id: unknown;
  total_bdt: unknown;
};

type RawRecentOrderRow = {
  id: unknown;
  order_number: unknown;
  customer_name: unknown;
  order_phone: unknown;
  delivery_zone: unknown;
  payment_method?: unknown;
  payment_status?: unknown;
  total_bdt: unknown;
  status: unknown;
  stock_deducted: unknown;
  created_at: unknown;
};

type RawEmbeddedProduct = {
  name?: unknown;
  club?: unknown;
  is_active?: unknown;
};

type RawJoinedLowStockVariantRow = {
  id: unknown;
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
  products: RawEmbeddedProduct | readonly RawEmbeddedProduct[] | null;
};

type RawOrderStatusTotalRow = {
  status: unknown;
  total_bdt: unknown;
};

type RawProductSummaryRow = {
  id: unknown;
  name: unknown;
  club: unknown;
  is_active: unknown;
};

type RawVariantSummaryRow = {
  id: unknown;
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
};

function cleanStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isOrderStatus(value: string): value is OrderStatus {
  return (VALID_ORDER_STATUSES as readonly string[]).includes(value);
}

function isProductSize(value: string): value is ProductSize {
  return (PRODUCT_SIZES as readonly string[]).includes(value);
}

function toNonNegativeInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  if (!Number.isSafeInteger(value)) {
    return null;
  }
  return value;
}

function toAdminDataError(error: string | null): AdminDataError {
  return error === SUPABASE_ERROR_NOT_CONFIGURED
    ? "ADMIN_DB_NOT_CONFIGURED"
    : "ADMIN_DB_UNAVAILABLE";
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function isValidExactCount(value: number | null | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function extractEmbeddedProduct(
  raw: RawJoinedLowStockVariantRow["products"],
): { name: string; club: string; isActive: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const target = Array.isArray(raw) ? raw[0] : raw;
  if (!target || typeof target !== "object") return null;

  const record = target as RawEmbeddedProduct;
  const name = cleanStr(record.name);
  const club = cleanStr(record.club);
  if (!name || !club) return null;

  return {
    name,
    club,
    isActive: record.is_active === true,
  };
}

export function mapLowStockWatchlistRows(
  rows: readonly RawJoinedLowStockVariantRow[],
): AdminLowStockVariantRow[] {
  const collected: AdminLowStockVariantRow[] = [];

  for (const row of rows) {
    const variantId = cleanStr(row.id);
    const productId = cleanStr(row.product_id);
    const size = cleanStr(row.size);
    const stockQuantity = toNonNegativeInt(row.stock_quantity);
    const isAvailable = row.is_available === true;
    const parent = extractEmbeddedProduct(row.products);

    if (
      !variantId ||
      !productId ||
      !isProductSize(size) ||
      stockQuantity === null ||
      !parent
    ) {
      continue;
    }

    // Enforce qualifying rules defensively even after PostgREST filtering:
    // active parent product + available variant + stock_quantity <= 3.
    if (!parent.isActive || !isAvailable || stockQuantity > LOW_STOCK_THRESHOLD) {
      continue;
    }

    collected.push({
      variantId,
      productId,
      productName: parent.name,
      club: parent.club,
      productActive: true,
      size,
      stockQuantity,
      isAvailable: true,
    });
  }

  // Deterministic ordering matching `order=stock_quantity.asc,id.asc`
  collected.sort((a, b) => {
    if (a.stockQuantity !== b.stockQuantity) {
      return a.stockQuantity - b.stockQuantity;
    }
    return a.variantId.localeCompare(b.variantId);
  });

  return collected.slice(0, LOW_STOCK_ALERT_DISPLAY_LIMIT);
}

export function mapRecentOrderRows(
  rows: readonly RawRecentOrderRow[],
): AdminRecentOrderRow[] {
  const recentOrders: AdminRecentOrderRow[] = [];

  for (const row of rows) {
    const id = cleanStr(row.id);
    const orderNumber = cleanStr(row.order_number);
    const customerName = cleanStr(row.customer_name);
    const orderPhone = cleanStr(row.order_phone);
    const rawZone = cleanStr(row.delivery_zone);
    const status = cleanStr(row.status);
    const totalBDT = toNonNegativeInt(row.total_bdt);
    const createdAt = cleanStr(row.created_at);

    if (
      !id ||
      !orderNumber ||
      !customerName ||
      !orderPhone ||
      !isValidDeliveryZone(rawZone) ||
      !isOrderStatus(status) ||
      totalBDT === null ||
      !createdAt
    ) {
      continue;
    }

    const rawMethod = cleanStr(row.payment_method);
    const paymentMethod: PaymentMethodCode = isValidPaymentMethod(rawMethod)
      ? rawMethod
      : "COD";
    const rawPayStatus = cleanStr(row.payment_status);
    const paymentStatus: PaymentStatus = isValidPaymentStatus(rawPayStatus)
      ? rawPayStatus
      : isManualMfsMethod(paymentMethod)
        ? "pending_verification"
        : "unpaid";

    recentOrders.push({
      id,
      orderNumber,
      customerName,
      orderPhone,
      deliveryZone: rawZone,
      deliveryZoneLabel: getDeliveryZoneLabel(rawZone),
      totalBDT,
      status,
      stockDeducted: row.stock_deducted === true,
      paymentMethod,
      paymentStatus,
      createdAt,
    });
  }

  // Deterministic ordering matching `order=created_at.desc,id.desc`
  recentOrders.sort((a, b) => {
    const timeDiff =
      parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });

  return recentOrders.slice(0, RECENT_ORDERS_LIMIT);
}

/**
 * Pure in-memory aggregation helper preserved for deterministic unit tests.
 */
export function buildAdminDashboardData(params: {
  orderSummaryRows: readonly RawOrderStatusTotalRow[];
  recentOrderRows: readonly RawRecentOrderRow[];
  productRows: readonly RawProductSummaryRow[];
  variantRows: readonly RawVariantSummaryRow[];
  maxScanRows?: number;
}): AdminDashboardData {
  const maxScan = params.maxScanRows ?? MAX_DASHBOARD_SCAN_ROWS;

  let pendingConfirmationCount = 0;
  let confirmedOrInTransitCount = 0;
  let deliveredOrderCount = 0;
  let deliveredTotalBDT = 0;

  for (const row of params.orderSummaryRows) {
    const status = cleanStr(row.status);
    if (!isOrderStatus(status)) continue;

    if (status === "Order Placed") {
      pendingConfirmationCount += 1;
    } else if (status === "Confirmed" || status === "Shipped") {
      confirmedOrInTransitCount += 1;
    } else if (status === "Delivered") {
      deliveredOrderCount += 1;
      const total = toNonNegativeInt(row.total_bdt);
      if (total !== null) {
        deliveredTotalBDT += total;
      }
    }
  }

  let activeProductCount = 0;
  let inactiveProductCount = 0;

  const productById = new Map<
    string,
    { name: string; club: string; isActive: boolean }
  >();

  for (const row of params.productRows) {
    const id = cleanStr(row.id);
    const name = cleanStr(row.name);
    const club = cleanStr(row.club);
    if (!id || !name || !club) continue;

    const isActive = row.is_active === true;
    if (isActive) {
      activeProductCount += 1;
    } else {
      inactiveProductCount += 1;
    }

    productById.set(id, { name, club, isActive });
  }

  let lowOrZeroStockVariantCount = 0;
  const lowStockCandidates: AdminLowStockVariantRow[] = [];

  for (const row of params.variantRows) {
    const variantId = cleanStr(row.id);
    const productId = cleanStr(row.product_id);
    const size = cleanStr(row.size);
    const stockQuantity = toNonNegativeInt(row.stock_quantity);
    const isAvailable = row.is_available === true;

    if (!variantId || !productId || !isProductSize(size) || stockQuantity === null) {
      continue;
    }

    const parent = productById.get(productId);
    if (!parent) continue;

    if (parent.isActive && isAvailable && stockQuantity <= LOW_STOCK_THRESHOLD) {
      lowOrZeroStockVariantCount += 1;
      lowStockCandidates.push({
        variantId,
        productId,
        productName: parent.name,
        club: parent.club,
        productActive: true,
        size,
        stockQuantity,
        isAvailable: true,
      });
    }
  }

  lowStockCandidates.sort((a, b) => {
    if (a.stockQuantity !== b.stockQuantity) {
      return a.stockQuantity - b.stockQuantity;
    }
    const nameCmp = a.productName.localeCompare(b.productName);
    if (nameCmp !== 0) return nameCmp;
    return PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size);
  });

  const truncated = params.orderSummaryRows.length >= maxScan;

  const kpis: AdminDashboardKpis = {
    pendingConfirmationCount,
    confirmedOrInTransitCount,
    deliveredOrderCount,
    deliveredTotalBDT: truncated ? null : deliveredTotalBDT,
    deliveredSumTruncated: truncated,
    activeProductCount,
    inactiveProductCount,
    lowOrZeroStockVariantCount,
  };

  return {
    kpis,
    recentOrders: mapRecentOrderRows(params.recentOrderRows),
    lowStockVariants: lowStockCandidates.slice(0, LOW_STOCK_ALERT_DISPLAY_LIMIT),
    deliveredSumTruncated: truncated,
    ordersScanTruncated: truncated,
  };
}

async function fetchExactRowCount(
  pathAndQuery: string,
): Promise<{ ok: true; count: number } | { ok: false; error: AdminDataError }> {
  const response = await supabaseRestRequest<RawIdOnlyRow[]>(pathAndQuery, {
    headers: EXACT_COUNT_HEADERS,
  });

  if (response.error) {
    return { ok: false, error: toAdminDataError(response.error) };
  }

  if (!isValidExactCount(response.totalCount)) {
    logSupabaseDiagnostic("admin-count", {
      status: response.status,
      message: "missing or malformed Content-Range header on exact count query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, count: response.totalCount };
}

type DeliveredOrdersPaginationResult =
  | {
      ok: true;
      deliveredOrderCount: number;
      deliveredTotalBDT: number | null;
      deliveredSumTruncated: boolean;
    }
  | {
      ok: false;
      error: AdminDataError;
    };

/**
 * Sums `total_bdt` across all `status = 'Delivered'` orders using bounded
 * pagination (`DELIVERED_COD_PAGE_SIZE = 1000`, `DELIVERED_COD_MAX_PAGES = 100`).
 *
 * - Never holds more than a single 1,000-row batch in memory at once.
 * - Never makes requests with negative offsets.
 * - Fails closed if `Content-Range` on page 0 is missing or malformed.
 * - Sets `deliveredSumTruncated = true` and `deliveredTotalBDT = null` if
 *   `MAX_PAGES` is reached (or an unexpected premature empty page occurs)
 *   before `offset` reaches `exactTotal`.
 */
async function fetchDeliveredOrdersPaginatedSummary(): Promise<DeliveredOrdersPaginationResult> {
  let offset = 0;
  let exactTotal: number | null = null;
  let runningSum = 0;

  for (let page = 0; page < DELIVERED_COD_MAX_PAGES; page += 1) {
    if (offset < 0) {
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    const query = `orders?select=id,total_bdt&status=eq.Delivered&order=id.asc&limit=${DELIVERED_COD_PAGE_SIZE}&offset=${offset}`;
    const response = await supabaseRestRequest<RawDeliveredOrderPageRow[]>(
      query,
      page === 0 ? { headers: EXACT_COUNT_HEADERS } : {},
    );

    if (response.error) {
      return { ok: false, error: toAdminDataError(response.error) };
    }

    if (!Array.isArray(response.data)) {
      logSupabaseDiagnostic("admin-delivered-sum", {
        status: response.status,
        message: "delivered orders pagination returned non-array payload",
      });
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    if (page === 0) {
      if (!isValidExactCount(response.totalCount)) {
        logSupabaseDiagnostic("admin-delivered-sum", {
          status: response.status,
          message: "missing or malformed Content-Range header on delivered orders page 0",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }

      exactTotal = response.totalCount;

      if (exactTotal === 0) {
        if (response.data.length > 0) {
          logSupabaseDiagnostic("admin-delivered-sum", {
            status: response.status,
            message: "inconsistent Content-Range total 0 with non-empty delivered rows",
          });
          return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
        }

        return {
          ok: true,
          deliveredOrderCount: 0,
          deliveredTotalBDT: 0,
          deliveredSumTruncated: false,
        };
      }

      if (response.data.length === 0) {
        logSupabaseDiagnostic("admin-delivered-sum", {
          status: response.status,
          message: "inconsistent Content-Range positive total with empty page 0",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
    }

    const batch = response.data;
    if (batch.length === 0) {
      // Stopped early before reaching exactTotal (e.g. concurrent row change):
      // refuse to claim a complete total.
      return {
        ok: true,
        deliveredOrderCount: exactTotal ?? offset,
        deliveredTotalBDT: null,
        deliveredSumTruncated: true,
      };
    }

    for (const row of batch) {
      const amount = toNonNegativeInt(row.total_bdt);
      if (amount === null) {
        logSupabaseDiagnostic("admin-delivered-sum", {
          message: "delivered order row contained invalid total_bdt value",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
      runningSum += amount;
    }

    offset += batch.length;

    // Stop when we have fetched all rows indicated by exactTotal AND the final
    // page is not an overflowing endless stream beyond exactTotal.
    if (exactTotal !== null && offset >= exactTotal) {
      if (offset > exactTotal && batch.length >= DELIVERED_COD_PAGE_SIZE) {
        // Upstream returned more rows than page-0 Content-Range and still has a full page;
        // continue up to MAX_PAGES so an endless stream hits the safety guard cleanly.
        continue;
      }

      return {
        ok: true,
        deliveredOrderCount: Math.max(exactTotal, offset),
        deliveredTotalBDT: runningSum,
        deliveredSumTruncated: false,
      };
    }
  }

  // Reached DELIVERED_COD_MAX_PAGES before reading all delivered orders:
  // preserve exact Content-Range count and withhold partial sum.
  return {
    ok: true,
    deliveredOrderCount: exactTotal ?? offset,
    deliveredTotalBDT: null,
    deliveredSumTruncated: true,
  };
}

/**
 * Executes live operational SELECT-only PostgREST reads for the Admin Overview page.
 *
 * Note: Because PostgREST executes independent HTTP GET requests rather than a
 * single multi-query transaction, counts and lists reflect live operational reads
 * at request time, not a single point-in-time transactional snapshot.
 */
export async function fetchAdminDashboardOverview(): Promise<AdminDashboardResult> {
  await requireAdminPanelAccess();

  const [
    pendingRes,
    inTransitRes,
    activeProductsRes,
    inactiveProductsRes,
    lowStockRes,
    recentOrdersRes,
    deliveredSummaryRes,
  ] = await Promise.all([
    fetchExactRowCount(
      `orders?select=id&status=eq.${encodeURIComponent("Order Placed")}&limit=1`,
    ),
    fetchExactRowCount(
      `orders?select=id&status=in.(Confirmed,Shipped)&limit=1`,
    ),
    fetchExactRowCount(`products?select=id&is_active=eq.true&limit=1`),
    fetchExactRowCount(`products?select=id&is_active=eq.false&limit=1`),
    supabaseRestRequest<RawJoinedLowStockVariantRow[]>(
      `product_variants?select=id,product_id,size,stock_quantity,is_available,products!inner(name,club,is_active)&is_available=eq.true&stock_quantity=lte.${LOW_STOCK_THRESHOLD}&products.is_active=eq.true&order=stock_quantity.asc,id.asc&limit=${LOW_STOCK_ALERT_DISPLAY_LIMIT}`,
      { headers: EXACT_COUNT_HEADERS },
    ),
    supabaseRestRequest<RawRecentOrderRow[]>(
      `orders?select=id,order_number,customer_name,order_phone,delivery_zone,payment_method,total_bdt,status,stock_deducted,created_at&order=created_at.desc,id.desc&limit=${RECENT_ORDERS_LIMIT}`,
    ),
    fetchDeliveredOrdersPaginatedSummary(),
  ]);

  if (!pendingRes.ok) return { ok: false, error: pendingRes.error };
  if (!inTransitRes.ok) return { ok: false, error: inTransitRes.error };
  if (!activeProductsRes.ok) return { ok: false, error: activeProductsRes.error };
  if (!inactiveProductsRes.ok) return { ok: false, error: inactiveProductsRes.error };
  if (!deliveredSummaryRes.ok) return { ok: false, error: deliveredSummaryRes.error };

  if (lowStockRes.error) {
    return { ok: false, error: toAdminDataError(lowStockRes.error) };
  }
  if (recentOrdersRes.error) {
    return { ok: false, error: toAdminDataError(recentOrdersRes.error) };
  }

  if (
    !isValidExactCount(lowStockRes.totalCount) ||
    !Array.isArray(lowStockRes.data) ||
    !Array.isArray(recentOrdersRes.data)
  ) {
    logSupabaseDiagnostic("admin-low-stock", {
      status: lowStockRes.status,
      message: "missing Content-Range or invalid payload on low-stock watchlist query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const lowStockVariants = mapLowStockWatchlistRows(lowStockRes.data);
  if (lowStockRes.totalCount < lowStockVariants.length) {
    logSupabaseDiagnostic("admin-low-stock", {
      status: lowStockRes.status,
      message: "inconsistent Content-Range total smaller than returned watchlist rows",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const recentOrders = mapRecentOrderRows(recentOrdersRes.data);

  const kpis: AdminDashboardKpis = {
    pendingConfirmationCount: pendingRes.count,
    confirmedOrInTransitCount: inTransitRes.count,
    deliveredOrderCount: deliveredSummaryRes.deliveredOrderCount,
    deliveredTotalBDT: deliveredSummaryRes.deliveredTotalBDT,
    deliveredSumTruncated: deliveredSummaryRes.deliveredSumTruncated,
    activeProductCount: activeProductsRes.count,
    inactiveProductCount: inactiveProductsRes.count,
    lowOrZeroStockVariantCount: lowStockRes.totalCount,
  };

  return {
    ok: true,
    data: {
      kpis,
      recentOrders,
      lowStockVariants,
      deliveredSumTruncated: deliveredSummaryRes.deliveredSumTruncated,
      ordersScanTruncated: deliveredSummaryRes.deliveredSumTruncated,
    },
  };
}
