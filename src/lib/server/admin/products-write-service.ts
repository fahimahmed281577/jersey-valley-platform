import "server-only";

import type { JerseyCategorySlug } from "@/lib/concepts";
import {
  ADMIN_PREVIEW_SIGNED_URL_TTL_SECONDS,
  buildPrivateImageUri,
  buildPublicImageUrl,
  isAllowedProductImageUrl,
  type ManagedStorageBucket,
  parseManagedStorageReference,
  PRODUCT_IMAGE_PRIVATE_BUCKET,
  PRODUCT_IMAGE_PUBLIC_BUCKET,
} from "@/lib/server/admin/product-media";
import { isValidUuid } from "@/lib/server/admin/products-service";
import { processProductStorageCleanupJobs } from "@/lib/server/admin/storage-cleanup-service";
import {
  getSupabaseServerConfig,
  supabaseRestRequest,
  supabaseStorageCreateSignedUrl,
  supabaseStorageDelete,
  supabaseStorageDownload,
  supabaseStorageUpload,
} from "@/lib/supabase/server";
import { JERSEY_CATEGORIES } from "@/types/catalogue";

export const MAX_PRODUCT_PRICE_BDT = 1_000_000;
const SLUG_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 120;

export type ProductWriteInput = {
  name: string;
  slug: string;
  club: string;
  country: string | null;
  season: string;
  category: JerseyCategorySlug;
  description: string | null;
  price_bdt: number;
  badge: string | null;
  image_url: string | null;
  seo_title: string | null;
  seo_description: string | null;
  is_featured: boolean;
  is_new_arrival: boolean;
};

export type ProductUpdatePatch = Partial<ProductWriteInput>;

export type ProductImageRecord = {
  id: string;
  product_id: string;
  image_url: string;
  alt_text: string;
  sort_order: number;
  is_primary: boolean;
  variant_id: string | null;
  storage_bucket: ManagedStorageBucket | null;
  storage_path: string | null;
  created_at: string;
  /** Short-lived signed URL for private-bucket Admin previews, or `image_url` for public/local assets. */
  preview_url?: string;
};

export type ValidationOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; fieldErrors?: Record<string, string> };

export function slugifyProductName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG_LENGTH);
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asOptionalNullableString(
  value: unknown,
  maxLen: number,
): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: true, value: null };
  if (trimmed.length > maxLen) return { ok: false };
  return { ok: true, value: trimmed };
}

function parsePriceBdt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < 0 || value > MAX_PRODUCT_PRICE_BDT) return null;
  return value;
}

function isCategorySlug(value: string): value is JerseyCategorySlug {
  return (JERSEY_CATEGORIES as readonly string[]).includes(value);
}

