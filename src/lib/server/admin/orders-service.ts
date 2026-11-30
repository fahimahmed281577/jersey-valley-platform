import "server-only";

import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import { getDeliveryZoneLabel, isValidDeliveryZone } from "@/lib/delivery";
import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import {
  logSupabaseDiagnostic,
  SUPABASE_ERROR_NOT_CONFIGURED,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import { normalizeBangladeshPhone } from "@/lib/validation";
import {
  isManualMfsMethod,
  isValidPaymentMethod,
  isValidPaymentStatus,
  type PaymentMethodCode,
  type PaymentStatus,
} from "@/lib/payment-config";
import type { OrderStatus } from "@/types/order";
import type {
  AdminDataError,
  AdminOrderDetail,
  AdminOrderDetailItem,
  AdminOrderDetailResult,
  AdminOrderListItem,
  AdminOrdersFilterState,
  AdminOrdersListResult,
  AdminOrderSort,
  AdminOrdersSummaryCounts,
  AdminOrderStockFilter,
  AdminPendingDemandPreview,
  AdminVariantPendingDemandRow,
} from "@/types/admin";

/**
 * PHASE E — Read-Only Admin Order Management Service.
 * ---------------------------------------------------------------------------
 * Security & Data Rules:
 * - Strictly SELECT-only (`GET`) via `supabaseRestRequest<T>()` (`cache: "no-store"`).
 * - Zero INSERT, UPDATE, DELETE, or RPC calls.
 * - All user search/filter parameters are strictly validated, sanitized against
 *   PostgREST filter-tree injection, and URL-encoded.
 * - Historical order prices (`subtotal_bdt`, `delivery_charge_bdt`, `total_bdt`,
 *   `unit_price_bdt`, `line_total_bdt`) and snapshots (`product_name_snapshot`,
 *   `club_snapshot`, `season_snapshot`) are read strictly from `orders` and
 *   `order_items` — never recalculated from live `products.price_bdt`.
 * - Pending demand aggregates `SUM(order_items.quantity)` grouped strictly by
 *   `variant_id` across orders where `stock_deducted = false` and status is active
 *   (`Order Placed`, `Confirmed`, `Shipped`), excluding all already-deducted,
 *   cancelled, and delivered orders.
 * - Customer PII is never written to server logs.
 */

export const ORDERS_PAGE_SIZE = 20;
export const MAX_ORDERS_PAGE = 5_000;
export const PENDING_DEMAND_PAGE_SIZE = 1_000;
export const PENDING_DEMAND_MAX_PAGES = 20;

const EXACT_COUNT_HEADERS = {
  Prefer: "count=exact",
} as const;

export const VALID_ORDER_STATUSES: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
];

const UNDEDUCTED_ACTIVE_STATUSES: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISO_DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

type RawIdOnlyRow = { id: unknown };

type RawEmbeddedItemQty = {
  quantity?: unknown;
};

type RawOrderListRow = {
  id: unknown;
  order_number: unknown;
  customer_name: unknown;
  order_phone: unknown;
  delivery_zone: unknown;
  total_bdt: unknown;
  status: unknown;
  stock_deducted: unknown;
  created_at: unknown;
  order_items?: readonly RawEmbeddedItemQty[] | null;
};

type RawOrderDetailRow = {
  id: unknown;
  order_number: unknown;
  customer_name: unknown;
  order_phone: unknown;
  delivery_zone: unknown;
  delivery_address: unknown;
  delivery_notes: unknown;
  payment_method: unknown;
  payment_status?: unknown;
  payment_sender_number?: unknown;
  payment_trx_id?: unknown;
  payment_screenshot_url?: unknown;
  subtotal_bdt: unknown;
  delivery_charge_bdt: unknown;
  total_bdt: unknown;
  status: unknown;
  stock_deducted: unknown;
  created_at: unknown;
  confirmed_at: unknown;
  updated_at: unknown;
  courier_name?: unknown;
  courier_consignment_id?: unknown;
  courier_tracking_code?: unknown;
  courier_status?: unknown;
  courier_dispatched_at?: unknown;
};

