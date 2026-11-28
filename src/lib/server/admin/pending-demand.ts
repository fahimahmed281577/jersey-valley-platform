import "server-only";

import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import { supabaseRestRequest } from "@/lib/supabase/server";
import type { OrderStatus } from "@/types/order";

/**
 * Shared Read-Only Variant Pending-Demand Aggregation Helper (Phase E + Phase F).
 * ---------------------------------------------------------------------------
 * Rules enforced:
 * - Strictly SELECT-only (`GET`) via `supabaseRestRequest<T>()` (`cache: "no-store"`).
 * - Aggregates `SUM(order_items.quantity)` strictly by `variant_id`.
 * - Includes ONLY undeducted active orders:
 *     `orders.stock_deducted = false`
 *     AND `orders.status IN ('Order Placed', 'Confirmed', 'Shipped')`
 * - Explicitly excludes already-deducted orders (`stock_deducted = true`),
 *   `Cancelled` orders, and `Delivered` orders.
 * - Informational only — never mutates, deducts, or reserves stock.
 */

export const PENDING_DEMAND_SCAN_PAGE_SIZE = 1_000;
export const PENDING_DEMAND_SCAN_MAX_PAGES = 20;

const EXACT_COUNT_HEADERS = {
  Prefer: "count=exact",
} as const;

export const QUALIFYING_PENDING_ORDER_STATUSES: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Shipped",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RawPendingDemandOrderEmbed = {
  id?: unknown;
  status?: unknown;
  stock_deducted?: unknown;
};

export type RawPendingDemandItemEmbedRow = {
  id: unknown;
  order_id?: unknown;
  variant_id: unknown;
  quantity: unknown;
  orders:
    | RawPendingDemandOrderEmbed
    | readonly RawPendingDemandOrderEmbed[]
    | null;
};

function cleanStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

function toPositiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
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

function extractEmbeddedOrder(
  raw: RawPendingDemandItemEmbedRow["orders"],
): { id: string; status: string; stockDeducted: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const target = Array.isArray(raw) ? raw[0] : raw;
  if (!target || typeof target !== "object") return null;

  const record = target as RawPendingDemandOrderEmbed;
  const id = cleanStr(record.id);
  const status = cleanStr(record.status);
  if (!id || !status) return null;

  return {
    id,
    status,
    stockDeducted: record.stock_deducted === true,
  };
}

/**
 * Pure helper summing qualifying undeducted order item quantities strictly by
 * normalized lowercase `variant_id`.
 */
export function sumQualifyingPendingUnitsByVariantId(
  rows: readonly RawPendingDemandItemEmbedRow[],
  allowedVariantIds?: ReadonlySet<string>,
): Map<string, number> {
  const totalsByVariant = new Map<string, number>();

  for (const row of rows) {
    const variantId = cleanStr(row.variant_id).toLowerCase();
    const qty = toPositiveInt(row.quantity);
    const parentOrder = extractEmbeddedOrder(row.orders);

    if (!variantId || !isValidUuid(variantId) || qty === null || !parentOrder) {
      continue;
    }

    if (parentOrder.stockDeducted) {
      continue;
    }

    if (
      !(QUALIFYING_PENDING_ORDER_STATUSES as readonly string[]).includes(
        parentOrder.status,
      )
    ) {
      continue;
    }

    if (allowedVariantIds && !allowedVariantIds.has(variantId)) {
      continue;
    }

    totalsByVariant.set(
      variantId,
      (totalsByVariant.get(variantId) ?? 0) + qty,
    );
  }

  return totalsByVariant;
}

/**
 * Fetches exact undeducted pending-demand totals (`SUM(quantity)`) grouped by
 * `variant_id` for a bounded set of variant UUIDs.
 *
 * Returns `{ status: "unavailable" }` if `Content-Range` is missing/malformed,
 * an upstream error occurs, or `PENDING_DEMAND_SCAN_MAX_PAGES` is exceeded —
 * never returning guessed or truncated totals.
 */
export async function fetchPendingDemandTotalsByVariantIds(
  rawVariantIds: readonly string[],
): Promise<
  | { status: "ready"; totalsByVariantId: Map<string, number> }
  | { status: "unavailable" }
> {
  await requireAdminPanelAccess();

  const uniqueIds = Array.from(
    new Set(
      rawVariantIds
        .map((id) => cleanStr(id).toLowerCase())
        .filter((id) => isValidUuid(id)),
    ),
  );

  if (uniqueIds.length === 0) {
    return { status: "ready", totalsByVariantId: new Map() };
  }

  // Guard URL length for PostgREST `in.(...)` filter
  if (uniqueIds.length > 300) {
    return { status: "unavailable" };
  }

  const allowedSet = new Set(uniqueIds);
  const inList = uniqueIds.map((id) => `"${id}"`).join(",");
  const statusList = `(${encodeURIComponent("Order Placed")},Confirmed,Shipped)`;

  const collected: RawPendingDemandItemEmbedRow[] = [];
  let offset = 0;
  let exactTotal: number | null = null;

  for (let page = 0; page < PENDING_DEMAND_SCAN_MAX_PAGES; page += 1) {
    const query = [
      "select=id,order_id,variant_id,quantity,orders!inner(id,status,stock_deducted)",
      `variant_id=in.(${inList})`,
      "orders.stock_deducted=eq.false",
      `orders.status=in.${statusList}`,
      "order=id.asc",
      `limit=${PENDING_DEMAND_SCAN_PAGE_SIZE}`,
      `offset=${offset}`,
    ].join("&");

    const res = await supabaseRestRequest<RawPendingDemandItemEmbedRow[]>(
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
        return { status: "ready", totalsByVariantId: new Map() };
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
        totalsByVariantId: sumQualifyingPendingUnitsByVariantId(
          collected,
          allowedSet,
        ),
      };
    }
  }

  return { status: "unavailable" };
}
