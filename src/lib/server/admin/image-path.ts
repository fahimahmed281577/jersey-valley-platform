import "server-only";

import { VERIFIED_LOCAL_IMAGE_PATHS } from "@/lib/server/admin/local-images-manifest";

const SAFE_LOCAL_IMAGE_PATTERN =
  /^\/images\/[A-Za-z0-9/_.-]+\.(?:jpg|jpeg|png|webp|avif|gif|svg)$/i;

/**
 * Validates that a database or Admin-supplied `image_url` value is a safe,
 * traversal-free, root-relative `/images/...` path present in the build-time
 * verified asset manifest (`VERIFIED_LOCAL_IMAGE_PATHS`).
 *
 * Uses zero runtime POSIX filesystem access so validation works identically on
 * Node.js and Cloudflare Workers (`ASSETS` static serving).
 *
 * Rejects `null`, empty strings, remote URLs (`http://`, `https://`, `//`),
 * backslashes, `..` segments, query strings, fragments, and unverified files.
 */
export function resolveSafeLocalImageUrl(rawImageUrl: unknown): string | null {
  const candidate = typeof rawImageUrl === "string" ? rawImageUrl.trim() : "";
  if (!candidate) return null;
  if (candidate.includes("..") || candidate.includes("\\")) return null;
  if (!SAFE_LOCAL_IMAGE_PATTERN.test(candidate)) return null;

  const segments = candidate.slice(1).split("/");
  if (
    segments.length < 2 ||
    segments[0] !== "images" ||
    segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")
  ) {
    return null;
  }

  return VERIFIED_LOCAL_IMAGE_PATHS.has(candidate) ? candidate : null;
}