type RawOrderItemRow = {
  id: unknown;
  order_id: unknown;
  product_id: unknown;
  variant_id: unknown;
  product_name_snapshot: unknown;
  club_snapshot: unknown;
  season_snapshot: unknown;
  size: unknown;
  quantity: unknown;
  unit_price_bdt: unknown;
  line_total_bdt: unknown;
  custom_name: unknown;
  custom_number: unknown;
};

type RawProductImageRow = {
  id: unknown;
  image_url: unknown;
};

type RawVariantStockRow = {
  id: unknown;
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
};

type RawPendingDemandOrderRef = {
  id?: unknown;
  status?: unknown;
  stock_deducted?: unknown;
};

type RawPendingDemandItemRow = {
  id: unknown;
  order_id: unknown;
  variant_id: unknown;
  quantity: unknown;
  orders: RawPendingDemandOrderRef | readonly RawPendingDemandOrderRef[] | null;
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

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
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

function isValidExactCount(value: number | null | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function toAdminDataError(error: string | null): AdminDataError {
  return error === SUPABASE_ERROR_NOT_CONFIGURED
    ? "ADMIN_DB_NOT_CONFIGURED"
    : "ADMIN_DB_UNAVAILABLE";
}

function firstParam(
  raw: string | readonly string[] | undefined,
): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  return "";
}

/**
 * Validates a `YYYY-MM-DD` calendar date string strictly (rejects `2026-02-31`, etc.).
 */
export function normalizeIsoDateFilter(raw: string): string {
  const trimmed = raw.trim();
  const match = ISO_DATE_ONLY_PATTERN.exec(trimmed);
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return "";
  }

  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    return "";
  }

  return trimmed;
}

/**
 * Sanitizes an operator search string so it can never inject PostgREST filter
 * operators, commas, parentheses, wildcards, or query parameters.
 */