export function validateCreateProductInput(
  body: unknown,
  options?: { supabaseUrlOverride?: string },
): ValidationOutcome<ProductWriteInput> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "ADMIN_INVALID_INPUT" };
  }
  const raw = body as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};

  const name = asTrimmedString(raw.name);
  if (name.length < 2 || name.length > 120) {
    fieldErrors.name = "Product name must be between 2 and 120 characters.";
  }

  const rawSlug = asTrimmedString(raw.slug);
  const slug = rawSlug.length > 0 ? rawSlug.toLowerCase() : slugifyProductName(name);
  if (!slug || slug.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(slug)) {
    fieldErrors.slug =
      "Slug must contain lowercase letters, numbers, hyphens, or underscores only.";
  }

  const club = asTrimmedString(raw.club);
  if (club.length < 1 || club.length > 80) {
    fieldErrors.club = "Club or team name is required (max 80 characters).";
  }

  const season = asTrimmedString(raw.season);
  if (season.length < 1 || season.length > 40) {
    fieldErrors.season = "Season is required (max 40 characters).";
  }

  const category = asTrimmedString(raw.category);
  if (!isCategorySlug(category)) {
    fieldErrors.category = "Category must be club, national, or retro.";
  }

  const price = parsePriceBdt(raw.price_bdt);
  if (price === null) {
    fieldErrors.price_bdt = `Price must be a whole BDT amount between 0 and ${MAX_PRODUCT_PRICE_BDT}.`;
  }

  const country = asOptionalNullableString(raw.country, 80);
  if (!country.ok) fieldErrors.country = "Country must be 80 characters or fewer.";

  const description = asOptionalNullableString(raw.description, 2000);
  if (!description.ok) {
    fieldErrors.description = "Description must be 2000 characters or fewer.";
  }

  const badge = asOptionalNullableString(raw.badge, 40);
  if (!badge.ok) fieldErrors.badge = "Badge must be 40 characters or fewer.";

  const seoTitle = asOptionalNullableString(raw.seo_title, 120);
  if (!seoTitle.ok) {
    fieldErrors.seo_title = "SEO title must be 120 characters or fewer.";
  }

  const seoDescription = asOptionalNullableString(raw.seo_description, 320);
  if (!seoDescription.ok) {
    fieldErrors.seo_description =
      "SEO description must be 320 characters or fewer.";
  }

  let imageUrl: string | null = null;
  if (raw.image_url !== undefined && raw.image_url !== null && raw.image_url !== "") {
    const validatedUrl = isAllowedProductImageUrl(
      raw.image_url,
      options?.supabaseUrlOverride,
    );
    if (!validatedUrl) {
      fieldErrors.image_url =
        "Image URL must be a verified local /images/ asset or product-images Storage URL.";
    } else {
      imageUrl = validatedUrl;
    }
  }

  const isFeatured = raw.is_featured === true;
  const isNewArrival = raw.is_new_arrival === true;

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, code: "PRODUCT_VALIDATION_FAILED", fieldErrors };
  }

  return {
    ok: true,
    value: {
      name,
      slug,
      club,
      country: country.ok ? country.value : null,
      season,
      category: category as JerseyCategorySlug,
      description: description.ok ? description.value : null,
      price_bdt: price!,
      badge: badge.ok ? badge.value : null,
      image_url: imageUrl,
      seo_title: seoTitle.ok ? seoTitle.value : null,
      seo_description: seoDescription.ok ? seoDescription.value : null,
      is_featured: isFeatured,
      is_new_arrival: isNewArrival,
    },
  };
}

export function validateUpdateProductInput(
  body: unknown,
  options?: { supabaseUrlOverride?: string },
): ValidationOutcome<ProductUpdatePatch> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "ADMIN_INVALID_INPUT" };
  }
  const raw = body as Record<string, unknown>;
  const patch: ProductUpdatePatch = {};
  const fieldErrors: Record<string, string> = {};

  if ("name" in raw) {
    const name = asTrimmedString(raw.name);
    if (name.length < 2 || name.length > 120) {
      fieldErrors.name = "Product name must be between 2 and 120 characters.";
    } else {
      patch.name = name;
    }
  }

  if ("slug" in raw) {
    const slug = asTrimmedString(raw.slug).toLowerCase();
    if (!slug || slug.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(slug)) {
      fieldErrors.slug =
        "Slug must contain lowercase letters, numbers, hyphens, or underscores only.";
    } else {
      patch.slug = slug;
    }
  }

  if ("club" in raw) {
    const club = asTrimmedString(raw.club);
    if (club.length < 1 || club.length > 80) {
      fieldErrors.club = "Club or team name is required (max 80 characters).";
    } else {
      patch.club = club;
    }
  }

  if ("season" in raw) {
    const season = asTrimmedString(raw.season);
    if (season.length < 1 || season.length > 40) {
      fieldErrors.season = "Season is required (max 40 characters).";
    } else {
      patch.season = season;
    }
  }

  if ("category" in raw) {
    const category = asTrimmedString(raw.category);
    if (!isCategorySlug(category)) {
      fieldErrors.category = "Category must be club, national, or retro.";
    } else {
      patch.category = category;
    }
  }

  if ("price_bdt" in raw) {
    const price = parsePriceBdt(raw.price_bdt);
    if (price === null) {
      fieldErrors.price_bdt = `Price must be a whole BDT amount between 0 and ${MAX_PRODUCT_PRICE_BDT}.`;
    } else {
      patch.price_bdt = price;
    }
  }

  if ("country" in raw) {
    const res = asOptionalNullableString(raw.country, 80);
    if (!res.ok) fieldErrors.country = "Country must be 80 characters or fewer.";
    else patch.country = res.value;
  }

  if ("description" in raw) {
    const res = asOptionalNullableString(raw.description, 2000);
    if (!res.ok) {
      fieldErrors.description = "Description must be 2000 characters or fewer.";
    } else {
      patch.description = res.value;
    }
  }

  if ("badge" in raw) {
    const res = asOptionalNullableString(raw.badge, 40);
    if (!res.ok) fieldErrors.badge = "Badge must be 40 characters or fewer.";
    else patch.badge = res.value;
  }

  if ("seo_title" in raw) {
    const res = asOptionalNullableString(raw.seo_title, 120);
    if (!res.ok) {
      fieldErrors.seo_title = "SEO title must be 120 characters or fewer.";
    } else {
      patch.seo_title = res.value;
    }
  }

  if ("seo_description" in raw) {
    const res = asOptionalNullableString(raw.seo_description, 320);
    if (!res.ok) {
      fieldErrors.seo_description =
        "SEO description must be 320 characters or fewer.";
    } else {
      patch.seo_description = res.value;
    }
  }

  if ("image_url" in raw) {
    // MEDIUM-2: Direct `image_url` patching is rejected so `products.image_url`
    // can never diverge from `product_images` (all primary image updates must
    // execute through the atomic gallery RPC endpoints).
    fieldErrors.image_url =
      "Primary image cannot be patched directly. Use the product image gallery endpoints.";
  }

  if ("is_featured" in raw) {
    if (typeof raw.is_featured !== "boolean") {
      fieldErrors.is_featured = "Featured flag must be a boolean.";
    } else {
      patch.is_featured = raw.is_featured;
    }
  }

  if ("is_new_arrival" in raw) {
    if (typeof raw.is_new_arrival !== "boolean") {
      fieldErrors.is_new_arrival = "New arrival flag must be a boolean.";
    } else {
      patch.is_new_arrival = raw.is_new_arrival;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, code: "PRODUCT_VALIDATION_FAILED", fieldErrors };
  }

  if (Object.keys(patch).length === 0) {
    return { ok: false, code: "PRODUCT_EMPTY_PATCH" };
  }

  return { ok: true, value: patch };
}

