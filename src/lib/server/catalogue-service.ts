import "server-only";

import { cache } from "react";
import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import {
  SUPABASE_ERROR_NOT_CONFIGURED,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import {
  findLocalDemoProductByIdOrSlug,
  isLocalDemoCatalogueEnabled,
  LOCAL_DEMO_CATALOGUE_PRODUCTS,
} from "@/lib/server/demo-catalogue-mode";
import {
  CATEGORY_LABELS,
  JERSEY_CATEGORIES,
  LOW_STOCK_THRESHOLD,
  NEUTRAL_CATALOGUE_COLOURWAY,
  type CatalogueAvailability,
  type CatalogueProduct,
} from "@/types/catalogue";

export const CATALOGUE_ERROR_NOT_CONFIGURED = "CATALOGUE_NOT_CONFIGURED";
export const CATALOGUE_ERROR_UNAVAILABLE = "CATALOGUE_UNAVAILABLE";

export type CatalogueError =
  | typeof CATALOGUE_ERROR_NOT_CONFIGURED
  | typeof CATALOGUE_ERROR_UNAVAILABLE;

export type CatalogueResult =
  | { ok: true; products: CatalogueProduct[] }
  | { ok: false; error: CatalogueError };

export type CatalogueProductResult =
  | { ok: true; product: CatalogueProduct | null }
  | { ok: false; error: CatalogueError };

const PRODUCT_COLUMNS = [
  "id",
  "slug",
  "name",
  "club",
  "country",
  "season",
  "category",
  "description",
  "price_bdt",
  "badge",
  "image_url",
  "is_featured",
  "is_new_arrival",
].join(",");

const VARIANT_COLUMNS = "product_id,size,stock_quantity,is_available";

/** Public product rows exactly as PostgREST returns them. */
export type ProductRow = {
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
};

export type VariantRow = {
  product_id: unknown;
  size: unknown;
  stock_quantity: unknown;
  is_available: unknown;
};

const SLUG_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 120;

function toCleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isCategorySlug(value: string): value is keyof typeof CATEGORY_LABELS {
  return (JERSEY_CATEGORIES as readonly string[]).includes(value);
}

function isProductSize(value: string): value is ProductSize {
  return (PRODUCT_SIZES as readonly string[]).includes(value);
}

function normalisePrice(value: unknown): number | null {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim().length > 0
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return Math.round(numeric);
}

type VariantStock = {
  size: ProductSize;
  stock: number;
  available: boolean;
};

function mapVariantsForProduct(
  productId: string,
  variants: readonly VariantRow[],
): VariantStock[] {
  const collected: VariantStock[] = [];
  for (const variant of variants) {
    if (toCleanString(variant.product_id) !== productId) continue;
    const rawSize = toCleanString(variant.size);
    if (!isProductSize(rawSize)) continue;
    const rawStock = variant.stock_quantity;
    const stock =
      typeof rawStock === "number" && Number.isFinite(rawStock) && rawStock > 0
        ? Math.floor(rawStock)
        : 0;
    const available = variant.is_available === true;
    collected.push({ size: rawSize, stock, available });
  }
  // Deterministic size ordering (S → XXXL) regardless of database order.
  return collected.sort(
    (a, b) => PRODUCT_SIZES.indexOf(a.size) - PRODUCT_SIZES.indexOf(b.size),
  );
}

function deriveAvailability(
  sellableSizes: readonly ProductSize[],
  stockBySize: Readonly<Partial<Record<ProductSize, number>>>,
): CatalogueAvailability {
  if (sellableSizes.length === 0) return "sold_out";
  const units = sellableSizes.reduce(
    (sum, size) => sum + (stockBySize[size] ?? 0),
    0,
  );
  if (units === 0) return "sold_out";
  return units <= LOW_STOCK_THRESHOLD ? "low_stock" : "in_stock";
}

function deriveBadge(
  row: ProductRow,
  category: keyof typeof CATEGORY_LABELS,
  isNewArrival: boolean,
  isFeatured: boolean,
): string {
  const explicit = toCleanString(row.badge);
  if (explicit.length > 0) return explicit;
  if (isNewArrival) return "New Arrival";
  if (isFeatured) return "Featured";
  return CATEGORY_LABELS[category];
}

/** Maps one database row + its variants into the storefront model. */
export function mapProductRow(
  row: ProductRow,
  variants: readonly VariantRow[] = [],
): CatalogueProduct | null {
  const id = toCleanString(row.id);
  const slug = toCleanString(row.slug);
  const name = toCleanString(row.name);
  const club = toCleanString(row.club);
  const season = toCleanString(row.season);
  const category = toCleanString(row.category);
  const priceBDT = normalisePrice(row.price_bdt);

  if (
    id.length === 0 ||
    slug.length === 0 ||
    name.length === 0 ||
    club.length === 0 ||
    !isCategorySlug(category) ||
    priceBDT === null
  ) {
    return null;
  }

  const mappedVariants = mapVariantsForProduct(id, variants);

  const sellable = mappedVariants.filter(
    (variant) => variant.available && variant.stock > 0,
  );
  const soldOut = mappedVariants.filter(
    (variant) => variant.available && variant.stock === 0,
  );

  const stockBySize: Partial<Record<ProductSize, number>> = {};
  for (const variant of sellable) {
    stockBySize[variant.size] = variant.stock;
  }
  const sizes = sellable.map((variant) => variant.size);
  const isNewArrival = row.is_new_arrival === true;
  const isFeatured = row.is_featured === true;
  const imageUrl = toCleanString(row.image_url);

  return {
    id,
    slug,
    name,
    club,
    country: toCleanString(row.country),
    season,
    category,
    categoryLabel: CATEGORY_LABELS[category],
    description: toCleanString(row.description),
    badge: deriveBadge(row, category, isNewArrival, isFeatured),
    priceBDT,
    imageUrl: imageUrl.length > 0 ? imageUrl : null,
    isFeatured,
    isNewArrival,
    sizes,
    soldOutSizes: soldOut.map((variant) => variant.size),
    stockBySize,
    availability: deriveAvailability(sizes, stockBySize),
    isConceptual: false,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  };
}

/** Pure mapping over a PostgREST result set (exported for tests). */
export function mapCatalogueRows(
  rows: readonly ProductRow[],
  variants: readonly VariantRow[] = [],
): CatalogueProduct[] {
  const products: CatalogueProduct[] = [];
  for (const row of rows) {
    const product = mapProductRow(row, variants);
    if (product) products.push(product);
  }
  return products;
}

function toCatalogueError(error: string | null): CatalogueError {
  return error === SUPABASE_ERROR_NOT_CONFIGURED
    ? CATALOGUE_ERROR_NOT_CONFIGURED
    : CATALOGUE_ERROR_UNAVAILABLE;
}

function buildProductFilter(extra: readonly string[]): string {
  return ["select=" + PRODUCT_COLUMNS, "is_active=eq.true", ...extra].join("&");
}

async function loadVariants(
  productIds: readonly string[],
): Promise<{ ok: true; rows: VariantRow[] } | { ok: false; error: CatalogueError }> {
  if (productIds.length === 0) return { ok: true, rows: [] };
  const list = productIds.map((id) => `"${id.replace(/"/g, "")}"`).join(",");
  const response = await supabaseRestRequest<VariantRow[]>(
    `product_variants?select=${VARIANT_COLUMNS}&product_id=in.(${list})`,
    { revalidateSeconds: 300 },
  );
  if (response.error) return { ok: false, error: toCatalogueError(response.error) };
  if (!Array.isArray(response.data)) return { ok: true, rows: [] };
  return { ok: true, rows: response.data };
}

const CATALOGUE_CACHE_TTL_MS = 60_000;
let cachedCatalogue: {
  url: string;
  products: CatalogueProduct[];
  expiresAt: number;
} | null = null;

function isCacheableCatalogueUrl(rawUrl: string | undefined): rawUrl is string {
  if (!rawUrl) return false;
  const lower = rawUrl.toLowerCase();
  return (
    !lower.includes("mock.") &&
    !lower.includes("example.") &&
    !lower.includes(".test")
  );
}

/**
 * Loads every active product with its variants.
 * Empty catalogue and transport failure are deliberately different outcomes.
 * Uses React `cache()` + short-lived in-memory TTL cache to eliminate
 * multi-second navigation stalls.
 */
export const fetchCatalogue = cache(async function fetchCatalogueImpl(): Promise<CatalogueResult> {
  if (isLocalDemoCatalogueEnabled()) {
    return { ok: true, products: [...LOCAL_DEMO_CATALOGUE_PRODUCTS] };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const canCache = isCacheableCatalogueUrl(supabaseUrl);
  if (
    canCache &&
    cachedCatalogue &&
    cachedCatalogue.url === supabaseUrl &&
    Date.now() < cachedCatalogue.expiresAt
  ) {
    return { ok: true, products: cachedCatalogue.products };
  }

  const response = await supabaseRestRequest<ProductRow[]>(
    `products?${buildProductFilter([
      "order=is_featured.desc,is_new_arrival.desc,created_at.desc",
    ])}`,
    { revalidateSeconds: 300 },
  );

  if (response.error) return { ok: false, error: toCatalogueError(response.error) };
  if (!Array.isArray(response.data)) return { ok: true, products: [] };

  const rows = response.data;
  const variants = await loadVariants(
    rows.map((row) => toCleanString(row.id)).filter((id) => id.length > 0),
  );
  if (!variants.ok) return { ok: false, error: variants.error };

  const mapped = mapCatalogueRows(rows, variants.rows);

  if (canCache) {
    cachedCatalogue = {
      url: supabaseUrl,
      products: mapped,
      expiresAt: Date.now() + CATALOGUE_CACHE_TTL_MS,
    };
  }

  return { ok: true, products: mapped };
});

/** Loads a single active product by slug (null when unknown or inactive). */
export const fetchCatalogueProductBySlug = cache(async function fetchCatalogueProductBySlugImpl(
  slug: string,
): Promise<CatalogueProductResult> {
  const candidate = slug.trim().toLowerCase();
  if (candidate.length === 0 || candidate.length > MAX_SLUG_LENGTH) {
    return { ok: true, product: null };
  }
  if (!SLUG_PATTERN.test(candidate)) return { ok: true, product: null };

  if (isLocalDemoCatalogueEnabled()) {
    return { ok: true, product: findLocalDemoProductByIdOrSlug(candidate) };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (
    isCacheableCatalogueUrl(supabaseUrl) &&
    cachedCatalogue &&
    cachedCatalogue.url === supabaseUrl &&
    Date.now() < cachedCatalogue.expiresAt
  ) {
    const hit = cachedCatalogue.products.find((p) => p.slug === candidate) ?? null;
    if (hit) return { ok: true, product: hit };
  }

  const response = await supabaseRestRequest<ProductRow[]>(
    `products?${buildProductFilter([
      `slug=eq.${encodeURIComponent(candidate)}`,
      "limit=1",
    ])}`,
    { revalidateSeconds: 300 },
  );

  if (response.error) return { ok: false, error: toCatalogueError(response.error) };
  if (!Array.isArray(response.data) || response.data.length === 0) {
    return { ok: true, product: null };
  }

  const row = response.data[0];
  const variants = await loadVariants([toCleanString(row.id)]);
  if (!variants.ok) return { ok: false, error: variants.error };

  return { ok: true, product: mapProductRow(row, variants.rows) };
});

/** Related products from the same category, excluding the current one. */
export async function fetchRelatedCatalogueProducts(
  product: CatalogueProduct,
  limit = 4,
): Promise<CatalogueResult> {
  const catalogue = await fetchCatalogue();
  if (!catalogue.ok) return catalogue;
  const related = catalogue.products.filter(
    (candidate) =>
      candidate.id !== product.id && candidate.category === product.category,
  );
  const fallback = catalogue.products.filter(
    (candidate) => candidate.id !== product.id && candidate.category !== product.category,
  );
  return {
    ok: true,
    products: [...related, ...fallback].slice(0, Math.max(0, limit)),
  };
}