export function sanitizeOrderSearchTerm(raw: string): string {
  const stripped = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    // Permit only letters, digits, spaces, hyphens, plus, periods, and apostrophes.
    // Disallows `,`, `(`, `)`, `*`, `%`, `_`, `\`, `"`, `:`, `;`, `&`, `=`.
    .replace(/[^A-Za-z0-9 .'+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  return stripped;
}

/**
 * Parses and normalizes raw Next.js `searchParams` for `/admin/orders`.
 */
export function parseAdminOrdersFilters(
  rawParams: Record<string, string | string[] | undefined> = {},
): AdminOrdersFilterState {
  const q = sanitizeOrderSearchTerm(firstParam(rawParams.q));

  const rawStatus = firstParam(rawParams.status).trim();
  const status: OrderStatus | "all" = isOrderStatus(rawStatus)
    ? rawStatus
    : "all";

  const rawZone = firstParam(rawParams.zone).trim();
  const zone = isValidDeliveryZone(rawZone) ? rawZone : "all";

  const rawStock = firstParam(rawParams.stock).trim().toLowerCase();
  const stock: AdminOrderStockFilter =
    rawStock === "deducted" || rawStock === "pending" ? rawStock : "all";

  let from = normalizeIsoDateFilter(firstParam(rawParams.from));
  let to = normalizeIsoDateFilter(firstParam(rawParams.to));
  if (from && to && from > to) {
    const tmp = from;
    from = to;
    to = tmp;
  }

  const rawSort = firstParam(rawParams.sort).trim().toLowerCase();
  const sort: AdminOrderSort = rawSort === "oldest" ? "oldest" : "newest";

  const rawPage = firstParam(rawParams.page).trim();
  let page = 1;
  if (/^\d+$/.test(rawPage)) {
    const parsed = Number(rawPage);
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      page = Math.min(parsed, MAX_ORDERS_PAGE);
    }
  }

  return {
    q,
    status,
    zone,
    stock,
    from,
    to,
    sort,
    page,
  };
}

/**
 * Builds URL-encoded PostgREST filter predicates from a validated filter state.
 */
export function buildOrdersFilterClauses(
  filters: AdminOrdersFilterState,
): string[] {
  const clauses: string[] = [];

  if (filters.status !== "all") {
    clauses.push(`status=eq.${encodeURIComponent(filters.status)}`);
  }

  if (filters.zone !== "all") {
    clauses.push(`delivery_zone=eq.${encodeURIComponent(filters.zone)}`);
  }

  if (filters.stock === "deducted") {
    clauses.push("stock_deducted=eq.true");
  } else if (filters.stock === "pending") {
    clauses.push("stock_deducted=eq.false");
  }

  if (filters.from) {
    // Start of day in Bangladesh Standard Time (+06:00)
    clauses.push(
      `created_at=gte.${encodeURIComponent(`${filters.from}T00:00:00+06:00`)}`,
    );
  }

  if (filters.to) {
    // End of day in Bangladesh Standard Time (+06:00)
    clauses.push(
      `created_at=lte.${encodeURIComponent(`${filters.to}T23:59:59.999+06:00`)}`,
    );
  }

  if (filters.q.length > 0) {
    const term = filters.q;
    const normalizedPhone = normalizeBangladeshPhone(term);
    const phoneDigits = normalizedPhone.replace(/[^0-9]/g, "");

    const orBranches = [
      `order_number.ilike.*${term}*`,
      `customer_name.ilike.*${term}*`,
      `order_phone.ilike.*${term}*`,
    ];

    if (phoneDigits.length >= 4 && phoneDigits !== term) {
      orBranches.push(`order_phone.ilike.*${phoneDigits}*`);
    }

    clauses.push(`or=${encodeURIComponent(`(${orBranches.join(",")})`)}`);
  }

  return clauses;
}

export { resolveSafeLocalImageUrl };

async function fetchExactCount(
  pathAndQuery: string,
): Promise<{ ok: true; count: number } | { ok: false; error: AdminDataError }> {
  const res = await supabaseRestRequest<RawIdOnlyRow[]>(pathAndQuery, {
    headers: EXACT_COUNT_HEADERS,
  });

  if (res.error) {
    return { ok: false, error: toAdminDataError(res.error) };
  }

  if (!isValidExactCount(res.totalCount)) {
    logSupabaseDiagnostic("admin-orders-count", {
      status: res.status,
      message: "missing or malformed Content-Range on admin orders count query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, count: res.totalCount };
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function mapAdminOrderListRows(
  rows: readonly RawOrderListRow[],
  sort: AdminOrderSort,
): AdminOrderListItem[] {
  const mapped: AdminOrderListItem[] = [];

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

    let itemCount = 0;
    if (Array.isArray(row.order_items)) {
      for (const item of row.order_items) {
        const qty = toNonNegativeInt(item?.quantity);
        if (qty !== null) itemCount += qty;
      }
    }

    mapped.push({
      id,
      orderNumber,
      customerName,
      orderPhone,
      deliveryZone: rawZone,
      deliveryZoneLabel: getDeliveryZoneLabel(rawZone),
      itemCount,
      totalBDT,
      status,
      stockDeducted: row.stock_deducted === true,
      createdAt,
    });
  }

  // Deterministic ordering with `id` as stable tie-breaker
  mapped.sort((a, b) => {
    const timeDiff =
      parseTimestampMs(a.createdAt) - parseTimestampMs(b.createdAt);
    if (sort === "oldest") {
      if (timeDiff !== 0) return timeDiff;
      return a.id.localeCompare(b.id);
    }
    if (timeDiff !== 0) return -timeDiff;
    return b.id.localeCompare(a.id);
  });

  return mapped;
}

/**
 * Fetches summary counts + server-filtered, sorted, paginated orders for `/admin/orders`.
 */
export async function fetchAdminOrdersList(
  rawSearchParams: Record<string, string | string[] | undefined> = {},
): Promise<AdminOrdersListResult> {
  await requireAdminPanelAccess();

  const filters = parseAdminOrdersFilters(rawSearchParams);
  const filterClauses = buildOrdersFilterClauses(filters);
  const orderClause =
    filters.sort === "oldest"
      ? "order=created_at.asc,id.asc"
      : "order=created_at.desc,id.desc";

  const requestedOffset = (filters.page - 1) * ORDERS_PAGE_SIZE;

  const buildPageQuery = (offset: number): string =>
    [
      "select=id,order_number,customer_name,order_phone,delivery_zone,total_bdt,status,stock_deducted,created_at,order_items(quantity)",
      ...filterClauses,
      orderClause,
      `limit=${ORDERS_PAGE_SIZE}`,
      `offset=${offset}`,
    ].join("&");

  const [
    totalRes,
    placedRes,
    confirmedRes,
    shippedRes,
    deliveredRes,
    cancelledRes,
    listRes,
  ] = await Promise.all([
    fetchExactCount("orders?select=id&limit=1"),
    fetchExactCount(
      `orders?select=id&status=eq.${encodeURIComponent("Order Placed")}&limit=1`,
    ),
    fetchExactCount("orders?select=id&status=eq.Confirmed&limit=1"),
    fetchExactCount("orders?select=id&status=eq.Shipped&limit=1"),
    fetchExactCount("orders?select=id&status=eq.Delivered&limit=1"),
    fetchExactCount("orders?select=id&status=eq.Cancelled&limit=1"),
    supabaseRestRequest<RawOrderListRow[]>(`orders?${buildPageQuery(requestedOffset)}`, {
      headers: EXACT_COUNT_HEADERS,
    }),
  ]);

  if (!totalRes.ok) return { ok: false, error: totalRes.error };
  if (!placedRes.ok) return { ok: false, error: placedRes.error };
  if (!confirmedRes.ok) return { ok: false, error: confirmedRes.error };
  if (!shippedRes.ok) return { ok: false, error: shippedRes.error };
  if (!deliveredRes.ok) return { ok: false, error: deliveredRes.error };
  if (!cancelledRes.ok) return { ok: false, error: cancelledRes.error };

  if (listRes.error) {
    return { ok: false, error: toAdminDataError(listRes.error) };
  }

  if (!isValidExactCount(listRes.totalCount) || !Array.isArray(listRes.data)) {
    logSupabaseDiagnostic("admin-orders-list", {
      status: listRes.status,
      message: "missing Content-Range or invalid payload on orders list query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const totalFiltered = listRes.totalCount;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / ORDERS_PAGE_SIZE));
  let currentPage = Math.min(filters.page, totalPages);
  let rows = listRes.data;

  // If caller requested a page past totalPages (and totalFiltered > 0), fetch the clamped last page
  if (totalFiltered > 0 && filters.page > totalPages) {
    const clampedOffset = (currentPage - 1) * ORDERS_PAGE_SIZE;
    const clampedRes = await supabaseRestRequest<RawOrderListRow[]>(
      `orders?${buildPageQuery(clampedOffset)}`,
    );
    if (clampedRes.error || !Array.isArray(clampedRes.data)) {
      return {
        ok: false,
        error: toAdminDataError(clampedRes.error),
      };
    }
    rows = clampedRes.data;
  } else if (totalFiltered === 0) {
    currentPage = 1;
    rows = [];
  }

  const summary: AdminOrdersSummaryCounts = {
    total: totalRes.count,
    orderPlaced: placedRes.count,
    confirmed: confirmedRes.count,
    shipped: shippedRes.count,
    delivered: deliveredRes.count,
    cancelled: cancelledRes.count,
  };

  return {
    ok: true,
    data: {
      summary,
      filters: {
        ...filters,
        page: currentPage,
      },
      orders: mapAdminOrderListRows(rows, filters.sort),
      pageSize: ORDERS_PAGE_SIZE,
      currentPage,
      totalFiltered,
      totalPages,
    },
  };
}

function extractPendingOrderRef(
  raw: RawPendingDemandItemRow["orders"],
): { id: string; status: OrderStatus; stockDeducted: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const target = Array.isArray(raw) ? raw[0] : raw;
  if (!target || typeof target !== "object") return null;

  const record = target as RawPendingDemandOrderRef;
  const id = cleanStr(record.id);
  const status = cleanStr(record.status);
  if (!id || !isOrderStatus(status)) return null;

  return {
    id,
    status,
    stockDeducted: record.stock_deducted === true,
  };
}

/**
 * Pure helper for aggregating variant-wide undeducted pending demand.
 * Exported for deterministic unit tests (Tests 17 & 18).
 */
export function aggregatePendingDemandByVariant(params: {
  viewedOrderId: string;
  viewedOrderStatus: OrderStatus;
  viewedOrderStockDeducted: boolean;
  viewedOrderItems: readonly AdminOrderDetailItem[];
  pendingItemRows: readonly RawPendingDemandItemRow[];
  variantsById: ReadonlyMap<
    string,
    { stockQuantity: number; isAvailable: boolean }
  >;
}): AdminVariantPendingDemandRow[] {
  // Group current order's items strictly by `variantId` (plain + custom-printed combined)
  const viewedByVariant = new Map<
    string,
    {
      variantId: string;
      productId: string;
      productName: string;
      club: string;
      size: ProductSize;
      thisOrderQuantity: number;
    }
  >();

  for (const item of params.viewedOrderItems) {
    const existing = viewedByVariant.get(item.variantId);
    if (existing) {
      existing.thisOrderQuantity += item.quantity;
    } else {
      viewedByVariant.set(item.variantId, {
        variantId: item.variantId,
        productId: item.productId,
        productName: item.productNameSnapshot,
        club: item.clubSnapshot,
        size: item.size,
        thisOrderQuantity: item.quantity,
      });
    }
  }

  // Sum qualifying undeducted demand strictly by `variant_id`:
  // - Must have `stock_deducted === false` (never double-counts confirmed/deducted orders!)
  // - Must have active status (`Order Placed`, `Confirmed`, `Shipped`), excluding `Cancelled` and `Delivered`
  const totalPendingByVariant = new Map<string, number>();

  for (const row of params.pendingItemRows) {
    const variantId = cleanStr(row.variant_id);
    const qty = toNonNegativeInt(row.quantity);
    const parentOrder = extractPendingOrderRef(row.orders);

    if (!variantId || qty === null || qty <= 0 || !parentOrder) {
      continue;
    }

    if (parentOrder.stockDeducted) {
      continue;
    }

    if (!(UNDEDUCTED_ACTIVE_STATUSES as readonly string[]).includes(parentOrder.status)) {
      continue;
    }

    if (!viewedByVariant.has(variantId)) {
      continue;
    }

    totalPendingByVariant.set(
      variantId,
      (totalPendingByVariant.get(variantId) ?? 0) + qty,
    );
  }

  const viewedOrderQualifiesAsPending =
    !params.viewedOrderStockDeducted &&
    (UNDEDUCTED_ACTIVE_STATUSES as readonly string[]).includes(
      params.viewedOrderStatus,
    );

  const summaryRows: AdminVariantPendingDemandRow[] = [];

  for (const entry of viewedByVariant.values()) {
    const liveVariant = params.variantsById.get(entry.variantId) ?? null;
    const rawTotalPending = totalPendingByVariant.get(entry.variantId) ?? 0;

    // Ensure consistent floor if the current order itself qualifies
    const totalPendingDemand = viewedOrderQualifiesAsPending
      ? Math.max(rawTotalPending, entry.thisOrderQuantity)
      : rawTotalPending;

    const otherOrdersPendingDemand = viewedOrderQualifiesAsPending
      ? Math.max(0, totalPendingDemand - entry.thisOrderQuantity)
      : totalPendingDemand;

    const currentStockQuantity = liveVariant ? liveVariant.stockQuantity : null;
    const currentVariantAvailable = liveVariant ? liveVariant.isAvailable : null;
    const indicativeRemainingAfterPending =
      currentStockQuantity !== null
        ? currentStockQuantity - totalPendingDemand
        : null;

    summaryRows.push({
      variantId: entry.variantId,
      productId: entry.productId,
      productName: entry.productName,
      club: entry.club,
      size: entry.size,
      thisOrderQuantity: entry.thisOrderQuantity,
      totalPendingDemand,
      otherOrdersPendingDemand,
      currentStockQuantity,
      currentVariantAvailable,
      indicativeRemainingAfterPending,
    });
  }

  // Deterministic order: product name A→Z, then size S→XXXL, then variantId
  summaryRows.sort((a, b) => {
    const nameCmp = a.productName.localeCompare(b.productName);
    if (nameCmp !== 0) return nameCmp;
    const sizeCmp =
      PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size);
    if (sizeCmp !== 0) return sizeCmp;
    return a.variantId.localeCompare(b.variantId);
  });

  return summaryRows;
}

async function fetchPendingDemandForVariants(params: {
  viewedOrderId: string;
  viewedOrderStatus: OrderStatus;
  viewedOrderStockDeducted: boolean;
  viewedOrderItems: readonly AdminOrderDetailItem[];
  variantIds: readonly string[];
  variantsById: ReadonlyMap<
    string,
    { stockQuantity: number; isAvailable: boolean }
  >;
}): Promise<AdminPendingDemandPreview> {
  if (params.variantIds.length === 0) {
    return { status: "ready", variants: [] };
  }

  // If any variant row could not be loaded accurately, mark preview unavailable
  for (const vid of params.variantIds) {
    if (!params.variantsById.has(vid)) {
      return { status: "unavailable" };
    }
  }

  const inList = params.variantIds.map((id) => `"${id}"`).join(",");
  const statusList = `(${encodeURIComponent("Order Placed")},Confirmed,Shipped)`;

  const collected: RawPendingDemandItemRow[] = [];
  let offset = 0;
  let exactTotal: number | null = null;

  for (let page = 0; page < PENDING_DEMAND_MAX_PAGES; page += 1) {
    const query = [
      "select=id,order_id,variant_id,quantity,orders!inner(id,status,stock_deducted)",
      `variant_id=in.(${inList})`,
      "orders.stock_deducted=eq.false",
      `orders.status=in.${statusList}`,
      "order=id.asc",
      `limit=${PENDING_DEMAND_PAGE_SIZE}`,
      `offset=${offset}`,
    ].join("&");

    const res = await supabaseRestRequest<RawPendingDemandItemRow[]>(
      `order_items?${query}`,
      page === 0 ? { headers: EXACT_COUNT_HEADERS } : {},
    );

    if (res.error || !Array.isArray(res.data)) {
      return { status: "unavailable" };
    }

    if (page === 0) {
      if (!isValidExactCount(res.totalCount)) {
        return { status: "unavailable" };
      }
      exactTotal = res.totalCount;
      if (exactTotal === 0) {
        break;
      }
      if (res.data.length === 0) {
        return { status: "unavailable" };
      }
    }

    if (res.data.length === 0) {
      return { status: "unavailable" };
    }

    collected.push(...res.data);
    offset += res.data.length;

    if (exactTotal !== null && offset >= exactTotal) {
      return {
        status: "ready",
        variants: aggregatePendingDemandByVariant({
          viewedOrderId: params.viewedOrderId,
          viewedOrderStatus: params.viewedOrderStatus,
          viewedOrderStockDeducted: params.viewedOrderStockDeducted,
          viewedOrderItems: params.viewedOrderItems,
          pendingItemRows: collected,
          variantsById: params.variantsById,
        }),
      };
    }
  }

  if (exactTotal === 0) {
    return {
      status: "ready",
      variants: aggregatePendingDemandByVariant({
        viewedOrderId: params.viewedOrderId,
        viewedOrderStatus: params.viewedOrderStatus,
        viewedOrderStockDeducted: params.viewedOrderStockDeducted,
        viewedOrderItems: params.viewedOrderItems,
        pendingItemRows: [],
        variantsById: params.variantsById,
      }),
    };
  }

  // Exceeded PENDING_DEMAND_MAX_PAGES — return unavailable rather than guessing
  return { status: "unavailable" };
}

/**
 * Loads a single order by UUID along with its historical `order_items` snapshots,
 * verified local product image paths, live variant stock preview, and variant-wide
 * pending demand preview.
 */
export async function fetchAdminOrderDetail(
  rawOrderId: string,
): Promise<AdminOrderDetailResult> {
  await requireAdminPanelAccess();

  const candidateId = rawOrderId.trim().toLowerCase();
  if (!isValidUuid(candidateId)) {
    return { ok: true, found: false };
  }

  const [orderRes, itemsRes] = await Promise.all([
    supabaseRestRequest<RawOrderDetailRow[]>(
      `orders?id=eq.${encodeURIComponent(candidateId)}&select=*&limit=1`,
    ),
    supabaseRestRequest<RawOrderItemRow[]>(
      `order_items?order_id=eq.${encodeURIComponent(candidateId)}&select=id,order_id,product_id,variant_id,product_name_snapshot,club_snapshot,season_snapshot,size,quantity,unit_price_bdt,line_total_bdt,custom_name,custom_number&order=id.asc&limit=200`,
    ),
  ]);

  if (orderRes.error) {
    return { ok: false, error: toAdminDataError(orderRes.error) };
  }
  if (itemsRes.error) {
    return { ok: false, error: toAdminDataError(itemsRes.error) };
  }

  if (!Array.isArray(orderRes.data) || orderRes.data.length === 0) {
    return { ok: true, found: false };
  }
  if (!Array.isArray(itemsRes.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const row = orderRes.data[0];
  const id = cleanStr(row.id);
  const orderNumber = cleanStr(row.order_number);
  const customerName = cleanStr(row.customer_name);
  const orderPhone = cleanStr(row.order_phone);
  const rawZone = cleanStr(row.delivery_zone);
  const deliveryAddress = cleanStr(row.delivery_address);
  const deliveryNotesRaw = cleanStr(row.delivery_notes);
  const paymentMethodRaw = cleanStr(row.payment_method) || "COD";
  const paymentStatusRaw = cleanStr(row.payment_status);
  const paymentSenderNumberRaw = cleanStr(row.payment_sender_number);
  const paymentTrxIdRaw = cleanStr(row.payment_trx_id);
  const paymentScreenshotUrlRaw = cleanStr(row.payment_screenshot_url);
  const subtotalBDT = toNonNegativeInt(row.subtotal_bdt);
  const deliveryChargeBDT = toNonNegativeInt(row.delivery_charge_bdt);
  const totalBDT = toNonNegativeInt(row.total_bdt);
  const status = cleanStr(row.status);
  const createdAt = cleanStr(row.created_at);
  const confirmedAtRaw = cleanStr(row.confirmed_at);
  const updatedAt = cleanStr(row.updated_at);

  if (
    !id ||
    !orderNumber ||
    !customerName ||
    !orderPhone ||
    !isValidDeliveryZone(rawZone) ||
    !deliveryAddress ||
    !isValidPaymentMethod(paymentMethodRaw) ||
    subtotalBDT === null ||
    deliveryChargeBDT === null ||
    totalBDT === null ||
    !isOrderStatus(status) ||
    !createdAt ||
    !updatedAt
  ) {
    logSupabaseDiagnostic("admin-order-detail", {
      message: "order detail row failed schema validation",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const paymentMethod: PaymentMethodCode = paymentMethodRaw;
  const paymentStatus: PaymentStatus = isValidPaymentStatus(paymentStatusRaw)
    ? paymentStatusRaw
    : isManualMfsMethod(paymentMethod)
      ? "pending_verification"
      : "unpaid";

  // Collect referenced product & variant UUIDs for read-only image & stock lookup
  const productIds = Array.from(
    new Set(
      itemsRes.data
        .map((item) => cleanStr(item.product_id).toLowerCase())
        .filter((pid) => isValidUuid(pid)),
    ),
  );
  const variantIds = Array.from(
    new Set(
      itemsRes.data
        .map((item) => cleanStr(item.variant_id).toLowerCase())
        .filter((vid) => isValidUuid(vid)),
    ),
  );

  const localImagesByProductId = new Map<string, string | null>();
  const variantsById = new Map<
    string,
    { stockQuantity: number; isAvailable: boolean }
  >();
  let variantLookupSucceeded = true;

  const [productsRes, variantsRes] = await Promise.all([
    productIds.length > 0
      ? supabaseRestRequest<RawProductImageRow[]>(
          `products?id=in.(${productIds.map((pid) => `"${pid}"`).join(",")})&select=id,image_url&limit=${productIds.length}`,
        )
      : Promise.resolve({ data: [] as RawProductImageRow[], error: null, status: 200 }),
    variantIds.length > 0
      ? supabaseRestRequest<RawVariantStockRow[]>(
          `product_variants?id=in.(${variantIds.map((vid) => `"${vid}"`).join(",")})&select=id,product_id,size,stock_quantity,is_available&limit=${variantIds.length}`,
        )
      : Promise.resolve({ data: [] as RawVariantStockRow[], error: null, status: 200 }),
  ]);

  if (!productsRes.error && Array.isArray(productsRes.data)) {
    for (const prod of productsRes.data) {
      const pid = cleanStr(prod.id).toLowerCase();
      if (pid) {
        localImagesByProductId.set(pid, resolveSafeLocalImageUrl(prod.image_url));
      }
    }
  }

  if (variantsRes.error || !Array.isArray(variantsRes.data)) {
    variantLookupSucceeded = false;
  } else {
    for (const v of variantsRes.data) {
      const vid = cleanStr(v.id).toLowerCase();
      const stock = toNonNegativeInt(v.stock_quantity);
      if (vid && stock !== null) {
        variantsById.set(vid, {
          stockQuantity: stock,
          isAvailable: v.is_available === true,
        });
      }
    }
  }

  // Map historical order items strictly from `order_items` snapshot columns
  const items: AdminOrderDetailItem[] = [];
  for (const item of itemsRes.data) {
    const itemId = cleanStr(item.id);
    const productId = cleanStr(item.product_id).toLowerCase();
    const variantId = cleanStr(item.variant_id).toLowerCase();
    const productNameSnapshot = cleanStr(item.product_name_snapshot);
    const clubSnapshot = cleanStr(item.club_snapshot);
    const seasonSnapshot = cleanStr(item.season_snapshot);
    const size = cleanStr(item.size);
    const quantity = toNonNegativeInt(item.quantity);
    const unitPriceBDT = toNonNegativeInt(item.unit_price_bdt);
    const lineTotalBDT = toNonNegativeInt(item.line_total_bdt);
    const customName = cleanStr(item.custom_name);
    const customNumber = cleanStr(item.custom_number);

    if (
      !itemId ||
      !productId ||
      !variantId ||
      !productNameSnapshot ||
      !clubSnapshot ||
      !seasonSnapshot ||
      !isProductSize(size) ||
      quantity === null ||
      quantity <= 0 ||
      unitPriceBDT === null ||
      lineTotalBDT === null
    ) {
      logSupabaseDiagnostic("admin-order-detail", {
        message: "order item row failed historical snapshot validation",
      });
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    const liveVariant = variantLookupSucceeded
      ? (variantsById.get(variantId) ?? null)
      : null;

    items.push({
      id: itemId,
      productId,
      variantId,
      productNameSnapshot,
      clubSnapshot,
      seasonSnapshot,
      size,
      quantity,
      unitPriceBDT,
      lineTotalBDT,
      customName,
      customNumber,
      localImageUrl: localImagesByProductId.get(productId) ?? null,
      currentVariantStock: liveVariant ? liveVariant.stockQuantity : null,
      currentVariantAvailable: liveVariant ? liveVariant.isAvailable : null,
    });
  }

  const stockDeducted = row.stock_deducted === true;

  const pendingDemand: AdminPendingDemandPreview = variantLookupSucceeded
    ? await fetchPendingDemandForVariants({
        viewedOrderId: id,
        viewedOrderStatus: status,
        viewedOrderStockDeducted: stockDeducted,
        viewedOrderItems: items,
        variantIds,
        variantsById,
      })
    : { status: "unavailable" };

  const detail: AdminOrderDetail = {
    id,
    orderNumber,
    status,
    stockDeducted,
    paymentMethod,
    paymentStatus,
    paymentSenderNumber:
      paymentSenderNumberRaw.length > 0 ? paymentSenderNumberRaw : null,
    paymentTrxId: paymentTrxIdRaw.length > 0 ? paymentTrxIdRaw : null,
    paymentScreenshotUrl:
      paymentScreenshotUrlRaw.length > 0 ? paymentScreenshotUrlRaw : null,
    createdAt,
    confirmedAt: confirmedAtRaw.length > 0 ? confirmedAtRaw : null,
    updatedAt,
    customer: {
      customerName,
      orderPhone,
      deliveryZone: rawZone,
      deliveryZoneLabel: getDeliveryZoneLabel(rawZone),
      deliveryAddress,
      deliveryNotes: deliveryNotesRaw.length > 0 ? deliveryNotesRaw : null,
    },
    totals: {
      itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
      subtotalBDT,
      deliveryChargeBDT,
      totalBDT,
    },
    items,
    pendingDemand,
    courier: {
      courierName: cleanStr(row.courier_name) || null,
      courierConsignmentId: cleanStr(row.courier_consignment_id) || null,
      courierTrackingCode: cleanStr(row.courier_tracking_code) || null,
      courierStatus: cleanStr(row.courier_status) || null,
      courierDispatchedAt: cleanStr(row.courier_dispatched_at) || null,
    },
  };

  return {
    ok: true,
    found: true,
    order: detail,
  };
}
