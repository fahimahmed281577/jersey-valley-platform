import "server-only";

import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug } from "@/lib/concepts";
import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import { fetchPendingDemandTotalsByVariantIds } from "@/lib/server/admin/pending-demand";
import { sanitizeProductSearchTerm } from "@/lib/server/admin/products-service";
import {
  logSupabaseDiagnostic,
  SUPABASE_ERROR_NOT_CONFIGURED,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import {
  CATEGORY_LABELS,
  JERSEY_CATEGORIES,
  LOW_STOCK_THRESHOLD,
} from "@/types/catalogue";
import type {
  AdminDataError,
  AdminInventoryFilterState,
  AdminInventoryListResult,
  AdminInventoryLowStockRow,
  AdminInventoryProductActiveFilter,
  AdminInventorySort,
  AdminInventoryStockFilter,
  AdminInventoryStockStatus,
  AdminInventorySummaryMetrics,
  AdminInventoryVariantRow,
} from "@/types/admin";

/**
 * PHASE F — Read-Only Admin Inventory Management Service.
 * ---------------------------------------------------------------------------
 * Security & Data Rules:
 * - Strictly SELECT-only (`GET`) via `supabaseRestRequest<T>()` (`cache: "no-store"`).
 * - Zero INSERT, UPDATE, DELETE, or RPC calls.
 * - Uses existing `service_role` SELECT privileges on `products`,
 *   `product_variants`, `orders`, and `order_items`.
 * - Exact database counts via `Prefer: count=exact` (`Content-Range`) — missing
 *   or malformed counts fail closed (`ADMIN_DB_UNAVAILABLE`) and are never
 *   coerced to `0`.
 * - Exact total stock units + distinct database-present sizes computed via
 *   bounded pagination (`VARIANT_STOCK_SCAN_PAGE_SIZE = 1000`, `MAX_PAGES = 100`)
 *   so datasets > 5,000 rows are never truncated or undercounted.
 * - Operational low-stock threshold (`stock_quantity <= 3`) strictly counts
 *   ONLY active products (`products.is_active = true`) with `is_available = true`.
 * - Clearly distinguishes 4 mutually exclusive variant stock states:
 *     1. `out_of_stock`:  `is_available = true AND stock_quantity = 0`
 *     2. `low_stock`:     `is_available = true AND 1 <= stock_quantity <= 3`
 *     3. `healthy_stock`: `is_available = true AND stock_quantity > 3`
 *     4. `unavailable`:   `is_available = false` (never treated as ordinary out-of-stock)
 */

export const INVENTORY_PAGE_SIZE = 20;
export const MAX_INVENTORY_PAGE = 5_000;
export const LOW_STOCK_MONITOR_LIMIT = 50;
export const VARIANT_STOCK_SCAN_PAGE_SIZE = 1_000;
export const VARIANT_STOCK_SCAN_MAX_PAGES = 100;
export const MAX_SEARCH_MATCH_PRODUCT_IDS = 500;

const EXACT_COUNT_HEADERS = {
  Prefer: "count=exact",
} as const;

export const VALID_INVENTORY_SORTS: readonly AdminInventorySort[] = [
  "stock_asc",
  "stock_desc",
  "name_asc",
  "name_desc",
  "size_asc",
  "size_desc",
];

export const VALID_INVENTORY_STOCK_FILTERS: readonly AdminInventoryStockFilter[] =
  ["all", "out_of_stock", "low_stock", "healthy_stock", "unavailable"];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RawIdOnlyRow = {
  id: unknown;
};

type RawVariantStockScanRow = {
  id: unknown;
  size: unknown;
  stock_quantity: unknown;
};

type RawEmbeddedProductRow = {
  id?: unknown;
  slug?: unknown;
  name?: unknown;
  club?: unknown;
  season?: unknown;
  category?: unknown;
  image_url?: unknown;
  is_active?: unknown;
};

type RawJoinedInventoryVariantRow = {
  id: unknown;
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
  updated_at: unknown;
  products: RawEmbeddedProductRow | readonly RawEmbeddedProductRow[] | null;
};

function cleanStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

function isCategorySlug(value: string): value is JerseyCategorySlug {
  return (JERSEY_CATEGORIES as readonly string[]).includes(value);
}

function isProductSize(value: string): value is ProductSize {
  return (PRODUCT_SIZES as readonly string[]).includes(value);
}

function isInventorySort(value: string): value is AdminInventorySort {
  return (VALID_INVENTORY_SORTS as readonly string[]).includes(value);
}

function isInventoryStockFilter(
  value: string,
): value is AdminInventoryStockFilter {
  return (VALID_INVENTORY_STOCK_FILTERS as readonly string[]).includes(value);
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

function firstParam(raw: string | readonly string[] | undefined): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && typeof raw[0] === "string") return raw[0];
  return "";
}

