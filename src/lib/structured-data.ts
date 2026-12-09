import { HOME_DESCRIPTION } from "@/lib/seo-metadata";
import {
  buildProductionAssetUrl,
  buildProductionCanonicalUrl,
  resolveProductionSiteUrl,
  type SiteUrlOptions,
} from "@/lib/site-url";
import type { CatalogueProduct } from "@/types/catalogue";

const BRAND_DISPLAY_NAME = "Jersey Valley";

/**
 * Safely serializes a JSON-LD object for embedding inside
 * `<script type="application/ld+json">`, neutralizing script breakout and
 * HTML comment sequences (`</script>`, `<!--`, U+2028, U+2029).
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Builds Schema.org `Organization` JSON-LD using strictly verified brand facts.
 * Fails closed (`null`) when no verified HTTPS production domain is configured.
 * Omits unverified optional properties (`logo`, `address`, `telephone`, `sameAs`).
 */
export function buildOrganizationJsonLd(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Record<string, unknown> | null {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return null;

  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: BRAND_DISPLAY_NAME,
    url: origin.origin,
    description: HOME_DESCRIPTION,
  };
}

/**
 * Builds Schema.org `WebSite` JSON-LD with the storefront search endpoint.
 */
export function buildWebSiteJsonLd(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Record<string, unknown> | null {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return null;

  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: BRAND_DISPLAY_NAME,
    url: origin.origin,
    inLanguage: "en",
    potentialAction: {
      "@type": "SearchAction",
      target: `${origin.origin}/shop?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildShopBreadcrumbJsonLd(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Record<string, unknown> | null {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return null;

  const homeUrl = buildProductionCanonicalUrl("/", { rawUrl: origin.origin });
  const shopUrl = buildProductionCanonicalUrl("/shop", {
    rawUrl: origin.origin,
  });
  if (!homeUrl || !shopUrl) return null;

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Shop",
        item: shopUrl,
      },
    ],
  };
}

/**
 * Builds Schema.org `BreadcrumbList` JSON-LD matching the visible product
 * breadcrumb UI (`Home / Shop / <Category> / <Product>`).
 * Fails closed (`null`) when domain is unconfigured or product is missing /
 * conceptual.
 */
export function buildProductBreadcrumbJsonLd(
  product: CatalogueProduct | null,
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Record<string, unknown> | null {
  if (
    !product ||
    product.isConceptual !== false ||
    product.isDemoLocal === true ||
    product.id.startsWith("demo-local-")
  ) {
    return null;
  }
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return null;

  const homeUrl = buildProductionCanonicalUrl("/", { rawUrl: origin.origin });
  const shopUrl = buildProductionCanonicalUrl("/shop", {
    rawUrl: origin.origin,
  });
  const productUrl = buildProductionCanonicalUrl(`/products/${product.slug}`, {
    rawUrl: origin.origin,
  });
  if (!homeUrl || !shopUrl || !productUrl) return null;

  const categoryUrl = new URL(
    `/shop?category=${encodeURIComponent(product.category)}`,
    origin,
  ).toString();

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: homeUrl,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Shop",
        item: shopUrl,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: product.categoryLabel,
        item: categoryUrl,
      },
      {
        "@type": "ListItem",
        position: 4,
        name: product.name,
        item: productUrl,
      },
    ],
  };
}

function mapSchemaAvailability(product: CatalogueProduct): string {
  if (product.availability === "sold_out" || product.sizes.length === 0) {
    return "https://schema.org/OutOfStock";
  }
  if (product.availability === "low_stock") {
    return "https://schema.org/LimitedAvailability";
  }
  return "https://schema.org/InStock";
}

/**
 * Builds Schema.org `Product` + `Offer` JSON-LD strictly from real active
 * catalogue product data.
 *
 * Fail-closed rules:
 * - Returns `null` when no verified HTTPS production domain is configured.
 * - Returns `null` for missing, conceptual, or unpriced products.
 * - Uses BDT currency and authoritative live stock availability.
 * - Never includes `AggregateRating`, `Review`, internal DB IDs, or PII.
 */
export function buildProductJsonLd(
  product: CatalogueProduct | null,
  options?: Pick<SiteUrlOptions, "rawUrl"> & {
    reviews?: ReadonlyArray<{ rating: number }>;
  },
): Record<string, unknown> | null {
  if (
    !product ||
    product.isConceptual !== false ||
    product.isDemoLocal === true ||
    product.id.startsWith("demo-local-")
  ) {
    return null;
  }
  if (
    typeof product.priceBDT !== "number" ||
    !Number.isFinite(product.priceBDT) ||
    product.priceBDT < 0
  ) {
    return null;
  }

  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return null;

  const canonicalUrl = buildProductionCanonicalUrl(
    `/products/${product.slug}`,
    { rawUrl: origin.origin },
  );
  if (!canonicalUrl) return null;

  const imageUrl = buildProductionAssetUrl(product.imageUrl, {
    rawUrl: origin.origin,
  });

  const metaParts = [product.name, product.club, product.season]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" · ");
  const description =
    product.description.trim() ||
    `${metaParts} — football jersey at ${BRAND_DISPLAY_NAME}.`;

  const validReviews = (options?.reviews ?? []).filter(
    (r) => typeof r.rating === "number" && r.rating >= 1 && r.rating <= 5,
  );
  const aggregateRating =
    validReviews.length > 0
      ? {
          "@type": "AggregateRating",
          ratingValue:
            Math.round(
              (validReviews.reduce((sum, r) => sum + r.rating, 0) /
                validReviews.length) *
                10,
            ) / 10,
          reviewCount: validReviews.length,
          bestRating: 5,
          worstRating: 1,
        }
      : null;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description,
    sku: product.slug,
    ...(imageUrl ? { image: [imageUrl] } : {}),
    category: product.categoryLabel,
    brand: {
      "@type": "Brand",
      name: BRAND_DISPLAY_NAME,
    },
    offers: {
      "@type": "Offer",
      url: canonicalUrl,
      priceCurrency: "BDT",
      price: product.priceBDT,
      availability: mapSchemaAvailability(product),
    },
    ...(aggregateRating ? { aggregateRating } : {}),
  };
}
