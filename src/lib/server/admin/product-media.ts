import "server-only";

import { randomUUID } from "node:crypto";
import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import { getSupabaseServerConfig } from "@/lib/supabase/server";

export const PRODUCT_IMAGE_PUBLIC_BUCKET = "product-images";
export const PRODUCT_IMAGE_PRIVATE_BUCKET = "product-images-private";
export const PRODUCT_IMAGE_BUCKET = PRODUCT_IMAGE_PUBLIC_BUCKET;
export const ADMIN_PREVIEW_SIGNED_URL_TTL_SECONDS = 300;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ManagedStorageBucket =
  | typeof PRODUCT_IMAGE_PUBLIC_BUCKET
  | typeof PRODUCT_IMAGE_PRIVATE_BUCKET;

export type AllowedImageMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/avif";

export const ALLOWED_PRODUCT_IMAGE_MIMES: readonly AllowedImageMime[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
];

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

/**
 * Inspects file header magic bytes to determine the true image MIME type.
 * Never trusts browser-supplied `File.type` or filename extensions alone.
 */
export function detectImageMimeFromMagicBytes(
  bytes: Uint8Array,
): AllowedImageMime | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // AVIF: ISO BMFF "ftyp" (4..7) + brand "avif" / "avis" / "mif1" (8..11)
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === "avif" || brand === "avis" || brand === "mif1") {
      return "image/avif";
    }
  }

  return null;
}

/**
 * Validates and sanitizes an uploaded filename. Rejects path traversal
 * (`..`, `/`, `\`, null bytes) and produces a safe lowercase ASCII stem.
 */
export function sanitizeProductImageFilename(
  rawName: string,
  ext: string,
): { ok: true; filename: string } | { ok: false; code: string } {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return { ok: false, code: "IMAGE_FILENAME_INVALID" };
  }
  if (
    trimmed.includes("..") ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("\0")
  ) {
    return { ok: false, code: "IMAGE_PATH_TRAVERSAL" };
  }

  // Strip extension, keep safe alphanumerics + hyphens.
  const withoutExt = trimmed.replace(/\.[^.]+$/, "");
  const stem = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  const safeStem = stem.length > 0 ? stem : "jersey";
  return { ok: true, filename: `${safeStem}.${ext}` };
}

export type ImageUploadValidationResult =
  | {
      ok: true;
      mime: AllowedImageMime;
      extension: string;
      sanitizedFilename: string;
    }
  | {
      ok: false;
      status: 400 | 413 | 415;
      code: string;
    };

/**
 * Full server-side image upload validation:
 * - Non-empty and <= 5 MB.
 * - Declared MIME (if provided) must be in the allowlist.
 * - Magic bytes must match an allowed image format and agree with declared MIME.
 * - Filename must contain no traversal characters.
 */
export function validateUploadedProductImage(params: {
  bytes: Uint8Array;
  declaredMime: string;
  filename: string;
}): ImageUploadValidationResult {
  if (params.bytes.byteLength === 0) {
    return { ok: false, status: 400, code: "IMAGE_EMPTY" };
  }
  if (params.bytes.byteLength > MAX_PRODUCT_IMAGE_BYTES) {
    return { ok: false, status: 413, code: "IMAGE_TOO_LARGE" };
  }

  const normalizedDeclared = params.declaredMime.trim().toLowerCase();
  if (
    normalizedDeclared.length > 0 &&
    !(ALLOWED_PRODUCT_IMAGE_MIMES as readonly string[]).includes(
      normalizedDeclared,
    )
  ) {
    return { ok: false, status: 415, code: "IMAGE_UNSUPPORTED_MIME" };
  }

  const detected = detectImageMimeFromMagicBytes(params.bytes);
  if (!detected) {
    return { ok: false, status: 415, code: "IMAGE_INVALID_MAGIC_BYTES" };
  }

  if (normalizedDeclared.length > 0 && normalizedDeclared !== detected) {
    return { ok: false, status: 415, code: "IMAGE_MIME_MISMATCH" };
  }

  const ext = MIME_TO_EXT[detected];
  const safeName = sanitizeProductImageFilename(params.filename, ext);
  if (!safeName.ok) {
    return { ok: false, status: 400, code: safeName.code };
  }

  return {
    ok: true,
    mime: detected,
    extension: ext,
    sanitizedFilename: safeName.filename,
  };
}

/**
 * Generates a unique, traversal-free Storage object key scoped to `productId`.
 */