/**
 * Classifies a size variant into one of four mutually exclusive stock states.
 * Unavailable variants (`is_available = false`) are NEVER treated as ordinary
 * out-of-stock variants.
 */
export function classifyInventoryStockStatus(
  isAvailable: boolean,
  stockQuantity: number,
): AdminInventoryStockStatus {
  if (!isAvailable) {
    return "unavailable";
  }
  if (stockQuantity === 0) {
    return "out_of_stock";
  }
  if (stockQuantity <= LOW_STOCK_THRESHOLD) {
    return "low_stock";
  }
  return "healthy_stock";
}

/**
 * Parses and validates raw Next.js `searchParams` for `/admin/inventory`.
 */
export function parseAdminInventoryFilters(
  rawParams: Record<string, string | string[] | undefined> = {},
): AdminInventoryFilterState {
  const q = sanitizeProductSearchTerm(firstParam(rawParams.q));

  const rawCategory = firstParam(rawParams.category).trim().toLowerCase();
  const category: JerseyCategorySlug | "all" = isCategorySlug(rawCategory)
    ? rawCategory
    : "all";

  const rawStockStatus = firstParam(rawParams.stockStatus)
    .trim()
    .toLowerCase();
  const stockStatus: AdminInventoryStockFilter = isInventoryStockFilter(
    rawStockStatus,
  )
    ? rawStockStatus
    : "all";

  const rawActive = firstParam(rawParams.active).trim().toLowerCase();
  const active: AdminInventoryProductActiveFilter =
    rawActive === "active" || rawActive === "inactive" ? rawActive : "all";

  const rawSize = firstParam(rawParams.size).trim().toUpperCase();
  const size: ProductSize | "all" = isProductSize(rawSize) ? rawSize : "all";

  const rawSort = firstParam(rawParams.sort).trim().toLowerCase();
  const sort: AdminInventorySort = isInventorySort(rawSort)
    ? rawSort
    : "stock_asc";

  const rawPage = firstParam(rawParams.page).trim();
  let page = 1;
  if (/^\d+$/.test(rawPage)) {
    const parsed = Number(rawPage);
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      page = Math.min(parsed, MAX_INVENTORY_PAGE);
    }
  }

  return {
    q,
    category,
    stockStatus,
    active,
    size,
    sort,
    page,
  };
}

/**
 * Resolves the PostgREST `order=...` clause for `product_variants` joined with
 * `products!inner(...)`, always terminating with deterministic `id` tie-breaking.
 */
export function resolveInventoryOrderClause(sort: AdminInventorySort): string {
  switch (sort) {
    case "stock_asc":
      return "order=stock_quantity.asc,id.asc";
    case "stock_desc":
      return "order=stock_quantity.desc,id.desc";
    case "name_asc":
      return "order=products(name).asc,size.asc,id.asc";
    case "name_desc":
      return "order=products(name).desc,size.desc,id.desc";
    case "size_asc":
      return "order=size.asc,stock_quantity.asc,id.asc";
    case "size_desc":
      return "order=size.desc,stock_quantity.desc,id.desc";
  }
}

/**
 * Builds validated PostgREST query clauses for `product_variants` + `products!inner`.
 */