export type AdminMutationServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; fieldErrors?: Record<string, string> };

type ProductRowSummary = {
  id: string;
  slug: string;
  name: string;
  club: string;
  season: string;
  category: string;
  price_bdt: number;
  image_url: string | null;
  is_active: boolean;
  archived_at?: string | null;
};

async function fetchProductById(
  productId: string,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  if (!isValidUuid(productId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_PRODUCT_ID" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }
  const res = await supabaseRestRequest<ProductRowSummary[]>(
    `products?id=eq.${encodeURIComponent(productId)}&select=id,slug,name,club,season,category,price_bdt,image_url,is_active,archived_at&limit=1`,
  );
  if (res.error) {
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }
  const row = res.data?.[0];
  if (!row) {
    return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
  }
  return { ok: true, data: row };
}

/**
 * LOW-1: Reads Phase A additive product metadata (`archived_at`, `seo_title`,
 * `seo_description`) for the Admin product editor. Degrades gracefully to nulls
 * if the Phase A SQL migration has not yet been applied to the target database.
 */
export async function fetchAdminProductPhaseAMetadata(
  productId: string,
): Promise<{
  archivedAt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
}> {
  if (!isValidUuid(productId) || !getSupabaseServerConfig()) {
    return { archivedAt: null, seoTitle: null, seoDescription: null };
  }
  const res = await supabaseRestRequest<
    Array<{
      archived_at?: string | null;
      seo_title?: string | null;
      seo_description?: string | null;
    }>
  >(
    `products?id=eq.${encodeURIComponent(productId)}&select=archived_at,seo_title,seo_description&limit=1`,
  );
  if (res.error || !res.data?.[0]) {
    return { archivedAt: null, seoTitle: null, seoDescription: null };
  }
  const row = res.data[0];
  return {
    archivedAt: typeof row.archived_at === "string" ? row.archived_at : null,
    seoTitle: typeof row.seo_title === "string" ? row.seo_title : null,
    seoDescription:
      typeof row.seo_description === "string" ? row.seo_description : null,
  };
}

export async function createAdminProduct(
  input: ProductWriteInput,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }

  // MEDIUM-1: Initial image_url on product creation must be a verified local
  // `/images/...` path (managed Storage uploads occur after product creation
  // under `products/<product_id>/...`).
  if (input.image_url && !input.image_url.startsWith("/images/")) {
    return {
      ok: false,
      status: 400,
      code: "PRODUCT_VALIDATION_FAILED",
      fieldErrors: {
        image_url:
          "Initial image URL on creation must be a verified local /images/ asset. Upload Storage images in the gallery after creation.",
      },
    };
  }

  // MEDIUM-4: Atomic transactional RPC inserts both `public.products` and
  // optional initial `public.product_images` row together, preventing orphans.
  const createdRes = await supabaseRestRequest<ProductRowSummary>(
    "rpc/admin_create_product_with_image",
    {
      method: "POST",
      body: JSON.stringify({
        p_name: input.name,
        p_slug: input.slug,
        p_club: input.club,
        p_country: input.country,
        p_season: input.season,
        p_category: input.category,
        p_description: input.description,
        p_price_bdt: input.price_bdt,
        p_badge: input.badge,
        p_image_url: input.image_url,
        p_seo_title: input.seo_title,
        p_seo_description: input.seo_description,
        p_is_featured: input.is_featured,
        p_is_new_arrival: input.is_new_arrival,
      }),
    },
  );

  if (createdRes.error || !createdRes.data) {
    if (createdRes.postgrestCode === "23505") {
      return {
        ok: false,
        status: 409,
        code: "PRODUCT_SLUG_EXISTS",
        fieldErrors: { slug: "A product with this slug already exists." },
      };
    }
    if (createdRes.postgrestCode === "23514") {
      return {
        ok: false,
        status: 400,
        code: "PRODUCT_VALIDATION_FAILED",
        fieldErrors: { image_url: "Image URL failed database constraint validation." },
      };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, data: createdRes.data };
}

/**
 * Determines which Storage bucket an uploaded image should target based on the
 * product's current publication state:
 * - Active (published) products -> `product-images` (public bucket)
 * - Draft / archived products   -> `product-images-private` (private bucket)
 */
export async function getAdminProductUploadTarget(
  productId: string,
): Promise<
  AdminMutationServiceResult<{
    bucket: ManagedStorageBucket;
    isActive: boolean;
  }>
> {
  const current = await fetchProductById(productId);
  if (!current.ok) return current;
  const isPublished = current.data.is_active && !current.data.archived_at;
  return {
    ok: true,
    data: {
      bucket: isPublished
        ? PRODUCT_IMAGE_PUBLIC_BUCKET
        : PRODUCT_IMAGE_PRIVATE_BUCKET,
      isActive: isPublished,
    },
  };
}

export async function updateAdminProduct(
  productId: string,
  patch: ProductUpdatePatch,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  const current = await fetchProductById(productId);
  if (!current.ok) return current;

  // MEDIUM-2: Defense-in-depth — strip `image_url` even if called programmatically.
  const safePatch: Record<string, unknown> = { ...patch };
  delete safePatch.image_url;

  if (patch.slug && patch.slug !== current.data.slug) {
    const conflict = await supabaseRestRequest<Array<{ id: string }>>(
      `products?slug=eq.${encodeURIComponent(patch.slug)}&id=neq.${encodeURIComponent(productId)}&select=id&limit=1`,
    );
    if (conflict.error) {
      return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
    }
    if (conflict.data && conflict.data.length > 0) {
      return {
        ok: false,
        status: 409,
        code: "PRODUCT_SLUG_EXISTS",
        fieldErrors: { slug: "Another product already uses this slug." },
      };
    }
  }

  const updated = await supabaseRestRequest<ProductRowSummary[]>(
    `products?id=eq.${encodeURIComponent(productId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        ...safePatch,
        updated_at: new Date().toISOString(),
      }),
    },
  );

  if (updated.error) {
    if (updated.postgrestCode === "23505") {
      return {
        ok: false,
        status: 409,
        code: "PRODUCT_SLUG_EXISTS",
        fieldErrors: { slug: "Another product already uses this slug." },
      };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  const row = updated.data?.[0];
  if (!row) {
    return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
  }
  return { ok: true, data: row };
}

type ImageTransitionPayload = {
  id: string;
  new_image_url: string;
  new_storage_bucket: ManagedStorageBucket;
  new_storage_path: string;
};

/**
 * HIGH-1: Atomic two-phase publish workflow:
 * 1. Validate product state and gallery images (no DB mutations yet).
 * 2. Copy ALL private-bucket images to `product-images` (`upsert: true` for
 *    idempotent retries). If ANY download or upload fails, delete ONLY the
 *    newly uploaded public copies and abort (DB remains untouched, zero orphans).
 * 3. Transition ALL `product_images` rows AND set `products.is_active = true`
 *    in ONE atomic transaction via `rpc/admin_publish_product_with_images`.
 *    If the DB transaction fails, delete ONLY the newly uploaded public copies
 *    and keep all private originals intact.
 * 4. Delete old `product-images-private` copies ONLY AFTER the DB commits.
 */
export async function publishAdminProduct(
  productId: string,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  const current = await fetchProductById(productId);
  if (!current.ok) return current;

  const product = current.data;
  if (product.archived_at) {
    return { ok: false, status: 409, code: "PRODUCT_ARCHIVED" };
  }

  if (
    !product.name?.trim() ||
    !product.slug?.trim() ||
    !product.club?.trim() ||
    !product.season?.trim() ||
    typeof product.price_bdt !== "number" ||
    product.price_bdt < 0
  ) {
    return { ok: false, status: 400, code: "PRODUCT_INCOMPLETE_FOR_PUBLISH" };
  }

  const imagesRes = await listAdminProductImagesRaw(productId);
  if (!imagesRes.ok) return imagesRes;

  const primaryRow = imagesRes.data.find((img) => img.is_primary) ?? null;
  if (!primaryRow && !product.image_url) {
    return { ok: false, status: 400, code: "PUBLISH_REQUIRES_PRIMARY_IMAGE" };
  }

  const privateImages = imagesRes.data.filter(
    (img) =>
      img.storage_bucket === PRODUCT_IMAGE_PRIVATE_BUCKET && img.storage_path,
  );

  // Phase 1: Stage all private images into the public bucket before touching DB.
  const uploadedPublicPaths: string[] = [];
  const transitions: ImageTransitionPayload[] = [];

  for (const img of privateImages) {
    const objectPath = img.storage_path!;
    if (!objectPath.startsWith(`products/${productId}/`)) {
      for (const pathToDelete of uploadedPublicPaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 400, code: "IMAGE_STORAGE_PATH_OWNERSHIP_VIOLATION" };
    }

    const downloaded = await supabaseStorageDownload({
      bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
      objectPath,
    });
    if (!downloaded.ok) {
      for (const pathToDelete of uploadedPublicPaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 502, code: "STORAGE_PROMOTE_DOWNLOAD_FAILED" };
    }

    const uploaded = await supabaseStorageUpload({
      bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      objectPath,
      bytes: downloaded.bytes,
      contentType: downloaded.contentType,
      upsert: true,
    });
    if (!uploaded.ok) {
      for (const pathToDelete of uploadedPublicPaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 502, code: "STORAGE_PROMOTE_UPLOAD_FAILED" };
    }

    uploadedPublicPaths.push(objectPath);
    const publicUrl = buildPublicImageUrl(objectPath) ?? uploaded.publicUrl;
    transitions.push({
      id: img.id,
      new_image_url: publicUrl,
      new_storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      new_storage_path: objectPath,
    });
  }

  // Phase 2: Commit all image transitions + activate product in ONE DB transaction.
  const rpc = await supabaseRestRequest<ProductRowSummary>(
    "rpc/admin_publish_product_with_images",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: productId,
        p_image_transitions: transitions,
      }),
    },
  );

  if (rpc.error || !rpc.data) {
    // DB rolled back cleanly: retain private originals and delete newly uploaded public copies.
    for (const pathToDelete of uploadedPublicPaths) {
      await supabaseStorageDelete({
        bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
        objectPath: pathToDelete,
      });
    }
    const msg = rpc.message ?? "";
    if (msg.includes("CLEANUP_IN_PROGRESS_RETRY_PUBLISH")) {
      return { ok: false, status: 409, code: "CLEANUP_IN_PROGRESS_RETRY_PUBLISH" };
    }
    if (msg.includes("PRODUCT_ARCHIVED")) {
      return { ok: false, status: 409, code: "PRODUCT_ARCHIVED" };
    }
    if (msg.includes("PUBLISH_REQUIRES_PRIMARY_IMAGE")) {
      return { ok: false, status: 400, code: "PUBLISH_REQUIRES_PRIMARY_IMAGE" };
    }
    if (msg.includes("PRODUCT_INCOMPLETE_FOR_PUBLISH")) {
      return { ok: false, status: 400, code: "PRODUCT_INCOMPLETE_FOR_PUBLISH" };
    }
    if (msg.includes("PRODUCT_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  // Phase 3: DB committed (including durable cleanup jobs for old private copies).
  // Process those jobs immediately; any transient Storage failure remains durably
  // queued for automatic/Admin retry without corrupting DB state.
  if (uploadedPublicPaths.length > 0) {
    await processProductStorageCleanupJobs({
      productId,
      limit: Math.max(10, uploadedPublicPaths.length),
    });
  }

  return { ok: true, data: rpc.data };
}

/**
 * HIGH-1: Atomic two-phase unpublish / archive workflow:
 * 1. Copy ALL public-bucket images to `product-images-private` (`upsert: true`).
 *    If any copy fails, remove newly uploaded private copies and abort cleanly
 *    (public product & images remain consistent; zero data loss).
 * 2. Transition ALL `product_images` rows AND set `is_active = false` (plus
 *    `archived_at = now()` when archiving) in ONE atomic transaction via
 *    `rpc/admin_deactivate_product_with_images`.
 * 3. Delete old public objects from `product-images` ONLY AFTER DB commits,
 *    genuinely revoking public URL access.
 */
async function deactivateProductAtomically(
  productId: string,
  archive: boolean,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  const current = await fetchProductById(productId);
  if (!current.ok) return current;

  const imagesRes = await listAdminProductImagesRaw(productId);
  if (!imagesRes.ok) return imagesRes;

  const publicImages = imagesRes.data.filter(
    (img) =>
      img.storage_bucket === PRODUCT_IMAGE_PUBLIC_BUCKET && img.storage_path,
  );

  // Phase 1: Stage all public images into private storage before touching DB.
  const uploadedPrivatePaths: string[] = [];
  const transitions: ImageTransitionPayload[] = [];

  for (const img of publicImages) {
    const objectPath = img.storage_path!;
    if (!objectPath.startsWith(`products/${productId}/`)) {
      for (const pathToDelete of uploadedPrivatePaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 400, code: "IMAGE_STORAGE_PATH_OWNERSHIP_VIOLATION" };
    }

    const downloaded = await supabaseStorageDownload({
      bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      objectPath,
    });
    if (!downloaded.ok) {
      for (const pathToDelete of uploadedPrivatePaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 502, code: "STORAGE_DEMOTE_DOWNLOAD_FAILED" };
    }

    const uploaded = await supabaseStorageUpload({
      bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
      objectPath,
      bytes: downloaded.bytes,
      contentType: downloaded.contentType,
      upsert: true,
    });
    if (!uploaded.ok) {
      for (const pathToDelete of uploadedPrivatePaths) {
        await supabaseStorageDelete({
          bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
          objectPath: pathToDelete,
        });
      }
      return { ok: false, status: 502, code: "STORAGE_DEMOTE_UPLOAD_FAILED" };
    }

    uploadedPrivatePaths.push(objectPath);
    transitions.push({
      id: img.id,
      new_image_url: buildPrivateImageUri(objectPath),
      new_storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
      new_storage_path: objectPath,
    });
  }

  // Phase 2: Commit all image transitions + deactivate/archive product in ONE transaction.
  const rpc = await supabaseRestRequest<ProductRowSummary>(
    "rpc/admin_deactivate_product_with_images",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: productId,
        p_archive: archive,
        p_image_transitions: transitions,
      }),
    },
  );

  if (rpc.error || !rpc.data) {
    for (const pathToDelete of uploadedPrivatePaths) {
      await supabaseStorageDelete({
        bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
        objectPath: pathToDelete,
      });
    }
    const msg = rpc.message ?? "";
    if (msg.includes("CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE")) {
      return {
        ok: false,
        status: 409,
        code: "CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE",
      };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  // Phase 3: DB committed (including durable public-revocation cleanup jobs).
  // Run cleanup immediately; any transient Storage deletion failure remains
  // durably tracked in `product_storage_cleanup_jobs` for retry & Admin visibility.
  if (uploadedPrivatePaths.length > 0) {
    await processProductStorageCleanupJobs({
      productId,
      limit: Math.max(10, uploadedPrivatePaths.length),
    });
  }

  return { ok: true, data: rpc.data };
}

export async function unpublishAdminProduct(
  productId: string,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  return deactivateProductAtomically(productId, false);
}

/**
 * Soft-archives a product: sets `is_active = false` and `archived_at = now()`,
 * then moves any public-bucket images back to private storage so archived image
 * bytes are no longer publicly accessible.
 * Never hard-deletes so historical `order_items` foreign keys and snapshots remain intact.
 */
export async function archiveAdminProduct(
  productId: string,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  return deactivateProductAtomically(productId, true);
}

/**
 * Restores a soft-archived product (`archived_at = null`), keeping `is_active = false`
 * so the operator reviews and explicitly publishes it when ready. Images remain
 * safely in `product-images-private` until explicitly published.
 */
export async function restoreAdminProduct(
  productId: string,
): Promise<AdminMutationServiceResult<ProductRowSummary>> {
  const current = await fetchProductById(productId);
  if (!current.ok) return current;

  const updated = await supabaseRestRequest<ProductRowSummary[]>(
    `products?id=eq.${encodeURIComponent(productId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        archived_at: null,
        is_active: false,
        updated_at: new Date().toISOString(),
      }),
    },
  );
  if (updated.error || !updated.data?.[0]) {
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }
  return { ok: true, data: updated.data[0] };
}

async function listAdminProductImagesRaw(
  productId: string,
): Promise<AdminMutationServiceResult<ProductImageRecord[]>> {
  if (!isValidUuid(productId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_PRODUCT_ID" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }
  const res = await supabaseRestRequest<ProductImageRecord[]>(
    `product_images?product_id=eq.${encodeURIComponent(productId)}&select=id,product_id,image_url,alt_text,sort_order,is_primary,variant_id,storage_bucket,storage_path,created_at&order=is_primary.desc,sort_order.asc,created_at.asc`,
  );
  if (res.error) {
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }
  return { ok: true, data: res.data ?? [] };
}

/**
 * Lists gallery images for authenticated Admin inspection, generating short-lived
 * signed URLs (`preview_url`) for private-bucket draft/archived images.
 */
export async function listAdminProductImages(
  productId: string,
): Promise<AdminMutationServiceResult<ProductImageRecord[]>> {
  const raw = await listAdminProductImagesRaw(productId);
  if (!raw.ok) return raw;

  const withPreviews = await Promise.all(
    raw.data.map(async (img): Promise<ProductImageRecord> => {
      if (
        img.storage_bucket === PRODUCT_IMAGE_PRIVATE_BUCKET &&
        img.storage_path
      ) {
        const signed = await supabaseStorageCreateSignedUrl({
          bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
          objectPath: img.storage_path,
          expiresInSeconds: ADMIN_PREVIEW_SIGNED_URL_TTL_SECONDS,
        });
        return {
          ...img,
          preview_url: signed.ok ? signed.signedUrl : "",
        };
      }
      return {
        ...img,
        preview_url: img.image_url,
      };
    }),
  );

  return { ok: true, data: withPreviews };
}

export async function addAdminProductImage(
  productId: string,
  params: {
    image_url: string;
    alt_text?: string;
    is_primary?: boolean;
    variant_id?: string | null;
    storage_bucket?: ManagedStorageBucket | null;
    storage_path?: string | null;
  },
): Promise<AdminMutationServiceResult<ProductImageRecord>> {
  if (!isValidUuid(productId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_PRODUCT_ID" };
  }
  if (params.variant_id && !isValidUuid(params.variant_id)) {
    return { ok: false, status: 400, code: "PRODUCT_IMAGE_INVALID_VARIANT" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const parsedRef = parseManagedStorageReference(params.image_url);
  const storageBucket = params.storage_bucket ?? parsedRef?.bucket ?? null;
  const storagePath = params.storage_path ?? parsedRef?.objectPath ?? null;

  // MEDIUM-1: Enforce strict product ownership of managed Storage paths.
  if (storagePath && !storagePath.startsWith(`products/${productId}/`)) {
    return {
      ok: false,
      status: 400,
      code: "IMAGE_STORAGE_PATH_OWNERSHIP_VIOLATION",
    };
  }

  const rpc = await supabaseRestRequest<ProductImageRecord>(
    "rpc/admin_add_product_image",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: productId,
        p_image_url: params.image_url,
        p_alt_text: (params.alt_text ?? "").trim().slice(0, 200),
        p_is_primary: params.is_primary === true,
        p_variant_id: params.variant_id ?? null,
        p_storage_bucket: storageBucket,
        p_storage_path: storagePath,
      }),
    },
  );

  if (rpc.error || !rpc.data) {
    const msg = rpc.message ?? "";
    if (msg.includes("PRODUCT_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
    }
    if (
      rpc.postgrestCode === "23503" ||
      msg.includes("fk_product_images_variant_ownership")
    ) {
      return { ok: false, status: 400, code: "PRODUCT_IMAGE_INVALID_VARIANT" };
    }
    if (rpc.postgrestCode === "23514") {
      return { ok: false, status: 400, code: "IMAGE_URL_INVALID" };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, data: rpc.data };
}

export async function updateAdminProductImage(
  productId: string,
  imageId: string,
  patch: {
    alt_text?: string;
    sort_order?: number;
    is_primary?: boolean;
  },
): Promise<AdminMutationServiceResult<ProductImageRecord>> {
  if (!isValidUuid(productId) || !isValidUuid(imageId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_ID" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const hasAlt = typeof patch.alt_text === "string";
  const hasSort =
    typeof patch.sort_order === "number" &&
    Number.isInteger(patch.sort_order) &&
    patch.sort_order >= 0;
  const hasPrimary = patch.is_primary === true;

  if (!hasAlt && !hasSort && !hasPrimary) {
    return { ok: false, status: 400, code: "PRODUCT_IMAGE_EMPTY_PATCH" };
  }

  const rpc = await supabaseRestRequest<ProductImageRecord>(
    "rpc/admin_update_product_image",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: productId,
        p_image_id: imageId,
        p_alt_text: hasAlt ? patch.alt_text!.trim().slice(0, 200) : null,
        p_sort_order: hasSort ? patch.sort_order! : null,
        p_is_primary: hasPrimary ? true : null,
      }),
    },
  );

  if (rpc.error || !rpc.data) {
    const msg = rpc.message ?? "";
    if (msg.includes("PRODUCT_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
    }
    if (msg.includes("PRODUCT_IMAGE_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_IMAGE_NOT_FOUND" };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  return { ok: true, data: rpc.data };
}

type DeleteImageRpcResult = {
  deleted_id: string;
  new_primary_url: string | null;
  deleted_storage_bucket: ManagedStorageBucket | null;
  deleted_storage_path: string | null;
  deleted_image_url: string;
};

export async function deleteAdminProductImage(
  productId: string,
  imageId: string,
): Promise<AdminMutationServiceResult<{ deletedId: string; newPrimaryUrl: string | null }>> {
  if (!isValidUuid(productId) || !isValidUuid(imageId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_ID" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const rpc = await supabaseRestRequest<DeleteImageRpcResult>(
    "rpc/admin_delete_product_image",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: productId,
        p_image_id: imageId,
      }),
    },
  );

  if (rpc.error || !rpc.data) {
    const msg = rpc.message ?? "";
    if (msg.includes("CANNOT_DELETE_ONLY_PRIMARY_IMAGE_OF_PUBLISHED_PRODUCT")) {
      return {
        ok: false,
        status: 409,
        code: "CANNOT_DELETE_ONLY_PRIMARY_IMAGE_OF_PUBLISHED_PRODUCT",
      };
    }
    if (msg.includes("PRODUCT_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND" };
    }
    if (msg.includes("PRODUCT_IMAGE_NOT_FOUND")) {
      return { ok: false, status: 404, code: "PRODUCT_IMAGE_NOT_FOUND" };
    }
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  // Process the durably enqueued Storage deletion job immediately; any transient
  // failure stays recoverable in `product_storage_cleanup_jobs`.
  if (rpc.data.deleted_storage_bucket && rpc.data.deleted_storage_path) {
    await processProductStorageCleanupJobs({
      productId,
      limit: 10,
    });
  }

  return {
    ok: true,
    data: {
      deletedId: rpc.data.deleted_id,
      newPrimaryUrl: rpc.data.new_primary_url,
    },
  };
}
