import type { MetadataRoute } from "next";
import {
  fetchCatalogue,
  type CatalogueResult,
} from "@/lib/server/catalogue-service";
import {
  buildProductionCanonicalUrl,
  DEFAULT_CANONICAL_SITE_URL,
  resolveProductionSiteUrl,
} from "@/lib/site-url";

export const dynamic = "force-dynamic";

const SAFE_PRODUCT_SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const SITEMAP_CATALOGUE_TIMEOUT_MS = 5000;

export type BuildSitemapOptions = {
  rawUrl?: string;
  fetchCatalogueFn?: () => Promise<CatalogueResult>;
};

/**
 * Builds the XML sitemap entries strictly from verified production HTTPS URLs
 * and real active catalogue products from `fetchCatalogue()`.
 *
 * Fail-closed guarantees:
 * - Returns `[]` when no verified HTTPS production domain is configured.
 * - Never includes localhost, conceptual/demo products, query-string URLs,
 *   transactional routes (`/cart`, `/checkout`, `/track-order`), `/admin`, or `/api`.
 * - Never fabricates products, slugs, images, or `lastModified` dates.
 */
export async function buildSitemapEntries(
  options?: BuildSitemapOptions,
): Promise<MetadataRoute.Sitemap> {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return [];

  const homeUrl = buildProductionCanonicalUrl("/", { rawUrl: origin.origin });
  const shopUrl = buildProductionCanonicalUrl("/shop", {
    rawUrl: origin.origin,
  });
  if (!homeUrl || !shopUrl) return [];

  const seen = new Set<string>([homeUrl, shopUrl]);
  const sitemapBuildTime = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: homeUrl, lastModified: sitemapBuildTime },
    { url: shopUrl, lastModified: sitemapBuildTime },
  ];

  const loadCatalogue = options?.fetchCatalogueFn ?? fetchCatalogue;
  let catalogue: CatalogueResult | null;
  try {
    catalogue = await new Promise<CatalogueResult | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        resolve(null);
      }, SITEMAP_CATALOGUE_TIMEOUT_MS);
      loadCatalogue()
        .then((res) => {
          clearTimeout(timer);
          resolve(res);
        })
        .catch((err) => {
          clearTimeout(timer);
          reject(err);
        });
    });
  } catch {
    return entries;
  }

  if (!catalogue || !catalogue.ok) {
    return entries;
  }

  for (const product of catalogue.products) {
    // Strictly exclude any conceptual/demo item or unsafe slug.
    if (
      product.isConceptual !== false ||
      product.isDemoLocal === true ||
      product.id.startsWith("demo-local-")
    ) {
      continue;
    }
    const slug = typeof product.slug === "string" ? product.slug.trim() : "";
    if (!slug || !SAFE_PRODUCT_SLUG.test(slug)) continue;

    const productUrl = buildProductionCanonicalUrl(`/products/${slug}`, {
      rawUrl: origin.origin,
    });
    if (!productUrl || seen.has(productUrl)) continue;
    seen.add(productUrl);
    entries.push({ url: productUrl, lastModified: sitemapBuildTime });
  }

  return entries;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const canonicalOrigin =
    resolveProductionSiteUrl()?.origin ?? DEFAULT_CANONICAL_SITE_URL;
  return buildSitemapEntries({ rawUrl: canonicalOrigin });
}
