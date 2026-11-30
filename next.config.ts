import path from "path";
import type { NextConfig } from "next";

export type SecurityHeadersOptions = {
  isProduction?: boolean;
  supabaseUrl?: string;
  metaPixelId?: string;
};

const META_PIXEL_ID_PATTERN = /^\d{5,25}$/;

function isMetaPixelIdValid(
  rawId: string | undefined = process.env.NEXT_PUBLIC_META_PIXEL_ID,
): boolean {
  return META_PIXEL_ID_PATTERN.test((rawId ?? "").trim());
}

/**
 * Parses a verified HTTPS Supabase origin for the dedicated `product-images`
 * Storage bucket ONLY. Returns null when unconfigured or non-HTTPS so zero
 * wildcard or insecure external image origins are ever permitted.
 */
function resolveSupabaseStorageOrigin(
  rawUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL,
): { origin: string; hostname: string } | null {
  const trimmed = (rawUrl ?? "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) return null;
    return { origin: parsed.origin, hostname: parsed.hostname };
  } catch {
    return null;
  }
}

/**
 * Builds the Jersey Valley Content-Security-Policy header value.
 *
 * Architectural notes (Next.js 16.4.6 App Router without per-request proxy.ts):
 * - Next.js App Router streams inline RSC hydration scripts (`self.__next_f.push(...)`)
 *   without nonces when static `next.config.ts` response headers are used, preserving
 *   static route optimization on `/cart`, `/checkout`, `/checkout/success`, and
 *   `/track-order`. Production `script-src` therefore retains `'unsafe-inline'` while
 *   strictly forbidding `'unsafe-eval'` and blocking all external or wildcard origins.
 * - Tailwind CSS v4 stylesheets and `Anton`/`Outfit` (`next/font/google`) are
 *   self-hosted under `'self'`; React `style={{ ... }}` attributes across storefront
 *   components and `next/image` `fill` require `'unsafe-inline'` on `style-src`.
 * - Product images and icons are strictly local (`'self'` and `data:`; `remotePatterns: []`).
 * - All Supabase PostgREST queries run exclusively server-side in Node.js
 *   (`src/lib/supabase/server.ts`), so browser `connect-src` in production allows
 *   only `'self'` (same-origin `/api/*` and RSC requests). Development adds
 *   `'unsafe-eval'` to `script-src` and `ws: wss:` to `connect-src` for Turbopack HMR,
 *   and omits `upgrade-insecure-requests` so local HTTP development works cleanly.
 */
export function buildContentSecurityPolicy(
  options: SecurityHeadersOptions = {},
): string {
  const isProduction =
    options.isProduction ?? process.env.NODE_ENV === "production";

  const hasMetaPixel = isMetaPixelIdValid(options.metaPixelId);

  const scriptParts = ["'self'", "'unsafe-inline'"];
  if (!isProduction) scriptParts.push("'unsafe-eval'");
  if (hasMetaPixel) scriptParts.push("https://connect.facebook.net");
  const scriptSrc = `script-src ${scriptParts.join(" ")}`;

  const connectParts = ["'self'"];
  if (!isProduction) connectParts.push("ws:", "wss:");
  if (hasMetaPixel) connectParts.push("https://www.facebook.com");
  const connectSrc = `connect-src ${connectParts.join(" ")}`;

  const storageOrigin = resolveSupabaseStorageOrigin(options.supabaseUrl);
  const imgParts = ["'self'", "data:"];
  if (storageOrigin) imgParts.push(storageOrigin.origin);
  if (hasMetaPixel) imgParts.push("https://www.facebook.com");
  const imgSrc = `img-src ${imgParts.join(" ")}`;

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    imgSrc,
    "font-src 'self'",
    connectSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProduction ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

export function buildSecurityHeaderRules(
  options: SecurityHeadersOptions = {},
) {
  const isProduction =
    options.isProduction ?? process.env.NODE_ENV === "production";

  const baseHeaders = [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy({ isProduction }),
    },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=()",
    },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    ...(isProduction
      ? [
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ]
      : []),
  ];

  return [
    { source: "/:path*", headers: baseHeaders },
    {
      source: "/admin/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    },
    {
      source: "/api/:path*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    },
  ];
}

const configuredStorageOrigin = resolveSupabaseStorageOrigin();

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot:
    typeof __dirname !== "undefined" ? path.join(__dirname) : process.cwd(),
  images: {
    formats: ["image/webp", "image/avif"],
    qualities: [75, 85, 90],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 60,
    remotePatterns: configuredStorageOrigin
      ? [
          {
            protocol: "https",
            hostname: configuredStorageOrigin.hostname,
            pathname: "/storage/v1/object/public/product-images/**",
          },
          {
            protocol: "https",
            hostname: configuredStorageOrigin.hostname,
            pathname: "/storage/v1/object/sign/product-images-private/**",
          },
        ]
      : [],
  },
  poweredByHeader: false,
  compress: true,
  async headers() {
    return buildSecurityHeaderRules({
      isProduction: process.env.NODE_ENV === "production",
    });
  },
};

export default nextConfig;