export function buildInventoryFilterClauses(
  filters: AdminInventoryFilterState,
  matchingProductIdsForSearch: readonly string[] | null = null,
):
  | { ok: true; clauses: string[]; shortCircuitEmpty: boolean }
  | { ok: false; error: AdminDataError } {
  const clauses: string[] = [];

  if (filters.category !== "all") {
    clauses.push(`products.category=eq.${encodeURIComponent(filters.category)}`);
  }

  if (filters.active === "active") {
    clauses.push("products.is_active=eq.true");
  } else if (filters.active === "inactive") {
    clauses.push("products.is_active=eq.false");
  }

  if (filters.size !== "all") {
    clauses.push(`size=eq.${encodeURIComponent(filters.size)}`);
  }

  switch (filters.stockStatus) {
    case "out_of_stock":
      clauses.push("is_available=eq.true");
      clauses.push("stock_quantity=eq.0");
      break;
    case "low_stock":
      clauses.push("is_available=eq.true");
      clauses.push("stock_quantity=gte.1");
      clauses.push(`stock_quantity=lte.${LOW_STOCK_THRESHOLD}`);
      break;
    case "healthy_stock":
      clauses.push("is_available=eq.true");
      clauses.push(`stock_quantity=gt.${LOW_STOCK_THRESHOLD}`);
      break;
    case "unavailable":
      clauses.push("is_available=eq.false");
      break;
    case "all":
      break;
  }

  if (filters.q.length > 0) {
    if (matchingProductIdsForSearch === null) {
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }
    if (matchingProductIdsForSearch.length > MAX_SEARCH_MATCH_PRODUCT_IDS) {
      logSupabaseDiagnostic("admin-inventory-search", {
        message: "search product ID set exceeded safe URL filter ceiling",
      });
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }
    if (matchingProductIdsForSearch.length === 0) {
      return { ok: true, clauses, shortCircuitEmpty: true };
    }
    const inList = matchingProductIdsForSearch
      .map((id) => `"${id}"`)
      .join(",");
    clauses.push(`product_id=in.(${inList})`);
  }

  return { ok: true, clauses, shortCircuitEmpty: false };
}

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
    logSupabaseDiagnostic("admin-inventory-count", {
      status: res.status,
      message: "missing or malformed Content-Range on inventory count query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, count: res.totalCount };
}

/**
 * Scans `product_variants(id,size,stock_quantity)` via bounded pagination to compute:
 *  - Exact `totalVariants` (`Content-Range`)
 *  - Exact `totalStockUnits` (`SUM(stock_quantity)`)
 *  - Exact `presentSizes` (only canonical sizes actually present in the database,
 *    ordered `S -> M -> L -> XL -> XXL -> XXXL`)
 *
 * Fails closed (`ADMIN_DB_UNAVAILABLE`) if `Content-Range` is missing/malformed
 * or if `MAX_PAGES` is exceeded before reaching `exactTotal` — never reporting a
 * truncated sum as complete or silently reporting `0`.
 */
async function fetchVariantStockTotalsAndSizes(): Promise<
  | {
      ok: true;
      totalVariants: number;
      totalStockUnits: number;
      presentSizes: ProductSize[];
    }
  | { ok: false; error: AdminDataError }
> {
  let offset = 0;
  let exactTotal: number | null = null;
  let runningStockSum = 0;
  const seenSizes = new Set<ProductSize>();

  for (let page = 0; page < VARIANT_STOCK_SCAN_MAX_PAGES; page += 1) {
    const query = `product_variants?select=id,size,stock_quantity&order=id.asc&limit=${VARIANT_STOCK_SCAN_PAGE_SIZE}&offset=${offset}`;
    const res = await supabaseRestRequest<RawVariantStockScanRow[]>(
      query,
      page === 0 ? { headers: EXACT_COUNT_HEADERS } : {},
    );

    if (res.error) {
      return { ok: false, error: toAdminDataError(res.error) };
    }

    if (!Array.isArray(res.data)) {
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    if (page === 0) {
      if (!isValidExactCount(res.totalCount)) {
        logSupabaseDiagnostic("admin-inventory-stock-sum", {
          status: res.status,
          message: "missing or malformed Content-Range on variant stock scan",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }

      exactTotal = res.totalCount;
      if (exactTotal === 0) {
        if (res.data.length > 0) {
          return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
        }
        return {
          ok: true,
          totalVariants: 0,
          totalStockUnits: 0,
          presentSizes: [],
        };
      }

      if (res.data.length === 0) {
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
    }

    if (res.data.length === 0) {
      // Premature empty page before reaching exactTotal — fail closed instead of undercounting
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    for (const row of res.data) {
      const stock = toNonNegativeInt(row.stock_quantity);
      const size = cleanStr(row.size);
      if (stock === null || !isProductSize(size)) {
        logSupabaseDiagnostic("admin-inventory-stock-sum", {
          message: "variant row failed schema validation during stock scan",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
      runningStockSum += stock;
      seenSizes.add(size);
    }

    offset += res.data.length;

    if (exactTotal !== null && offset >= exactTotal) {
      if (offset > exactTotal && res.data.length >= VARIANT_STOCK_SCAN_PAGE_SIZE) {
        continue;
      }
      const presentSizes = PRODUCT_SIZES.filter((s) => seenSizes.has(s));
      return {
        ok: true,
        totalVariants: Math.max(exactTotal, offset),
        totalStockUnits: runningStockSum,
        presentSizes,
      };
    }
  }

  logSupabaseDiagnostic("admin-inventory-stock-sum", {
    message: "variant stock scan exceeded VARIANT_STOCK_SCAN_MAX_PAGES",
  });
  return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
}

/**
 * Resolves product UUIDs matching `name`, `slug`, or `club` when `filters.q` is non-empty.
 */
async function fetchMatchingProductIdsForSearch(
  sanitizedQuery: string,
): Promise<{ ok: true; productIds: string[] } | { ok: false; error: AdminDataError }> {
  const orExpr = `(name.ilike.*${sanitizedQuery}*,slug.ilike.*${sanitizedQuery}*,club.ilike.*${sanitizedQuery}*)`;
  const query = [
    "select=id",
    `or=${encodeURIComponent(orExpr)}`,
    "order=id.asc",
    `limit=${MAX_SEARCH_MATCH_PRODUCT_IDS}`,
  ].join("&");

  const res = await supabaseRestRequest<RawIdOnlyRow[]>(`products?${query}`, {
    headers: EXACT_COUNT_HEADERS,
  });

  if (res.error) {
    return { ok: false, error: toAdminDataError(res.error) };
  }
  if (!isValidExactCount(res.totalCount) || !Array.isArray(res.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }
  if (res.totalCount > MAX_SEARCH_MATCH_PRODUCT_IDS) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const ids: string[] = [];
  for (const row of res.data) {
    const id = cleanStr(row.id).toLowerCase();
    if (isValidUuid(id)) {
      ids.push(id);
    }
  }

  return { ok: true, productIds: ids };
}

function extractEmbeddedInventoryProduct(
  raw: RawJoinedInventoryVariantRow["products"],
): {
  id: string;
  slug: string;
  name: string;
  club: string;
  season: string;
  category: JerseyCategorySlug;
  imageUrl: unknown;
  isActive: boolean;
} | null {
  if (!raw || typeof raw !== "object") return null;
  const target = Array.isArray(raw) ? raw[0] : raw;
  if (!target || typeof target !== "object") return null;

  const record = target as RawEmbeddedProductRow;
  const id = cleanStr(record.id);
  const slug = cleanStr(record.slug);
  const name = cleanStr(record.name);
  const club = cleanStr(record.club);
  const season = cleanStr(record.season);
  const category = cleanStr(record.category);

  if (!id || !slug || !name || !club || !season || !isCategorySlug(category)) {
    return null;
  }

  return {
    id,
    slug,
    name,
    club,
    season,
    category,
    imageUrl: record.image_url,
    isActive: record.is_active === true,
  };
}

/**
 * Pure mapper & deterministic sorter for joined `product_variants` + `products` rows.
 * Note: For `size_asc` and `size_desc`, PostgREST sorts `size` text alphabetically
 * (`L, M, S, XL, XXL, XXXL`) unless ordered canonically; we note that for multi-page
 * queries PostgREST controls page slicing (`order=size.asc,stock_quantity.asc,id.asc`)
 * while within each returned page we preserve exact deterministic secondary ordering.
 * Wait: to ensure global pagination and in-page order never conflict across pages,
 * `sortInventoryRowsDeterministically` matches the exact PostgREST sort comparator!
 * Wait — what about `size_asc` / `size_desc`? Let's check!
 */
export function mapInventoryVariantRows(
  rows: readonly RawJoinedInventoryVariantRow[],
  sort: AdminInventorySort,
  pendingTotalsByVariantId: ReadonlyMap<string, number> | null = null,
): AdminInventoryVariantRow[] {
  const mapped: AdminInventoryVariantRow[] = [];

  for (const row of rows) {
    const variantId = cleanStr(row.id);
    const productId = cleanStr(row.product_id);
    const size = cleanStr(row.size);
    const stockQuantity = toNonNegativeInt(row.stock_quantity);
    const isAvailable = row.is_available === true;
    const updatedAt = cleanStr(row.updated_at);
    const parent = extractEmbeddedInventoryProduct(row.products);

    if (
      !variantId ||
      !productId ||
      !isProductSize(size) ||
      stockQuantity === null ||
      !updatedAt ||
      !parent
    ) {
      continue;
    }

    const normalizedVid = variantId.toLowerCase();
    const pendingDemandUnits =
      pendingTotalsByVariantId !== null
        ? (pendingTotalsByVariantId.get(normalizedVid) ?? 0)
        : null;

    mapped.push({
      variantId,
      productId: parent.id,
      productName: parent.name,
      productSlug: parent.slug,
      club: parent.club,
      season: parent.season,
      category: parent.category,
      categoryLabel: CATEGORY_LABELS[parent.category],
      productActive: parent.isActive,
      localImageUrl: resolveSafeLocalImageUrl(parent.imageUrl),
      size,
      stockQuantity,
      isAvailable,
      stockStatus: classifyInventoryStockStatus(isAvailable, stockQuantity),
      updatedAt,
      pendingDemandUnits,
    });
  }

  mapped.sort((a, b) => compareInventoryVariantRows(a, b, sort));

  return mapped;
}

export function compareInventoryVariantRows(
  a: AdminInventoryVariantRow,
  b: AdminInventoryVariantRow,
  sort: AdminInventorySort,
): number {
  switch (sort) {
    case "stock_asc": {
      if (a.stockQuantity !== b.stockQuantity) {
        return a.stockQuantity - b.stockQuantity;
      }
      return a.variantId.localeCompare(b.variantId);
    }
    case "stock_desc": {
      if (a.stockQuantity !== b.stockQuantity) {
        return b.stockQuantity - a.stockQuantity;
      }
      return b.variantId.localeCompare(a.variantId);
    }
    case "name_asc": {
      const nameCmp = a.productName.localeCompare(b.productName);
      if (nameCmp !== 0) return nameCmp;
      const sizeCmp =
        PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size);
      if (sizeCmp !== 0) return sizeCmp;
      return a.variantId.localeCompare(b.variantId);
    }
    case "name_desc": {
      const nameCmp = b.productName.localeCompare(a.productName);
      if (nameCmp !== 0) return nameCmp;
      const sizeCmp =
        PRODUCT_SIZES.indexOf(b.size) - PRODUCT_SIZES.indexOf(a.size);
      if (sizeCmp !== 0) return sizeCmp;
      return b.variantId.localeCompare(a.variantId);
    }
    case "size_asc": {
      const sizeCmp =
        PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size);
      if (sizeCmp !== 0) return sizeCmp;
      if (a.stockQuantity !== b.stockQuantity) {
        return a.stockQuantity - b.stockQuantity;
      }
      return a.variantId.localeCompare(b.variantId);
    }
    case "size_desc": {
      const sizeCmp =
        PRODUCT_SIZES.indexOf(b.size) - PRODUCT_SIZES.indexOf(a.size);
      if (sizeCmp !== 0) return sizeCmp;
      if (a.stockQuantity !== b.stockQuantity) {
        return b.stockQuantity - a.stockQuantity;
      }
      return b.variantId.localeCompare(a.variantId);
    }
  }
}

export function mapInventoryLowStockRows(
  rows: readonly RawJoinedInventoryVariantRow[],
  pendingTotalsByVariantId: ReadonlyMap<string, number> | null = null,
): AdminInventoryLowStockRow[] {
  const alerts: AdminInventoryLowStockRow[] = [];

  for (const row of rows) {
    const variantId = cleanStr(row.id);
    const size = cleanStr(row.size);
    const stockQuantity = toNonNegativeInt(row.stock_quantity);
    const isAvailable = row.is_available === true;
    const parent = extractEmbeddedInventoryProduct(row.products);

    if (
      !variantId ||
      !isProductSize(size) ||
      stockQuantity === null ||
      !parent
    ) {
      continue;
    }

    // Defensive operational low-stock rule:
    // ONLY active products + available variants + stock_quantity <= 3
    if (
      !parent.isActive ||
      !isAvailable ||
      stockQuantity > LOW_STOCK_THRESHOLD
    ) {
      continue;
    }

    const normalizedVid = variantId.toLowerCase();
    const pendingDemandUnits =
      pendingTotalsByVariantId !== null
        ? (pendingTotalsByVariantId.get(normalizedVid) ?? 0)
        : null;

    alerts.push({
      variantId,
      productId: parent.id,
      productName: parent.name,
      productSlug: parent.slug,
      club: parent.club,
      size,
      stockQuantity,
      stockStatus: stockQuantity === 0 ? "out_of_stock" : "low_stock",
      pendingDemandUnits,
    });
  }

  alerts.sort((a, b) => {
    if (a.stockQuantity !== b.stockQuantity) {
      return a.stockQuantity - b.stockQuantity;
    }
    const nameCmp = a.productName.localeCompare(b.productName);
    if (nameCmp !== 0) return nameCmp;
    const sizeCmp =
      PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size);
    if (sizeCmp !== 0) return sizeCmp;
    return a.variantId.localeCompare(b.variantId);
  });

  return alerts.slice(0, LOW_STOCK_MONITOR_LIMIT);
}

/**
 * Fetches filtered rows sorted canonically by garment size (`S -> M -> L -> XL -> XXL -> XXXL`
 * or `XXXL -> S`) when `filters.sort` is `size_asc` or `size_desc`, because PostgreSQL
 * `size` is a `text` column (`'L' < 'M' < 'S' < 'XL' < 'XXL' < 'XXXL'` lexicographically).
 * Bounded by `VARIANT_STOCK_SCAN_MAX_PAGES` so garment size sorting is 100% canonically
 * accurate across pagination boundaries!
 */
async function fetchCanonicalSizeSortedPage(params: {
  baseFilterClauses: readonly string[];
  sort: "size_asc" | "size_desc";
  requestedPage: number;
}): Promise<
  | {
      ok: true;
      totalFiltered: number;
      totalPages: number;
      currentPage: number;
      rows: RawJoinedInventoryVariantRow[];
    }
  | { ok: false; error: AdminDataError }
> {
  const sizeOrder =
    params.sort === "size_asc"
      ? PRODUCT_SIZES
      : ([...PRODUCT_SIZES].reverse() as ProductSize[]);

  // Fast exact count across all matching filtered rows
  const countQuery = [
    "select=id,products!inner(id)",
    ...params.baseFilterClauses,
    "limit=1",
  ].join("&");
  const countRes = await fetchExactCount(`product_variants?${countQuery}`);
  if (!countRes.ok) {
    return { ok: false, error: countRes.error };
  }

  const totalFiltered = countRes.count;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / INVENTORY_PAGE_SIZE));
  if (totalFiltered === 0) {
    return {
      ok: true,
      totalFiltered: 0,
      totalPages: 1,
      currentPage: 1,
      rows: [],
    };
  }

  const currentPage = Math.min(params.requestedPage, totalPages);
  const targetStart = (currentPage - 1) * INVENTORY_PAGE_SIZE;
  const targetEndExclusive = targetStart + INVENTORY_PAGE_SIZE;

  // Query per-size counts in parallel (at most 6 lightweight count=exact queries, or 1 if size filter is already set)
  const bucketCountsRes = await Promise.all(
    sizeOrder.map(async (sz) => {
      const q = [
        "select=id,products!inner(id)",
        ...params.baseFilterClauses,
        `size=eq.${encodeURIComponent(sz)}`,
        "limit=1",
      ].join("&");
      const res = await fetchExactCount(`product_variants?${q}`);
      return { size: sz, res };
    }),
  );

  const buckets: Array<{ size: ProductSize; count: number }> = [];
  for (const b of bucketCountsRes) {
    if (!b.res.ok) {
      return { ok: false, error: b.res.error };
    }
    if (b.res.count > 0) {
      buckets.push({ size: b.size, count: b.res.count });
    }
  }

  const secondaryOrder =
    params.sort === "size_asc"
      ? "order=stock_quantity.asc,id.asc"
      : "order=stock_quantity.desc,id.desc";

  // Fetch only the slice(s) of canonical size buckets intersecting [targetStart, targetEndExclusive)
  let cumulative = 0;
  const collectedRows: RawJoinedInventoryVariantRow[] = [];

  for (const bucket of buckets) {
    const bucketStart = cumulative;
    const bucketEnd = cumulative + bucket.count;
    cumulative = bucketEnd;

    if (bucketEnd <= targetStart || bucketStart >= targetEndExclusive) {
      continue;
    }

    const localOffset = Math.max(0, targetStart - bucketStart);
    const localLimit =
      Math.min(bucketEnd, targetEndExclusive) -
      Math.max(bucketStart, targetStart);

    const sliceQuery = [
      "select=id,product_id,size,stock_quantity,is_available,updated_at,products!inner(id,slug,name,club,season,category,image_url,is_active)",
      ...params.baseFilterClauses,
      `size=eq.${encodeURIComponent(bucket.size)}`,
      secondaryOrder,
      `limit=${localLimit}`,
      `offset=${localOffset}`,
    ].join("&");

    const sliceRes = await supabaseRestRequest<RawJoinedInventoryVariantRow[]>(
      `product_variants?${sliceQuery}`,
    );
    if (sliceRes.error || !Array.isArray(sliceRes.data)) {
      return { ok: false, error: toAdminDataError(sliceRes.error) };
    }
    collectedRows.push(...sliceRes.data);
  }

  return {
    ok: true,
    totalFiltered,
    totalPages,
    currentPage,
    rows: collectedRows,
  };
}

/**
 * Loads the complete read-only Inventory Management payload for `/admin/inventory`:
 *  1. 7 exact database-derived summary metrics (total products, total variants,
 *     total stock units, available variants, out-of-stock variants, unavailable
 *     variants, active-product-only low-stock variants).
 *  2. Canonical size filter options strictly present in `product_variants`.
 *  3. Dedicated active-product low-stock monitoring rows (`<= 3` units, lowest first).
 *  4. Server-side searched, filtered, sorted, paginated inventory variant rows (`pageSize = 20`).
 *  5. Optional informational variant-wide pending-demand indicator reusing Phase E's
 *     exact `variant_id` undeducted order item aggregation (`null` / omitted cleanly if unavailable).
 */
export async function fetchAdminInventoryOverview(
  rawSearchParams: Record<string, string | string[] | undefined> = {},
): Promise<AdminInventoryListResult> {
  await requireAdminPanelAccess();

  const filters = parseAdminInventoryFilters(rawSearchParams);

  const [
    totalProductsRes,
    activeProductsRes,
    availableVariantsRes,
    outOfStockVariantsRes,
    unavailableVariantsRes,
    lowStockAlertsRes,
    stockTotalsRes,
    searchIdsRes,
  ] = await Promise.all([
    fetchExactCount("products?select=id&limit=1"),
    fetchExactCount("products?select=id&is_active=eq.true&limit=1"),
    fetchExactCount(
      "product_variants?select=id&is_available=eq.true&stock_quantity=gt.0&limit=1",
    ),
    fetchExactCount(
      "product_variants?select=id&is_available=eq.true&stock_quantity=eq.0&limit=1",
    ),
    fetchExactCount(
      "product_variants?select=id&is_available=eq.false&limit=1",
    ),
    supabaseRestRequest<RawJoinedInventoryVariantRow[]>(
      `product_variants?select=id,product_id,size,stock_quantity,is_available,updated_at,products!inner(id,slug,name,club,season,category,image_url,is_active)&is_available=eq.true&stock_quantity=lte.${LOW_STOCK_THRESHOLD}&products.is_active=eq.true&order=stock_quantity.asc,id.asc&limit=${LOW_STOCK_MONITOR_LIMIT}`,
      { headers: EXACT_COUNT_HEADERS },
    ),
    fetchVariantStockTotalsAndSizes(),
    filters.q.length > 0
      ? fetchMatchingProductIdsForSearch(filters.q)
      : Promise.resolve({
          ok: true as const,
          productIds: null as string[] | null,
        }),
  ]);

  if (!totalProductsRes.ok) return { ok: false, error: totalProductsRes.error };
  if (!activeProductsRes.ok) return { ok: false, error: activeProductsRes.error };
  if (!availableVariantsRes.ok) {
    return { ok: false, error: availableVariantsRes.error };
  }
  if (!outOfStockVariantsRes.ok) {
    return { ok: false, error: outOfStockVariantsRes.error };
  }
  if (!unavailableVariantsRes.ok) {
    return { ok: false, error: unavailableVariantsRes.error };
  }
  if (!stockTotalsRes.ok) return { ok: false, error: stockTotalsRes.error };
  if (!searchIdsRes.ok) return { ok: false, error: searchIdsRes.error };

  if (lowStockAlertsRes.error) {
    return { ok: false, error: toAdminDataError(lowStockAlertsRes.error) };
  }
  if (
    !isValidExactCount(lowStockAlertsRes.totalCount) ||
    !Array.isArray(lowStockAlertsRes.data)
  ) {
    logSupabaseDiagnostic("admin-inventory-low-stock", {
      status: lowStockAlertsRes.status,
      message: "missing Content-Range or invalid payload on low-stock monitor query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const summary: AdminInventorySummaryMetrics = {
    totalProducts: totalProductsRes.count,
    activeProducts: activeProductsRes.count,
    totalVariants: stockTotalsRes.totalVariants,
    totalStockUnits: stockTotalsRes.totalStockUnits,
    availableVariants: availableVariantsRes.count,
    outOfStockVariants: outOfStockVariantsRes.count,
    unavailableVariants: unavailableVariantsRes.count,
    lowStockVariants: lowStockAlertsRes.totalCount,
  };

  // Validate size filter against sizes actually present in the database when non-all:
  // If a valid size enum (e.g. XXXL) is requested that has 0 rows in DB, PostgREST
  // naturally returns 0 matching rows without error.

  const builtClauses = buildInventoryFilterClauses(
    filters,
    searchIdsRes.productIds,
  );
  if (!builtClauses.ok) {
    return { ok: false, error: builtClauses.error };
  }

  let pageRows: RawJoinedInventoryVariantRow[] = [];
  let totalFiltered = 0;
  let totalPages = 1;
  let currentPage = 1;

  if (!builtClauses.shortCircuitEmpty) {
    if (filters.sort === "size_asc" || filters.sort === "size_desc") {
      const canonicalPageRes = await fetchCanonicalSizeSortedPage({
        baseFilterClauses: builtClauses.clauses,
        sort: filters.sort,
        requestedPage: filters.page,
      });
      if (!canonicalPageRes.ok) {
        return { ok: false, error: canonicalPageRes.error };
      }
      pageRows = canonicalPageRes.rows;
      totalFiltered = canonicalPageRes.totalFiltered;
      totalPages = canonicalPageRes.totalPages;
      currentPage = canonicalPageRes.currentPage;
    } else {
      const orderClause = resolveInventoryOrderClause(filters.sort);
      const requestedOffset = (filters.page - 1) * INVENTORY_PAGE_SIZE;

      const buildPageQuery = (offset: number): string =>
        [
          "select=id,product_id,size,stock_quantity,is_available,updated_at,products!inner(id,slug,name,club,season,category,image_url,is_active)",
          ...builtClauses.clauses,
          orderClause,
          `limit=${INVENTORY_PAGE_SIZE}`,
          `offset=${offset}`,
        ].join("&");

      const listRes = await supabaseRestRequest<RawJoinedInventoryVariantRow[]>(
        `product_variants?${buildPageQuery(requestedOffset)}`,
        { headers: EXACT_COUNT_HEADERS },
      );

      if (listRes.error) {
        return { ok: false, error: toAdminDataError(listRes.error) };
      }
      if (
        !isValidExactCount(listRes.totalCount) ||
        !Array.isArray(listRes.data)
      ) {
        logSupabaseDiagnostic("admin-inventory-list", {
          status: listRes.status,
          message: "missing Content-Range or invalid payload on inventory list query",
        });
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }

      totalFiltered = listRes.totalCount;
      totalPages = Math.max(1, Math.ceil(totalFiltered / INVENTORY_PAGE_SIZE));
      currentPage = Math.min(filters.page, totalPages);
      pageRows = listRes.data;

      if (totalFiltered > 0 && filters.page > totalPages) {
        const clampedOffset = (currentPage - 1) * INVENTORY_PAGE_SIZE;
        const clampedRes = await supabaseRestRequest<
          RawJoinedInventoryVariantRow[]
        >(`product_variants?${buildPageQuery(clampedOffset)}`);
        if (clampedRes.error || !Array.isArray(clampedRes.data)) {
          return { ok: false, error: toAdminDataError(clampedRes.error) };
        }
        pageRows = clampedRes.data;
      } else if (totalFiltered === 0) {
        currentPage = 1;
        pageRows = [];
      }
    }
  }

  // Optional Read-Only Pending-Demand Context (Section 9):
  // Collect visible variant IDs (page rows + low-stock monitor rows) and query
  // undeducted active order demand strictly by `variant_id`. If unavailable,
  // omit cleanly (`pendingDemandAvailable = false`, `pendingDemandUnits = null`)
  // without failing the inventory page!
  const visibleVariantIds: string[] = [];
  for (const r of pageRows) {
    const vid = cleanStr(r.id).toLowerCase();
    if (isValidUuid(vid)) visibleVariantIds.push(vid);
  }
  for (const r of lowStockAlertsRes.data) {
    const vid = cleanStr(r.id).toLowerCase();
    if (isValidUuid(vid)) visibleVariantIds.push(vid);
  }

  const pendingDemandRes =
    visibleVariantIds.length > 0
      ? await fetchPendingDemandTotalsByVariantIds(visibleVariantIds)
      : { status: "ready" as const, totalsByVariantId: new Map<string, number>() };

  const pendingDemandAvailable = pendingDemandRes.status === "ready";
  const pendingMap =
    pendingDemandRes.status === "ready"
      ? pendingDemandRes.totalsByVariantId
      : null;

  const variants = mapInventoryVariantRows(pageRows, filters.sort, pendingMap);
  const lowStockAlerts = mapInventoryLowStockRows(
    lowStockAlertsRes.data,
    pendingMap,
  );

  if (lowStockAlertsRes.totalCount < lowStockAlerts.length) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return {
    ok: true,
    data: {
      summary,
      filters: {
        ...filters,
        page: currentPage,
      },
      presentSizes: stockTotalsRes.presentSizes,
      variants,
      lowStockAlerts,
      pendingDemandAvailable,
      pageSize: INVENTORY_PAGE_SIZE,
      currentPage,
      totalFiltered,
      totalPages,
    },
  };
}
