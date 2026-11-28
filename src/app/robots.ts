import type { MetadataRoute } from "next";
import { buildProductionCanonicalUrl } from "@/lib/site-url";

/**
 * Builds robots.txt rules for Jersey Valley.
 * - Allows public storefront routes (`/`).
 * - Disallows private/transactional routes (`/admin`, `/api`, `/cart`,
 *   `/checkout`, `/track-order`).
 * - Emits `sitemap` ONLY when a verified HTTPS production domain is configured.
 * - Route-level `noindex` metadata remains enforced independently.
 */
export function buildRobotsConfig(options?: {
  rawUrl?: string;
}): MetadataRoute.Robots {
  const sitemapUrl = buildProductionCanonicalUrl("/sitemap.xml", {
    rawUrl: options?.rawUrl,
  });

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/api", "/cart", "/checkout", "/track-order"],
      },
    ],
    ...(sitemapUrl ? { sitemap: sitemapUrl } : {}),
  };
}

export default function robots(): MetadataRoute.Robots {
  return buildRobotsConfig();
}
