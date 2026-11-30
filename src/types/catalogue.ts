import type { ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug, JerseyColourway } from "@/lib/concepts";

/**
 * Storefront catalogue model.
 * ---------------------------------------------------------------------------
 * Produced only by `src/lib/server/catalogue-service.ts` from live Supabase
 * rows (`products` + `product_variants`). Components render this shape and
 * never invent prices, stock or sizes: every value here is either a database
 * column or a presentational fallback that contains no product claims.
 */

export const CATEGORY_LABELS: Record<JerseyCategorySlug, string> = {
  club: "Club Jerseys",
  national: "National Team Jerseys",
  retro: "Retro Jerseys",
};

export const JERSEY_CATEGORIES: readonly JerseyCategorySlug[] = [
  "club",
  "national",
  "retro",
];

/**
 * Neutral palette used only when a product has no photograph. It is the
 * brand's own monochrome kit, not an invented club colourway.
 */
export const NEUTRAL_CATALOGUE_COLOURWAY: JerseyColourway = {
  body: "#0F282F",
  accent: "#0F282F",
  trim: "#02EFF0",
  outline: "#02EFF0",
  pattern: "plain",
};

export type CatalogueAvailability = "in_stock" | "low_stock" | "sold_out";

/** At or below this many sellable units the storefront says "Low Stock". */
export const LOW_STOCK_THRESHOLD = 3;

export type CatalogueProduct = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  description: string;
  /** Badge copy: database `badge`, else derived from real flags/category. */
  badge: string;
  priceBDT: number;
  imageUrl: string | null;
  isFeatured: boolean;
  isNewArrival: boolean;
  /** Sizes that can be bought right now (variant available AND stock > 0). */
  sizes: readonly ProductSize[];
  /** Variants marked available whose stock is currently zero. */
  soldOutSizes: readonly ProductSize[];
  stockBySize: Readonly<Partial<Record<ProductSize, number>>>;
  availability: CatalogueAvailability;
  /** Always false: live database rows are never conceptual placeholders. */
  isConceptual: false;
  /**
   * True ONLY for local-development-only demo catalogue items (Phase C).
   * Never present on live Supabase rows; excluded from sitemap, JSON-LD,
   * and live Supabase order creation.
   */
  isDemoLocal?: true;
  colourway: JerseyColourway;
};

export function availabilityLabel(availability: CatalogueAvailability): string {
  if (availability === "sold_out") return "Sold Out";
  if (availability === "low_stock") return "Low Stock";
  return "In Stock";
}

export function productAvailabilityLabel(product: CatalogueProduct): string {
  return availabilityLabel(product.availability);
}

/**
 * "Club · Country · Season" with empty columns omitted and duplicate
 * segments (e.g. National Team where club === country === "Brazil") deduplicated
 * case-insensitively so "Brazil · Brazil" never renders.
 */
export function productMetaLine(
  product: Pick<CatalogueProduct, "club" | "country" | "season">,
): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const raw of [product.club, product.country, product.season]) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    const normalized = trimmed.toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    parts.push(trimmed);
  }
  return parts.join(" · ");
}

/** Sellable unit count across all in-stock sizes. */
export function totalStock(product: CatalogueProduct): number {
  return product.sizes.reduce(
    (sum, size) => sum + (product.stockBySize[size] ?? 0),
    0,
  );
}