export function buildProductImageStoragePath(
  productId: string,
  sanitizedFilename: string,
): string {
  const uniquePrefix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  return `products/${productId}/${uniquePrefix}-${sanitizedFilename}`;
}

/**
 * Validates that an image URL is either:
 * 1. A verified local `/images/...` file on disk, OR
 * 2. A verified HTTPS URL belonging strictly to this project's `product-images`
 *    Supabase Storage bucket.
 */
export function isAllowedProductImageUrl(
  rawUrl: unknown,
  supabaseUrlOverride?: string,
): string | null {
  const candidate = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!candidate) return null;

  const localSafe = resolveSafeLocalImageUrl(candidate);
  if (localSafe) return localSafe;

  const configuredUrl =
    supabaseUrlOverride ?? getSupabaseServerConfig()?.url ?? "";
  if (!configuredUrl) return null;

  try {
    const base = new URL(configuredUrl);
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || parsed.origin !== base.origin) {
      return null;
    }
    const prefix = `/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`;
    if (
      !parsed.pathname.startsWith(prefix) ||
      parsed.pathname.includes("..") ||
      parsed.pathname.includes("\\") ||
      parsed.search.length > 0 ||
      parsed.hash.length > 0
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Builds the non-public internal URI for objects stored in the private draft/archived bucket.
 * Never directly fetchable by browsers; Admin previews use short-lived signed URLs.
 */
export function buildPrivateImageUri(objectPath: string): string {
  const clean = objectPath.replace(/^\/+/, "");
  return `private://${PRODUCT_IMAGE_PRIVATE_BUCKET}/${clean}`;
}

/**
 * Builds the stable public HTTPS URL for objects in the published `product-images` bucket.
 */
export function buildPublicImageUrl(
  objectPath: string,
  supabaseUrlOverride?: string,
): string | null {
  const configuredUrl =
    supabaseUrlOverride ?? getSupabaseServerConfig()?.url ?? "";
  if (!configuredUrl) return null;
  const clean = objectPath.replace(/^\/+/, "");
  return `${configuredUrl.replace(/\/+$/, "")}/storage/v1/object/public/${PRODUCT_IMAGE_PUBLIC_BUCKET}/${clean}`;
}

/**
 * Extracts the Storage object path from a `private://product-images-private/...` URI.
 */
export function parsePrivateImageUri(imageUrl: string): string | null {
  const prefix = `private://${PRODUCT_IMAGE_PRIVATE_BUCKET}/`;
  if (!imageUrl.startsWith(prefix)) return null;
  const objectPath = imageUrl.slice(prefix.length);
  if (!objectPath || objectPath.includes("..") || objectPath.includes("\\")) {
    return null;
  }
  return objectPath;
}

/**
 * Extracts `{ bucket, objectPath }` for either a private draft URI or a verified
 * public `product-images` URL belonging to this project.
 */
export function parseManagedStorageReference(
  imageUrl: string,
  supabaseUrlOverride?: string,
): { bucket: ManagedStorageBucket; objectPath: string } | null {
  const privatePath = parsePrivateImageUri(imageUrl);
  if (privatePath) {
    return { bucket: PRODUCT_IMAGE_PRIVATE_BUCKET, objectPath: privatePath };
  }
  const publicPath = extractStorageObjectPath(imageUrl, supabaseUrlOverride);
  if (publicPath) {
    return { bucket: PRODUCT_IMAGE_PUBLIC_BUCKET, objectPath: publicPath };
  }
  return null;
}

/**
 * Extracts the Storage object path from a verified `product-images` public URL
 * so server-side deletion can clean up only owned bucket objects.
 */
export function extractStorageObjectPath(
  imageUrl: string,
  supabaseUrlOverride?: string,
): string | null {
  const configuredUrl =
    supabaseUrlOverride ?? getSupabaseServerConfig()?.url ?? "";
  if (!configuredUrl) return null;

  try {
    const base = new URL(configuredUrl);
    const parsed = new URL(imageUrl);
    if (parsed.origin !== base.origin) return null;
    const prefix = `/storage/v1/object/public/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`;
    if (!parsed.pathname.startsWith(prefix)) return null;
    const objectPath = parsed.pathname.slice(prefix.length);
    if (!objectPath || objectPath.includes("..") || objectPath.includes("\\")) {
      return null;
    }
    return objectPath;
  } catch {
    return null;
  }
}
