import "server-only";

import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug } from "@/lib/concepts";
import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import {
  logSupabaseDiagnostic,
  SUPABASE_ERROR_NOT_CONFIGURED,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import { CATEGORY_LABELS, JERSEY_CATEGORIES } from "@/types/catalogue";
import type {
  AdminDataError,
  AdminProductActiveFilter,
  AdminProductAvailabilityFilter,
  AdminProductDetail,
  AdminProductDetailResult,
  AdminProductListItem,
  AdminProductsFilterState,
  AdminProductsListResult,
  AdminProductSort,
  AdminProductsSummaryCounts,
  AdminProductStockSummary,
  AdminProductVariantDetail,
  AdminProductVariantState,
} from "@/types/admin";

/**
 * PHASE D — Read-Only Admin Product Management Service.
 * ---------------------------------------------------------------------------
 * Security & Data Rules:
 * - Strictly SELECT-only (`GET`) via `supabaseRestRequest<T>()` (`cache: "no-store"`).
 * - Zero INSERT, UPDATE, DELETE, or RPC calls.
 * - Reads both `is_active = true` and `is_active = false` products via `service_role`
 *   SELECT privileges.
 * - Uses exact PostgREST `Prefer: count=exact` (`Content-Range`) counts; missing
 *   or malformed counts fail closed (`ADMIN_DB_UNAVAILABLE`) and are never
 *   coerced to `0`.
 * - Clearly distinguishes zero stock (`is_available = true AND stock_quantity = 0`)
 *   from an unavailable variant (`is_available = false`).
 * - Verifies local `/images/...` paths on disk and rejects unsafe/remote paths.
 */

export const PRODUCTS_PAGE_SIZE = 20;
export const MAX_PRODUCTS_PAGE = 5_000;
export const MAX_PRICE_FILTER_BDT = 1_000_000;
export const SELLABLE_VARIANT_SCAN_PAGE_SIZE = 1_000;
export const SELLABLE_VARIANT_SCAN_MAX_PAGES = 20;
export const MAX_AVAILABILITY_FILTER_PRODUCT_IDS = 500;

const EXACT_COUNT_HEADERS = {
  Prefer: "count=exact",
} as const;

export const VALID_PRODUCT_SORTS: readonly AdminProductSort[] = [
  "newest",
  "oldest",
  "name_asc",
  "name_desc",
  "price_asc",
  "price_desc",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RawIdOnlyRow = { id: unknown };

type RawEmbeddedVariantRow = {
  id?: unknown;
  size?: unknown;
  stock_quantity?: unknown;
  is_available?: unknown;
};

type RawProductListRow = {
  id: unknown;
  slug: unknown;
  name: unknown;
  club: unknown;
  country: unknown;
  season: unknown;
  category: unknown;
  price_bdt: unknown;
  badge: unknown;
  image_url: unknown;
  is_featured: unknown;
  is_new_arrival: unknown;
  is_active: unknown;
  created_at: unknown;
  updated_at: unknown;
  product_variants?: readonly RawEmbeddedVariantRow[] | null;
};

type RawProductDetailRow = {
  id: unknown;
  slug: unknown;
  name: unknown;
  club: unknown;
  country: unknown;
  season: unknown;
  category: unknown;
  description: unknown;
  price_bdt: unknown;
  badge: unknown;
  image_url: unknown;
  is_featured: unknown;
  is_new_arrival: unknown;
  is_active: unknown;
  created_at: unknown;
  updated_at: unknown;
};

type RawVariantDetailRow = {
  id: unknown;
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
  updated_at: unknown;
};

type RawSellableProductIdRow = {
  product_id: unknown;
};

function cleanStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

function isCategorySlug(value: string): value is JerseyCategorySlug {
  return (JERSEY_CATEGORIES as readonly string[]).includes(value);
}

function isProductSize(value: string): value is ProductSize {
  return (PRODUCT_SIZES as readonly string[]).includes(value);
}

function isProductSort(value: string): value is AdminProductSort {
  return (VALID_PRODUCT_SORTS as readonly string[]).includes(value);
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
 * Sanitizes product search input so PostgREST filter trees (`or=(...)`) and
 * SQL `ILIKE` wildcards (`%`, `_`, `*`) can never be injected.
 */
export function sanitizeProductSearchTerm(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    // Allow letters, digits, spaces, hyphens, slashes (e.g. "2025/26"), periods, apostrophes, plus.
    // Strips `,`, `(`, `)`, `*`, `%`, `_`, `\`, `"`, `:`, `;`, `&`, `=`.
    .replace(/[^A-Za-z0-9 .'/+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function parsePriceFilterBound(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 0 ||
    parsed > MAX_PRICE_FILTER_BDT
  ) {
    return null;
  }
  return parsed;
}

/**
 * Parses and normalizes raw Next.js `searchParams` for `/admin/products`.
 */
export function parseAdminProductsFilters(
  rawParams: Record<string, string | string[] | undefined> = {},
): AdminProductsFilterState {
  const q = sanitizeProductSearchTerm(firstParam(rawParams.q));

  const rawCategory = firstParam(rawParams.category).trim().toLowerCase();
  const category: JerseyCategorySlug | "all" = isCategorySlug(rawCategory)
    ? rawCategory
    : "all";

  const rawActive = firstParam(rawParams.active).trim().toLowerCase();
  const active: AdminProductActiveFilter =
    rawActive === "active" || rawActive === "inactive" ? rawActive : "all";

  const rawAvailability = firstParam(rawParams.availability)
    .trim()
    .toLowerCase();
  const availability: AdminProductAvailabilityFilter =
    rawAvailability === "available" || rawAvailability === "unavailable"
      ? rawAvailability
      : "all";

  let minPrice = parsePriceFilterBound(firstParam(rawParams.minPrice));
  let maxPrice = parsePriceFilterBound(firstParam(rawParams.maxPrice));
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    const tmp = minPrice;
    minPrice = maxPrice;
    maxPrice = tmp;
  }

  const rawSort = firstParam(rawParams.sort).trim().toLowerCase();
  const sort: AdminProductSort = isProductSort(rawSort) ? rawSort : "newest";

  const rawPage = firstParam(rawParams.page).trim();
  let page = 1;
  if (/^\d+$/.test(rawPage)) {
    const parsed = Number(rawPage);
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      page = Math.min(parsed, MAX_PRODUCTS_PAGE);
    }
  }

  return {
    q,
    category,
    active,
    availability,
    minPrice,
    maxPrice,
    sort,
    page,
  };
}

export function resolveProductOrderClause(sort: AdminProductSort): string {
  switch (sort) {
    case "newest":
      return "order=created_at.desc,id.desc";
    case "oldest":
      return "order=created_at.asc,id.asc";
    case "name_asc":
      return "order=name.asc,id.asc";
    case "name_desc":
      return "order=name.desc,id.desc";
    case "price_asc":
      return "order=price_bdt.asc,id.asc";
    case "price_desc":
      return "order=price_bdt.desc,id.desc";
  }
}

export function buildProductsFilterClauses(
  filters: AdminProductsFilterState,
  sellableProductIdsForAvailability: readonly string[] | null = null,
): { ok: true; clauses: string[]; shortCircuitEmpty: boolean } | { ok: false; error: AdminDataError } {
  const clauses: string[] = [];

  if (filters.category !== "all") {
    clauses.push(`category=eq.${encodeURIComponent(filters.category)}`);
  }

  if (filters.active === "active") {
    clauses.push("is_active=eq.true");
  } else if (filters.active === "inactive") {
    clauses.push("is_active=eq.false");
  }

  if (filters.minPrice !== null) {
    clauses.push(`price_bdt=gte.${filters.minPrice}`);
  }

  if (filters.maxPrice !== null) {
    clauses.push(`price_bdt=lte.${filters.maxPrice}`);
  }

  if (filters.q.length > 0) {
    const term = filters.q;
    const orExpr = `(name.ilike.*${term}*,slug.ilike.*${term}*,club.ilike.*${term}*)`;
    clauses.push(`or=${encodeURIComponent(orExpr)}`);
  }

  if (filters.availability !== "all") {
    if (sellableProductIdsForAvailability === null) {
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    if (
      sellableProductIdsForAvailability.length >
      MAX_AVAILABILITY_FILTER_PRODUCT_IDS
    ) {
      logSupabaseDiagnostic("admin-products-availability", {
        message: "sellable product ID set exceeded safe URL filter ceiling",
      });
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    if (filters.availability === "available") {
      if (sellableProductIdsForAvailability.length === 0) {
        return { ok: true, clauses, shortCircuitEmpty: true };
      }
      const inList = sellableProductIdsForAvailability
        .map((id) => `"${id}"`)
        .join(",");
      clauses.push(`id=in.(${inList})`);
    } else if (filters.availability === "unavailable") {
      if (sellableProductIdsForAvailability.length > 0) {
        const notInList = sellableProductIdsForAvailability
          .map((id) => `"${id}"`)
          .join(",");
        clauses.push(`id=not.in.(${notInList})`);
      }
    }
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
    logSupabaseDiagnostic("admin-products-count", {
      status: res.status,
      message: "missing or malformed Content-Range on admin products count query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, count: res.totalCount };
}

/**
 * Collects distinct `product_id` UUIDs that currently have at least one
 * sellable variant (`is_available = true AND stock_quantity > 0`).
 * Used only when `filters.availability !== "all"`.
 */
async function fetchSellableProductIds(): Promise<
  { ok: true; productIds: string[] } | { ok: false; error: AdminDataError }
> {
  const seen = new Set<string>();
  let offset = 0;
  let exactTotal: number | null = null;

  for (let page = 0; page < SELLABLE_VARIANT_SCAN_MAX_PAGES; page += 1) {
    const query = `product_variants?select=product_id&is_available=eq.true&stock_quantity=gt.0&order=id.asc&limit=${SELLABLE_VARIANT_SCAN_PAGE_SIZE}&offset=${offset}`;
    const res = await supabaseRestRequest<RawSellableProductIdRow[]>(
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
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
      exactTotal = res.totalCount;
      if (exactTotal === 0) {
        return { ok: true, productIds: [] };
      }
      if (res.data.length === 0) {
        return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
      }
    }

    if (res.data.length === 0) {
      return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
    }

    for (const row of res.data) {
      const pid = cleanStr(row.product_id).toLowerCase();
      if (isValidUuid(pid)) {
        seen.add(pid);
      }
    }

    offset += res.data.length;

    if (exactTotal !== null && offset >= exactTotal) {
      return {
        ok: true,
        productIds: Array.from(seen).sort(),
      };
    }
  }

  return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function classifyAdminVariantState(
  isAvailable: boolean,
  stockQuantity: number,
): AdminProductVariantState {
  if (!isAvailable) return "unavailable";
  if (stockQuantity === 0) return "out_of_stock";
  return "available_in_stock";
}

export function mapAdminProductListRows(
  rows: readonly RawProductListRow[],
  sort: AdminProductSort,
): AdminProductListItem[] {
  const mapped: AdminProductListItem[] = [];

  for (const row of rows) {
    const id = cleanStr(row.id);
    const slug = cleanStr(row.slug);
    const name = cleanStr(row.name);
    const club = cleanStr(row.club);
    const countryRaw = cleanStr(row.country);
    const season = cleanStr(row.season);
    const category = cleanStr(row.category);
    const priceBDT = toNonNegativeInt(row.price_bdt);
    const badgeRaw = cleanStr(row.badge);
    const storedImageRaw = cleanStr(row.image_url);
    const createdAt = cleanStr(row.created_at);
    const updatedAt = cleanStr(row.updated_at);

    if (
      !id ||
      !slug ||
      !name ||
      !club ||
      !season ||
      !isCategorySlug(category) ||
      priceBDT === null ||
      !createdAt ||
      !updatedAt
    ) {
      continue;
    }

    let variantCount = 0;
    let availableSizeCount = 0;
    let totalStock = 0;

    if (Array.isArray(row.product_variants)) {
      for (const v of row.product_variants) {
        const size = cleanStr(v?.size);
        const stock = toNonNegativeInt(v?.stock_quantity);
        if (!isProductSize(size) || stock === null) continue;

        variantCount += 1;
        totalStock += stock;
        if (v?.is_available === true && stock > 0) {
          availableSizeCount += 1;
        }
      }
    }

    mapped.push({
      id,
      slug,
      name,
      club,
      country: countryRaw.length > 0 ? countryRaw : null,
      season,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      priceBDT,
      badge: badgeRaw.length > 0 ? badgeRaw : null,
      storedImageUrl: storedImageRaw.length > 0 ? storedImageRaw : null,
      localImageUrl: resolveSafeLocalImageUrl(row.image_url),
      isFeatured: row.is_featured === true,
      isNewArrival: row.is_new_arrival === true,
      isActive: row.is_active === true,
      createdAt,
      updatedAt,
      variantCount,
      availableSizeCount,
      totalStock,
    });
  }

  // Deterministic secondary sort by `id` matching PostgREST `order=...`
  mapped.sort((a, b) => {
    switch (sort) {
      case "newest": {
        const diff =
          parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      }
      case "oldest": {
        const diff =
          parseTimestampMs(a.createdAt) - parseTimestampMs(b.createdAt);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      }
      case "name_asc": {
        const diff = a.name.localeCompare(b.name);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      }
      case "name_desc": {
        const diff = b.name.localeCompare(a.name);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      }
      case "price_asc": {
        const diff = a.priceBDT - b.priceBDT;
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      }
      case "price_desc": {
        const diff = b.priceBDT - a.priceBDT;
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      }
    }
  });

  return mapped;
}

/**
 * Fetches exact product/variant summary counts plus filtered, sorted, paginated
 * products (`PRODUCTS_PAGE_SIZE = 20`) for `/admin/products`.
 */
export async function fetchAdminProductsList(
  rawSearchParams: Record<string, string | string[] | undefined> = {},
): Promise<AdminProductsListResult> {
  await requireAdminPanelAccess();

  const filters = parseAdminProductsFilters(rawSearchParams);

  const [
    totalProductsRes,
    activeProductsRes,
    inactiveProductsRes,
    totalVariantsRes,
    availableVariantsRes,
    outOfStockVariantsRes,
    sellableIdsRes,
  ] = await Promise.all([
    fetchExactCount("products?select=id&limit=1"),
    fetchExactCount("products?select=id&is_active=eq.true&limit=1"),
    fetchExactCount("products?select=id&is_active=eq.false&limit=1"),
    fetchExactCount("product_variants?select=id&limit=1"),
    fetchExactCount(
      "product_variants?select=id&is_available=eq.true&stock_quantity=gt.0&limit=1",
    ),
    fetchExactCount(
      "product_variants?select=id&is_available=eq.true&stock_quantity=eq.0&limit=1",
    ),
    filters.availability !== "all"
      ? fetchSellableProductIds()
      : Promise.resolve({ ok: true as const, productIds: null as string[] | null }),
  ]);

  if (!totalProductsRes.ok) return { ok: false, error: totalProductsRes.error };
  if (!activeProductsRes.ok) return { ok: false, error: activeProductsRes.error };
  if (!inactiveProductsRes.ok) return { ok: false, error: inactiveProductsRes.error };
  if (!totalVariantsRes.ok) return { ok: false, error: totalVariantsRes.error };
  if (!availableVariantsRes.ok) return { ok: false, error: availableVariantsRes.error };
  if (!outOfStockVariantsRes.ok) return { ok: false, error: outOfStockVariantsRes.error };
  if (!sellableIdsRes.ok) return { ok: false, error: sellableIdsRes.error };

  const summary: AdminProductsSummaryCounts = {
    totalProducts: totalProductsRes.count,
    activeProducts: activeProductsRes.count,
    inactiveProducts: inactiveProductsRes.count,
    totalVariants: totalVariantsRes.count,
    availableVariants: availableVariantsRes.count,
    outOfStockVariants: outOfStockVariantsRes.count,
  };

  const builtClauses = buildProductsFilterClauses(
    filters,
    sellableIdsRes.productIds,
  );
  if (!builtClauses.ok) {
    return { ok: false, error: builtClauses.error };
  }

  if (builtClauses.shortCircuitEmpty) {
    return {
      ok: true,
      data: {
        summary,
        filters: { ...filters, page: 1 },
        products: [],
        pageSize: PRODUCTS_PAGE_SIZE,
        currentPage: 1,
        totalFiltered: 0,
        totalPages: 1,
      },
    };
  }

  const orderClause = resolveProductOrderClause(filters.sort);
  const requestedOffset = (filters.page - 1) * PRODUCTS_PAGE_SIZE;

  const buildPageQuery = (offset: number): string =>
    [
      "select=id,slug,name,club,country,season,category,price_bdt,badge,image_url,is_featured,is_new_arrival,is_active,created_at,updated_at,product_variants(id,size,stock_quantity,is_available)",
      ...builtClauses.clauses,
      orderClause,
      `limit=${PRODUCTS_PAGE_SIZE}`,
      `offset=${offset}`,
    ].join("&");

  const listRes = await supabaseRestRequest<RawProductListRow[]>(
    `products?${buildPageQuery(requestedOffset)}`,
    { headers: EXACT_COUNT_HEADERS },
  );

  if (listRes.error) {
    return { ok: false, error: toAdminDataError(listRes.error) };
  }

  if (!isValidExactCount(listRes.totalCount) || !Array.isArray(listRes.data)) {
    logSupabaseDiagnostic("admin-products-list", {
      status: listRes.status,
      message: "missing Content-Range or invalid payload on products list query",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const totalFiltered = listRes.totalCount;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PRODUCTS_PAGE_SIZE));
  let currentPage = Math.min(filters.page, totalPages);
  let rows = listRes.data;

  if (totalFiltered > 0 && filters.page > totalPages) {
    const clampedOffset = (currentPage - 1) * PRODUCTS_PAGE_SIZE;
    const clampedRes = await supabaseRestRequest<RawProductListRow[]>(
      `products?${buildPageQuery(clampedOffset)}`,
    );
    if (clampedRes.error || !Array.isArray(clampedRes.data)) {
      return { ok: false, error: toAdminDataError(clampedRes.error) };
    }
    rows = clampedRes.data;
  } else if (totalFiltered === 0) {
    currentPage = 1;
    rows = [];
  }

  return {
    ok: true,
    data: {
      summary,
      filters: {
        ...filters,
        page: currentPage,
      },
      products: mapAdminProductListRows(rows, filters.sort),
      pageSize: PRODUCTS_PAGE_SIZE,
      currentPage,
      totalFiltered,
      totalPages,
    },
  };
}

/**
 * Pure helper computing canonical S→XXXL variant detail list + stock summary
 * while strictly distinguishing zero stock (`is_available = true, stock = 0`)
 * from an unavailable variant (`is_available = false`).
 */
export function summarizeProductVariants(
  productId: string,
  rawVariants: readonly RawVariantDetailRow[],
): {
  variants: AdminProductVariantDetail[];
  unconfiguredSizes: ProductSize[];
  stockSummary: AdminProductStockSummary;
} {
  const variants: AdminProductVariantDetail[] = [];

  for (const row of rawVariants) {
    const id = cleanStr(row.id);
    const rowProductId = cleanStr(row.product_id);
    const size = cleanStr(row.size);
    const stockQuantity = toNonNegativeInt(row.stock_quantity);
    const isAvailable = row.is_available === true;
    const updatedAt = cleanStr(row.updated_at);

    if (
      !id ||
      rowProductId.toLowerCase() !== productId.toLowerCase() ||
      !isProductSize(size) ||
      stockQuantity === null ||
      !updatedAt
    ) {
      continue;
    }

    variants.push({
      id,
      productId: rowProductId,
      size,
      stockQuantity,
      isAvailable,
      state: classifyAdminVariantState(isAvailable, stockQuantity),
      updatedAt,
    });
  }

  // Canonical S → M → L → XL → XXL → XXXL ordering
  variants.sort(
    (a, b) => PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size),
  );

  const configuredSet = new Set(variants.map((v) => v.size));
  const unconfiguredSizes = PRODUCT_SIZES.filter(
    (size) => !configuredSet.has(size),
  );

  let totalStock = 0;
  let sellableStock = 0;
  let availableVariants = 0;
  let outOfStockVariants = 0;
  let unavailableVariants = 0;

  for (const v of variants) {
    totalStock += v.stockQuantity;
    if (v.isAvailable) {
      sellableStock += v.stockQuantity;
      if (v.stockQuantity > 0) {
        availableVariants += 1;
      } else {
        outOfStockVariants += 1;
      }
    } else {
      unavailableVariants += 1;
    }
  }

  return {
    variants,
    unconfiguredSizes,
    stockSummary: {
      totalConfiguredVariants: variants.length,
      totalStock,
      sellableStock,
      availableVariants,
      outOfStockVariants,
      unavailableVariants,
    },
  };
}

/**
 * Loads a single product (active or inactive) and its size variants by UUID.
 */
export async function fetchAdminProductDetail(
  rawProductId: string,
): Promise<AdminProductDetailResult> {
  await requireAdminPanelAccess();

  const candidateId = rawProductId.trim().toLowerCase();
  if (!isValidUuid(candidateId)) {
    return { ok: true, found: false };
  }

  const [productRes, variantsRes] = await Promise.all([
    supabaseRestRequest<RawProductDetailRow[]>(
      `products?id=eq.${encodeURIComponent(candidateId)}&select=id,slug,name,club,country,season,category,description,price_bdt,badge,image_url,is_featured,is_new_arrival,is_active,created_at,updated_at&limit=1`,
    ),
    supabaseRestRequest<RawVariantDetailRow[]>(
      `product_variants?product_id=eq.${encodeURIComponent(candidateId)}&select=id,product_id,size,stock_quantity,is_available,updated_at&order=id.asc&limit=20`,
    ),
  ]);

  if (productRes.error) {
    return { ok: false, error: toAdminDataError(productRes.error) };
  }
  if (variantsRes.error) {
    return { ok: false, error: toAdminDataError(variantsRes.error) };
  }

  if (!Array.isArray(productRes.data) || productRes.data.length === 0) {
    return { ok: true, found: false };
  }
  if (!Array.isArray(variantsRes.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const row = productRes.data[0];
  const id = cleanStr(row.id);
  const slug = cleanStr(row.slug);
  const name = cleanStr(row.name);
  const club = cleanStr(row.club);
  const countryRaw = cleanStr(row.country);
  const season = cleanStr(row.season);
  const category = cleanStr(row.category);
  const descriptionRaw = cleanStr(row.description);
  const priceBDT = toNonNegativeInt(row.price_bdt);
  const badgeRaw = cleanStr(row.badge);
  const storedImageRaw = cleanStr(row.image_url);
  const createdAt = cleanStr(row.created_at);
  const updatedAt = cleanStr(row.updated_at);

  if (
    !id ||
    !slug ||
    !name ||
    !club ||
    !season ||
    !isCategorySlug(category) ||
    priceBDT === null ||
    !createdAt ||
    !updatedAt
  ) {
    logSupabaseDiagnostic("admin-product-detail", {
      message: "product detail row failed schema validation",
    });
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const { variants, unconfiguredSizes, stockSummary } =
    summarizeProductVariants(id, variantsRes.data);

  const product: AdminProductDetail = {
    id,
    slug,
    name,
    club,
    country: countryRaw.length > 0 ? countryRaw : null,
    season,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    description: descriptionRaw.length > 0 ? descriptionRaw : null,
    priceBDT,
    badge: badgeRaw.length > 0 ? badgeRaw : null,
    storedImageUrl: storedImageRaw.length > 0 ? storedImageRaw : null,
    localImageUrl: resolveSafeLocalImageUrl(row.image_url),
    isFeatured: row.is_featured === true,
    isNewArrival: row.is_new_arrival === true,
    isActive: row.is_active === true,
    createdAt,
    updatedAt,
    variants,
    unconfiguredSizes,
    stockSummary,
  };

  return {
    ok: true,
    found: true,
    product,
  };
}
