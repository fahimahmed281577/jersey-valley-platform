/**
 * Centralized, fail-closed site URL resolution and validation for Jersey Valley.
 * ---------------------------------------------------------------------------
 * Production SEO safety rules:
 * - Never invent or substitute a placeholder domain.
 * - Never publish `localhost`, loopback, RFC-1918 private IPs, `.local` /
 *   `.internal` / `.invalid` / `.test` / `.example` hosts, or plaintext `http:`
 *   URLs in production metadata, canonical tags, Open Graph URLs, `robots.txt`,
 *   or `sitemap.xml`.
 * - When no verified HTTPS production domain is configured in
 *   `NEXT_PUBLIC_SITE_URL`, fail closed by returning `null` / `undefined`.
 */

export type SiteUrlOptions = {
  rawUrl?: string;
  nodeEnv?: string;
};

const RESERVED_NON_PUBLIC_HOSTS = new Set([
  "localhost",
  "0.0.0.0",
  "::1",
  "[::1]",
  "example.com",
  "www.example.com",
  "example.org",
  "www.example.org",
  "example.net",
  "www.example.net",
]);

const RESERVED_NON_PUBLIC_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".invalid",
  ".test",
  ".example",
] as const;

function isPrivateOrLoopbackIPv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((part) => {
    if (!/^\d{1,3}$/.test(part)) return Number.NaN;
    return Number(part);
  });
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isLocalDevHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "::1" ||
    lower === "[::1]" ||
    lower.endsWith(".localhost")
  );
}

function isDisallowedProductionHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower) return true;
  if (RESERVED_NON_PUBLIC_HOSTS.has(lower)) return true;
  if (RESERVED_NON_PUBLIC_SUFFIXES.some((suffix) => lower.endsWith(suffix))) {
    return true;
  }
  if (lower.includes(":")) {
    // Reject IPv6 literals (including loopback/link-local/ULA) as public brand domains.
    return true;
  }
  if (isPrivateOrLoopbackIPv4(lower)) return true;
  // Reject bare single-label hostnames (e.g. "intranet") with no public TLD dot.
  if (!lower.includes(".")) return true;
  // Reject raw public IPv4 literals as canonical storefront domains.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(lower)) return true;
  return false;
}

function parseCleanOrigin(rawInput: string | undefined): URL | null {
  const trimmed = (rawInput ?? "").trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  // Reject credentials, query strings, fragments, or non-root paths.
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    return null;
  }

  return parsed;
}

/**
 * Resolves a verified public HTTPS production origin from `NEXT_PUBLIC_SITE_URL`
 * (or an explicit test override). Always fails closed (`null`) if the value is
 * missing, malformed, non-HTTPS, localhost, or a private/reserved host.
 */
export function resolveProductionSiteUrl(rawUrl?: string): URL | null {
  const input =
    rawUrl !== undefined ? rawUrl : process.env.NEXT_PUBLIC_SITE_URL;
  const parsed = parseCleanOrigin(input);
  if (!parsed) return null;
  if (parsed.protocol !== "https:") return null;
  if (isDisallowedProductionHost(parsed.hostname)) return null;
  return new URL(parsed.origin);
}

/**
 * Resolves `metadataBase` for Next.js metadata:
 * - In production: strictly requires a verified HTTPS production domain; returns
 *   `undefined` (never `http://localhost:3000`) if unconfigured or invalid.
 * - In development/test: allows verified HTTPS origins or local `http://localhost`
 *   when explicitly configured, and returns `undefined` if unset/invalid.
 */
export function resolveMetadataBase(options?: SiteUrlOptions): URL | undefined {
  const raw =
    options?.rawUrl !== undefined
      ? options.rawUrl
      : process.env.NEXT_PUBLIC_SITE_URL;
  const isProduction =
    (options?.nodeEnv ?? process.env.NODE_ENV) === "production";

  if (isProduction) {
    return resolveProductionSiteUrl(raw) ?? undefined;
  }

  const parsed = parseCleanOrigin(raw);
  if (!parsed) return undefined;
  if (parsed.protocol === "https:" && !isDisallowedProductionHost(parsed.hostname)) {
    return new URL(parsed.origin);
  }
  if (
    (parsed.protocol === "http:" || parsed.protocol === "https:") &&
    isLocalDevHost(parsed.hostname)
  ) {
    return new URL(parsed.origin);
  }
  return undefined;
}

/**
 * Builds an absolute canonical HTTPS URL for a route path strictly when a
 * verified production domain is configured. Returns `undefined` when no
 * verified production domain exists (fail closed — never emits localhost).
 */
export function buildProductionCanonicalUrl(
  pathname: string,
  options?: Pick<SiteUrlOptions, "rawUrl">,
): string | undefined {
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return undefined;
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return new URL(normalizedPath, origin).toString();
}

/**
 * Resolves a root-relative asset path (e.g. `/images/jersey.jpg`) into an
 * absolute HTTPS URL strictly when a verified production domain is configured.
 * Returns `undefined` when the domain is unconfigured or the path is invalid.
 */
export function buildProductionAssetUrl(
  assetPath: string | null | undefined,
  options?: Pick<SiteUrlOptions, "rawUrl">,
): string | undefined {
  if (!assetPath) return undefined;
  const trimmed = assetPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return undefined;
  const origin = resolveProductionSiteUrl(options?.rawUrl);
  if (!origin) return undefined;
  return new URL(trimmed, origin).toString();
}

export const DEFAULT_CANONICAL_SITE_URL = "https://jerseyvalley.vercel.app";
const DEFAULT_FALLBACK_ORIGIN = DEFAULT_CANONICAL_SITE_URL;

/**
 * Resolves the canonical public storefront origin for transactional emails,
 * CAPI event_source_url, and the Admin Go-Live Launch Readiness checklist:
 * `NEXT_PUBLIC_SITE_URL` -> `VERCEL_PROJECT_PRODUCTION_URL` -> default fallback.
 * Never returns a trailing slash.
 */
export function resolveCanonicalPublicOrigin(): string {
  const verified = resolveProductionSiteUrl();
  if (verified) return verified.origin.replace(/\/+$/, "");

  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) {
    const withProto = vercelProd.startsWith("http")
      ? vercelProd
      : `https://${vercelProd}`;
    const parsed = resolveProductionSiteUrl(withProto);
    if (parsed) return parsed.origin.replace(/\/+$/, "");
  }

  return DEFAULT_FALLBACK_ORIGIN;
}
