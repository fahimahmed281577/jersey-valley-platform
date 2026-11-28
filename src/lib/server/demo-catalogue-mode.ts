import "server-only";

import {
  CATEGORY_LABELS,
  NEUTRAL_CATALOGUE_COLOURWAY,
  type CatalogueProduct,
} from "@/types/catalogue";

/**
 * LOCAL-ONLY DEMO CATALOGUE (PHASE C)
 * ---------------------------------------------------------------------------
 * Strict isolation guarantees:
 * 1. NEVER active when `NODE_ENV === "production"` (hard-blocked in builds/prod).
 * 2. NEVER active on Vercel (`VERCEL === "1"` or any `VERCEL_ENV`).
 * 3. Requires explicit local opt-in: `LOCAL_DEMO_CATALOGUE_ENABLED=true`.
 * 4. Demo IDs use a non-UUID `demo-local-` prefix so they can NEVER pass
 *    `isValidLiveProductId()` or reach Supabase PostgREST / order RPCs.
 * 5. Marked with `isDemoLocal: true` so `sitemap.ts` and `structured-data.ts`
 *    always exclude them from sitemaps and Product/Breadcrumb JSON-LD.
 * 6. Uses strictly verified local image assets from `public/images/` and makes
 *    zero official licensing, live-stock, or customer review claims.
 */

export const KEY_LOCAL_DEMO_CATALOGUE = "LOCAL_DEMO_CATALOGUE_ENABLED";
export const LOCAL_DEMO_ID_PREFIX = "demo-local-";

export function isLocalDemoCatalogueEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.VERCEL === "1") return false;
  if (typeof process.env.VERCEL_ENV === "string" && process.env.VERCEL_ENV.trim().length > 0) {
    return false;
  }
  return process.env[KEY_LOCAL_DEMO_CATALOGUE]?.trim() === "true";
}

export function isLocalDemoProductId(productId: string): boolean {
  return productId.trim().toLowerCase().startsWith(LOCAL_DEMO_ID_PREFIX);
}

const DEMO_SIZES = ["S", "M", "L", "XL", "XXL"] as const;
const DEMO_STOCK_DISPLAY = { S: 5, M: 5, L: 5, XL: 5, XXL: 5 } as const;

export const LOCAL_DEMO_CATALOGUE_PRODUCTS: readonly CatalogueProduct[] = [
  {
    id: "demo-local-real-madrid-home",
    slug: "demo-real-madrid-home",
    name: "White Club Home Jersey (Demo)",
    club: "Madrid Club (Demo)",
    country: "Spain",
    season: "Demo Edition",
    category: "club",
    categoryLabel: CATEGORY_LABELS.club,
    description:
      "Local QA demonstration item for testing product details, gallery switching, cart totals, and guest checkout validation. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1450,
    imageUrl: "/images/products/real-madrid-home-jersey.webp",
    isFeatured: true,
    isNewArrival: false,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
  {
    id: "demo-local-barcelona-home",
    slug: "demo-barcelona-home",
    name: "Striped Club Home Jersey (Demo)",
    club: "Catalonia Club (Demo)",
    country: "Spain",
    season: "Demo Edition",
    category: "club",
    categoryLabel: CATEGORY_LABELS.club,
    description:
      "Local QA demonstration item for testing category filters, size selection, and cart persistence. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1500,
    imageUrl: "/images/products/barcelona-home-jersey.webp",
    isFeatured: true,
    isNewArrival: false,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
  {
    id: "demo-local-arsenal-home",
    slug: "demo-arsenal-home",
    name: "Red & White Club Jersey (Demo)",
    club: "North London Club (Demo)",
    country: "England",
    season: "Demo Edition",
    category: "club",
    categoryLabel: CATEGORY_LABELS.club,
    description:
      "Local QA demonstration item for testing New Arrivals, custom print fields, and cart totals. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1400,
    imageUrl: "/images/products/arsenal-home-jersey.webp",
    isFeatured: false,
    isNewArrival: true,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
  {
    id: "demo-local-national-home",
    slug: "demo-national-team-home",
    name: "National Team Home Kit (Demo)",
    club: "National Selection (Demo)",
    country: "International",
    season: "Demo Edition",
    category: "national",
    categoryLabel: CATEGORY_LABELS.national,
    description:
      "Local QA demonstration item for testing National Team category filtering and checkout validation. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1550,
    imageUrl: "/images/cat-national.jpg",
    isFeatured: true,
    isNewArrival: true,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
  {
    id: "demo-local-national-away",
    slug: "demo-national-team-away",
    name: "National Team Away Kit (Demo)",
    club: "National Selection (Demo)",
    country: "International",
    season: "Demo Edition",
    category: "national",
    categoryLabel: CATEGORY_LABELS.national,
    description:
      "Local QA demonstration item for testing multi-item carts and delivery zone totals. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1480,
    imageUrl: "/images/hero-player.jpg",
    isFeatured: false,
    isNewArrival: true,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
  {
    id: "demo-local-retro-classic",
    slug: "demo-retro-classic-kit",
    name: "Heritage Retro Football Kit (Demo)",
    club: "Classic Heritage (Demo)",
    country: "International",
    season: "Retro Demo",
    category: "retro",
    categoryLabel: CATEGORY_LABELS.retro,
    description:
      "Local QA demonstration item for testing Retro category filtering, cart drawer, and mobile card layouts. Not live inventory or an official licensed claim.",
    badge: "DEMO ONLY",
    priceBDT: 1650,
    imageUrl: "/images/cat-retro.jpg",
    isFeatured: true,
    isNewArrival: false,
    sizes: DEMO_SIZES,
    soldOutSizes: ["XXXL"],
    stockBySize: DEMO_STOCK_DISPLAY,
    availability: "in_stock",
    isConceptual: false,
    isDemoLocal: true,
    colourway: NEUTRAL_CATALOGUE_COLOURWAY,
  },
];

export function findLocalDemoProductByIdOrSlug(
  idOrSlug: string,
): CatalogueProduct | null {
  const key = idOrSlug.trim().toLowerCase();
  if (!key) return null;
  return (
    LOCAL_DEMO_CATALOGUE_PRODUCTS.find(
      (p) => p.id.toLowerCase() === key || p.slug.toLowerCase() === key,
    ) ?? null
  );
}
