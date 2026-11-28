import type { Metadata } from "next";
import { BRAND } from "@/lib/brand";
import {
  buildProductionAssetUrl,
  buildProductionCanonicalUrl,
  resolveProductionSiteUrl,
  type SiteUrlOptions,
} from "@/lib/site-url";
import type { CatalogueProduct } from "@/types/catalogue";

/**
 * Fail-closed storefront robots directive.
 * - Returns `index, follow` ONLY when a verified HTTPS production domain is
 *   configured in `NEXT_PUBLIC_SITE_URL`.
 * - Returns `noindex, nofollow` whenever `NEXT_PUBLIC_SITE_URL` is unset or
 *   invalid so temporary/preview deployments (e.g. `*.vercel.app`) are never
 *   prematurely indexed while remaining crawlable for directive discovery.
 */
export function resolveStorefrontRobots(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): NonNullable<Metadata["robots"]> {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) {
    return { index: false, follow: false };
  }
  return { index: true, follow: true };
}

/**
 * Metadata for product routes when the catalogue/database is temporarily
 * unavailable (distinguished from a confirmed 404 missing product).
 */
export function buildProductUnavailableMetadata(): Metadata {
  return {
    title: "Catalogue Temporarily Unavailable",
    robots: { index: false, follow: false },
  };
}

export const HOME_TITLE = "Jersey Valley | Football Jerseys in Bangladesh";
export const HOME_DESCRIPTION =
  "Shop club football jerseys, national team jerseys, and retro football kits in Bangladesh. Custom name & number printing with Cash on Delivery nationwide.";

export const SHOP_TITLE = "Shop Football Jerseys in Bangladesh";
export const SHOP_OG_TITLE = `${SHOP_TITLE} | Jersey Valley`;
export const SHOP_DESCRIPTION =
  "Browse club football jerseys, national team jerseys, and retro football jerseys at Jersey Valley Bangladesh. Sizes S–XXXL with Cash on Delivery nationwide.";

/**
 * Builds accurate, descriptive image alt text strictly from real product fields
 * without inventing attributes, seasons, or clubs.
 */
export function buildProductImageAlt(
  product: Pick<CatalogueProduct, "name" | "club" | "season" | "categoryLabel">,
): string {
  const details = [product.club, product.season]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" ");
  if (details) {
    return `${product.name} — ${details} football jersey`;
  }
  return `${product.name} football jersey`;
}

export function buildHomepageMetadata(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Metadata {
  const canonical = buildProductionCanonicalUrl("/", options);
  return {
    title: { absolute: HOME_TITLE },
    description: HOME_DESCRIPTION,
    robots: resolveStorefrontRobots(options),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      locale: "en_US",
      siteName: BRAND.name,
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      ...(canonical ? { url: canonical } : {}),
    },
    twitter: {
      card: "summary",
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
    },
  };
}

export function buildShopMetadata(
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Metadata {
  const canonical = buildProductionCanonicalUrl("/shop", options);
  return {
    title: SHOP_TITLE,
    description: SHOP_DESCRIPTION,
    robots: resolveStorefrontRobots(options),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      locale: "en_US",
      siteName: BRAND.name,
      title: SHOP_OG_TITLE,
      description: SHOP_DESCRIPTION,
      ...(canonical ? { url: canonical } : {}),
    },
    twitter: {
      card: "summary",
      title: SHOP_OG_TITLE,
      description: SHOP_DESCRIPTION,
    },
  };
}

export function buildProductMetadata(
  product: CatalogueProduct | null,
  options?: Pick<SiteUrlOptions, "rawUrl">,
): Metadata {
  if (!product) {
    return {
      title: "Product Not Found",
      robots: { index: false, follow: false },
    };
  }

  const pageTitle = product.season
    ? `${product.name} (${product.season})`
    : product.name;
  const ogTitle = `${pageTitle} | Jersey Valley`;
  const metaParts = [product.name, product.club, product.season]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" · ");
  const description =
    product.description.trim() ||
    `${metaParts} — football jersey available at Jersey Valley Bangladesh with Cash on Delivery.`;
  const canonical = buildProductionCanonicalUrl(
    `/products/${product.slug}`,
    options,
  );
  const imageUrl = buildProductionAssetUrl(product.imageUrl, options);
  const imageAlt = buildProductImageAlt(product);

  return {
    title: pageTitle,
    description,
    robots: resolveStorefrontRobots(options),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      locale: "en_US",
      siteName: BRAND.name,
      title: ogTitle,
      description,
      ...(canonical ? { url: canonical } : {}),
      ...(imageUrl ? { images: [{ url: imageUrl, alt: imageAlt }] } : {}),
    },
    twitter: {
      card: imageUrl ? "summary_large_image" : "summary",
      title: ogTitle,
      description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
  };
}
