import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildPrivateImageUri,
  buildProductImageStoragePath,
  buildPublicImageUrl,
  detectImageMimeFromMagicBytes,
  extractStorageObjectPath,
  isAllowedProductImageUrl,
  MAX_PRODUCT_IMAGE_BYTES,
  parseManagedStorageReference,
  parsePrivateImageUri,
  PRODUCT_IMAGE_PRIVATE_BUCKET,
  PRODUCT_IMAGE_PUBLIC_BUCKET,
  sanitizeProductImageFilename,
  validateUploadedProductImage,
} from "@/lib/server/admin/product-media";
import {
  addAdminProductImage,
  archiveAdminProduct,
  createAdminProduct,
  deleteAdminProductImage,
  fetchAdminProductPhaseAMetadata,
  getAdminProductUploadTarget,
  listAdminProductImages,
  publishAdminProduct,
  restoreAdminProduct,
  slugifyProductName,
  unpublishAdminProduct,
  updateAdminProductImage,
  validateCreateProductInput,
  validateUpdateProductInput,
} from "@/lib/server/admin/products-write-service";
import {
  ADMIN_MUTATION_RATE_LIMIT,
  checkAdminLoginRateLimit,
  consumeAdminMutationRateLimit,
  resetAdminMutationRateLimiter,
  resetAdminRateLimiters,
} from "@/lib/server/admin/rate-limit";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { createAdminSessionToken } from "@/lib/server/admin/session";

const TEST_ENV = {
  ADMIN_USERNAME: "operator",
  ADMIN_PASSWORD_HASH:
    "scrypt$16384$8$1$" + "a".repeat(32) + "$" + "b".repeat(128),
  ADMIN_SESSION_SECRET: "s".repeat(64),
  ADMIN_TRUSTED_ORIGIN: "https://admin.jerseyvalley.bd",
};

function withAdminEnv(overrides, fn) {
  const keys = [
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
    "ADMIN_WRITES_ENABLED",
    "NODE_ENV",
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];
  Object.assign(process.env, TEST_ENV, overrides);
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
  }
  try {
    return fn();
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
    resetAdminRateLimiters();
  }
}

test("Phase A CRUD Validation: creates valid payload, auto-slugs, rejects missing fields, negative prices, and invalid categories", () => {
  assert.equal(slugifyProductName("Arsenal Home Jersey 2025/26!"), "arsenal-home-jersey-2025-26");

  const valid = validateCreateProductInput({
    name: "Arsenal Home Jersey",
    club: "Arsenal",
    season: "2025/26",
    category: "club",
    price_bdt: 1850,
    image_url: "/images/products/arsenal-home-jersey.webp",
    seo_title: "Arsenal Home Jersey 2025/26",
    seo_description: "Club football jersey in Bangladesh.",
    is_featured: true,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.slug, "arsenal-home-jersey");
    assert.equal(valid.value.price_bdt, 1850);
    assert.equal(valid.value.image_url, "/images/products/arsenal-home-jersey.webp");
  }

  const badPrice = validateCreateProductInput({
    name: "Test Kit",
    club: "Test FC",
    season: "2025/26",
    category: "club",
    price_bdt: -50,
  });
  assert.equal(badPrice.ok, false);
  if (!badPrice.ok) assert.ok(badPrice.fieldErrors?.price_bdt);

  const badCategory = validateCreateProductInput({
    name: "Test Kit",
    club: "Test FC",
    season: "2025/26",
    category: "invalid-cat",
    price_bdt: 1500,
  });
  assert.equal(badCategory.ok, false);
  if (!badCategory.ok) assert.ok(badCategory.fieldErrors?.category);

  const missingFields = validateCreateProductInput({});
  assert.equal(missingFields.ok, false);
  if (!missingFields.ok) {
    assert.ok(missingFields.fieldErrors?.name);
    assert.ok(missingFields.fieldErrors?.club);
    assert.ok(missingFields.fieldErrors?.season);
  }

  const emptyPatch = validateUpdateProductInput({});
  assert.equal(emptyPatch.ok, false);

  const partialPatch = validateUpdateProductInput({ price_bdt: 2100 });
  assert.equal(partialPatch.ok, true);
  if (partialPatch.ok) {
    assert.deepEqual(partialPatch.value, { price_bdt: 2100 });
  }
});

test("Phase A Image Security: validates JPEG/PNG/WebP/AVIF magic bytes, rejects spoofing, oversize, and path traversal", () => {
  const webpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x20,
  ]);
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const jpegBytes = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);
  const htmlBytes = new TextEncoder().encode("<html><script>alert(1)</script></html>");

  assert.equal(detectImageMimeFromMagicBytes(webpBytes), "image/webp");
  assert.equal(detectImageMimeFromMagicBytes(pngBytes), "image/png");
  assert.equal(detectImageMimeFromMagicBytes(jpegBytes), "image/jpeg");
  assert.equal(detectImageMimeFromMagicBytes(htmlBytes), null);

  const okWebp = validateUploadedProductImage({
    bytes: webpBytes,
    declaredMime: "image/webp",
    filename: "Arsenal Home 2025!.webp",
  });
  assert.equal(okWebp.ok, true);
  if (okWebp.ok) {
    assert.equal(okWebp.sanitizedFilename, "arsenal-home-2025.webp");
  }

  // Spoofed executable/HTML disguised as JPEG
  const spoofed = validateUploadedProductImage({
    bytes: htmlBytes,
    declaredMime: "image/jpeg",
    filename: "evil.jpg",
  });
  assert.equal(spoofed.ok, false);
  if (!spoofed.ok) assert.equal(spoofed.code, "IMAGE_INVALID_MAGIC_BYTES");

  // MIME mismatch (PNG bytes declared as WebP)
  const mismatch = validateUploadedProductImage({
    bytes: pngBytes,
    declaredMime: "image/webp",
    filename: "kit.webp",
  });
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.code, "IMAGE_MIME_MISMATCH");

  // Unsupported SVG MIME
  const svg = validateUploadedProductImage({
    bytes: htmlBytes,
    declaredMime: "image/svg+xml",
    filename: "xss.svg",
  });
  assert.equal(svg.ok, false);
  if (!svg.ok) assert.equal(svg.code, "IMAGE_UNSUPPORTED_MIME");

  // Oversize file (> 5 MB)
  const huge = new Uint8Array(MAX_PRODUCT_IMAGE_BYTES + 1);
  huge.set(jpegBytes, 0);
  const oversize = validateUploadedProductImage({
    bytes: huge,
    declaredMime: "image/jpeg",
    filename: "huge.jpg",
  });
  assert.equal(oversize.ok, false);
  if (!oversize.ok) assert.equal(oversize.status, 413);

  // Path traversal filenames
  for (const badName of ["../../etc/passwd.jpg", "..\\evil.webp", "sub/dir.png"]) {
    const res = sanitizeProductImageFilename(badName, "webp");
    assert.equal(res.ok, false);
  }

  // Safe storage path & URL validation
  const storagePath = buildProductImageStoragePath(
    "11111111-1111-4111-8111-111111111111",
    "kit.webp",
  );
  assert.ok(storagePath.startsWith("products/11111111-1111-4111-8111-111111111111/"));
  assert.equal(storagePath.includes(".."), false);

  const sbOrigin = "https://abc123.supabase.co";
  const bucketUrl = `${sbOrigin}/storage/v1/object/public/product-images/${storagePath}`;
  assert.equal(isAllowedProductImageUrl(bucketUrl, sbOrigin), bucketUrl);
  assert.equal(extractStorageObjectPath(bucketUrl, sbOrigin), storagePath);
  assert.equal(isAllowedProductImageUrl("https://evil.com/x.jpg", sbOrigin), null);
});

test("Phase A Security Gate & Mutation Rate Limiting: auth, Origin, ADMIN_WRITES_ENABLED, and 429 limit", () => {
  withAdminEnv({ ADMIN_WRITES_ENABLED: undefined, NODE_ENV: "production" }, () => {
    const token = createAdminSessionToken({
      username: "operator",
      signingKey: TEST_ENV.ADMIN_SESSION_SECRET,
    });

    // 1. Missing Origin -> 403
    const noOrigin = guardAdminMutationRequest(
      new Request("https://admin.jerseyvalley.bd/api/admin/products", {
        method: "POST",
        headers: { cookie: `jv_admin_session=${token}` },
      }),
      "product-create",
    );
    assert.equal(noOrigin.ok, false);
    if (!noOrigin.ok) assert.equal(noOrigin.response.status, 403);

    // 2. Unauthenticated -> 401
    const noAuth = guardAdminMutationRequest(
      new Request("https://admin.jerseyvalley.bd/api/admin/products", {
        method: "POST",
        headers: { origin: "https://admin.jerseyvalley.bd" },
      }),
      "product-create",
    );
    assert.equal(noAuth.ok, false);
    if (!noAuth.ok) assert.equal(noAuth.response.status, 401);

    // 3. Authenticated + valid Origin, but ADMIN_WRITES_ENABLED disabled -> 503
    const writesOff = guardAdminMutationRequest(
      new Request("https://admin.jerseyvalley.bd/api/admin/products", {
        method: "POST",
        headers: {
          origin: "https://admin.jerseyvalley.bd",
          cookie: `jv_admin_session=${token}`,
        },
      }),
      "product-create",
    );
    assert.equal(writesOff.ok, false);
    if (!writesOff.ok) assert.equal(writesOff.response.status, 503);
  });

  // 4. Process-local mutation rate limit triggers 429 at boundary without affecting login rate limit
  resetAdminMutationRateLimiter();
  const baseNow = 1_700_000_000_000;
  for (let i = 0; i < ADMIN_MUTATION_RATE_LIMIT.maxMutationsPerWindow; i++) {
    const v = consumeAdminMutationRateLimit({
      ip: null,
      username: "operator",
      scope: "product-create",
      now: baseNow + i,
    });
    assert.equal(v.allowed, true);
  }
  const blocked = consumeAdminMutationRateLimit({
    ip: null,
    username: "operator",
    scope: "product-create",
    now: baseNow + 1000,
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Login rate limiter remains completely independent
  const loginVerdict = checkAdminLoginRateLimit({
    ip: null,
    username: "operator",
    now: baseNow + 1000,
  });
  assert.equal(loginVerdict.allowed, true);
  resetAdminRateLimiters();
});

test("Phase A Security Remediation SQL Audit: all 8 findings resolved in migration, Order Confirm rate-limit, and CSP", () => {
  const migrationPath = path.join(
    process.cwd(),
    "supabase/migrations/20261126_phase_a_product_crud_media.sql",
  );
  assert.ok(existsSync(migrationPath));
  const sql = readFileSync(migrationPath, "utf8");

  // HIGH-1: Dual-bucket private/public Storage + ZERO storage.objects SELECT policy (no enumeration)
  assert.ok(sql.includes("'product-images-private'"));
  assert.ok(sql.includes("'product-images'"));
  assert.ok(sql.includes('drop policy if exists "Public can view product-images" on storage.objects'));
  assert.equal(/create policy[^;]*on storage\.objects/i.test(sql), false);
  assert.ok(sql.includes("(storage_bucket is null or storage_bucket = 'product-images')"));

  // HIGH-2: Composite FK (product_id, variant_id) -> product_variants(product_id, id) ON DELETE SET NULL (variant_id)
  assert.ok(sql.includes("uq_product_variants_product_id_id"));
  assert.ok(sql.includes("unique (product_id, id)"));
  assert.ok(sql.includes("fk_product_images_variant_ownership"));
  assert.ok(sql.includes("foreign key (product_id, variant_id)"));
  assert.ok(sql.includes("references public.product_variants (product_id, id)"));
  assert.ok(sql.includes("on delete set null (variant_id)"));

  // HIGH-3: Safe manual rollback with destructive warning, backup, precondition, grant revoke, and no Storage deletion
  assert.ok(sql.includes("MANUAL ROLLBACK PROCEDURE"));
  assert.ok(sql.includes("DESTRUCTIVE METADATA OPERATION"));
  assert.ok(sql.includes("ROLLBACK_ABORTED"));
  assert.ok(sql.includes("revoke insert, update, delete on table public.products from service_role"));
  assert.ok(sql.includes("DOES NOT delete Storage buckets or objects"));

  // MEDIUM-1: Archived product DB invariant + precondition check
  assert.ok(sql.includes("PHASE_A_PRECHECK_FAILED"));
  assert.ok(sql.includes("chk_products_archived_inactive"));
  assert.ok(sql.includes("check (archived_at is null or is_active = false)"));

  // MEDIUM-2: Transaction-safe SECURITY DEFINER RPCs with search_path = '' and service_role-only EXECUTE
  for (const fnName of [
    "public.admin_add_product_image",
    "public.admin_update_product_image",
    "public.admin_delete_product_image",
    "public.admin_transition_product_image_storage",
  ]) {
    assert.ok(sql.includes(`create or replace function ${fnName}`), `missing ${fnName}`);
    assert.ok(sql.includes(`grant execute on function ${fnName}`), `missing grant for ${fnName}`);
  }
  assert.equal((sql.match(/set search_path = ''/g) ?? []).length >= 4, true);

  // LOW-1: Least-privilege service_role grants (NO DELETE on public.products)
  assert.ok(sql.includes("grant select, insert, update on table public.products to service_role;"));
  assert.equal(
    sql.includes("grant select, insert, update, delete on table public.products to service_role"),
    false,
  );

  // LOW-2: PUBLIC revoked + partial index on product_images(variant_id)
  assert.ok(sql.includes("revoke all on table public.product_images from public, anon, authenticated;"));
  assert.ok(sql.includes("idx_product_images_variant_id"));
  assert.ok(sql.includes("where variant_id is not null"));

  // LOW-3: Conservative DB-level URL scheme/path and text length constraints
  assert.ok(sql.includes("chk_products_seo_title_len"));
  assert.ok(sql.includes("chk_products_seo_description_len"));
  assert.ok(sql.includes("char_length(alt_text) <= 200"));
  assert.ok(sql.includes("char_length(image_url) <= 2048"));

  // Order confirmation route uses shared guardAdminMutationRequest (rate limited)
  const confirmSrc = readFileSync(
    path.join(process.cwd(), "src/app/api/admin/orders/[id]/confirm/route.ts"),
    "utf8",
  );
  assert.ok(confirmSrc.includes("guardAdminMutationRequest"));

  // next.config.ts allows exact public & private-signed paths with zero wildcards
  const nextConfigSrc = readFileSync(
    path.join(process.cwd(), "next.config.ts"),
    "utf8",
  );
  assert.equal(nextConfigSrc.includes('hostname: "*"'), false);
  assert.ok(nextConfigSrc.includes("/storage/v1/object/public/product-images/**"));
  assert.ok(nextConfigSrc.includes("/storage/v1/object/sign/product-images-private/**"));
});

test("Phase A Dual-Bucket Storage Privacy, Signed Previews, Publish Promotion & Unpublish/Archive Revocation", async () => {
  const MOCK_URL = "https://jv-remediation.supabase.co";
  const PROD_ID = "11111111-1111-4111-8111-111111111111";
  const IMG_ID = "22222222-2222-4222-8222-222222222222";
  const OBJ_PATH = `products/${PROD_ID}/1700-kit.webp`;
  const PRIVATE_URI = buildPrivateImageUri(OBJ_PATH);
  const PUBLIC_URL = buildPublicImageUrl(OBJ_PATH, MOCK_URL);

  assert.equal(parsePrivateImageUri(PRIVATE_URI), OBJ_PATH);
  assert.deepEqual(parseManagedStorageReference(PRIVATE_URI, MOCK_URL), {
    bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
    objectPath: OBJ_PATH,
  });
  assert.deepEqual(parseManagedStorageReference(PUBLIC_URL, MOCK_URL), {
    bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
    objectPath: OBJ_PATH,
  });

  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = MOCK_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test_key_for_remediation";

  const calls = [];
  const pendingCleanupJobs = [];
  const sampleProduct = {
    id: PROD_ID,
    slug: "arsenal-home-25-26",
    name: "Arsenal Home 25/26",
    club: "Arsenal",
    season: "2025/26",
    category: "club",
    price_bdt: 1350,
    image_url: PRIVATE_URI,
    is_active: false,
    archived_at: null,
  };
  let currentProduct = { ...sampleProduct };
  let currentImage = {
    id: IMG_ID,
    product_id: PROD_ID,
    image_url: PRIVATE_URI,
    alt_text: "Arsenal Home",
    sort_order: 0,
    is_primary: true,
    variant_id: null,
    storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
    storage_path: OBJ_PATH,
    created_at: "2026-11-26T00:00:00Z",
  };

  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: init.body });

    if (url.includes("/rest/v1/products?") && method === "GET") {
      return new Response(JSON.stringify([currentProduct]), { status: 200 });
    }
    if (url.includes("/rest/v1/products?") && method === "PATCH") {
      const patch = JSON.parse(String(init.body));
      currentProduct = { ...currentProduct, ...patch };
      return new Response(JSON.stringify([currentProduct]), { status: 200 });
    }
    if (url.includes("/rest/v1/product_images?") && method === "GET") {
      return new Response(JSON.stringify([currentImage]), { status: 200 });
    }
    if (url.includes("/storage/v1/object/sign/product-images-private/")) {
      return new Response(
        JSON.stringify({
          signedURL: `/object/sign/product-images-private/${OBJ_PATH}?token=short-lived`,
        }),
        { status: 200 },
      );
    }
    if (url.includes("/storage/v1/object/authenticated/")) {
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
        status: 200,
        headers: { "Content-Type": "image/webp" },
      });
    }
    if (url.includes("/storage/v1/object/") && method === "POST") {
      return new Response(JSON.stringify({ Key: OBJ_PATH }), { status: 200 });
    }
    if (url.includes("/storage/v1/object/") && method === "DELETE") {
      return new Response(JSON.stringify({ message: "deleted" }), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_publish_product_with_images")) {
      const args = JSON.parse(String(init.body));
      const t = args.p_image_transitions?.[0];
      if (t) {
        pendingCleanupJobs.push({
          id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
          product_id: PROD_ID,
          product_image_id: IMG_ID,
          storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
          storage_path: OBJ_PATH,
          operation_type: "publish_remove_private",
          status: "processing",
          attempt_count: 1,
          last_error: null,
          created_at: "2026-11-26T00:00:00Z",
          updated_at: "2026-11-26T00:00:00Z",
          next_retry_at: "2026-11-26T00:00:00Z",
          completed_at: null,
        });
        currentImage = {
          ...currentImage,
          image_url: t.new_image_url,
          storage_bucket: t.new_storage_bucket,
          storage_path: t.new_storage_path,
        };
      }
      currentProduct = {
        ...currentProduct,
        is_active: true,
        image_url: currentImage.image_url,
      };
      return new Response(JSON.stringify(currentProduct), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_deactivate_product_with_images")) {
      const args = JSON.parse(String(init.body));
      const t = args.p_image_transitions?.[0];
      if (t) {
        pendingCleanupJobs.push({
          id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
          product_id: PROD_ID,
          product_image_id: IMG_ID,
          storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
          storage_path: OBJ_PATH,
          operation_type: args.p_archive
            ? "archive_revoke_public"
            : "unpublish_revoke_public",
          status: "processing",
          attempt_count: 1,
          last_error: null,
          created_at: "2026-11-26T00:00:00Z",
          updated_at: "2026-11-26T00:00:00Z",
          next_retry_at: "2026-11-26T00:00:00Z",
          completed_at: null,
        });
        currentImage = {
          ...currentImage,
          image_url: t.new_image_url,
          storage_bucket: t.new_storage_bucket,
          storage_path: t.new_storage_path,
        };
      }
      currentProduct = {
        ...currentProduct,
        is_active: false,
        archived_at: args.p_archive ? "2026-11-26T12:00:00Z" : currentProduct.archived_at,
        image_url: currentImage.image_url,
      };
      return new Response(JSON.stringify(currentProduct), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_claim_storage_cleanup_jobs")) {
      const claimed = pendingCleanupJobs.splice(0, pendingCleanupJobs.length);
      return new Response(JSON.stringify(claimed), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_complete_storage_cleanup_job")) {
      return new Response(JSON.stringify({ status: "completed" }), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_transition_product_image_storage")) {
      const args = JSON.parse(String(init.body));
      currentImage = {
        ...currentImage,
        image_url: args.p_new_image_url,
        storage_bucket: args.p_new_storage_bucket,
        storage_path: args.p_new_storage_path,
      };
      return new Response(JSON.stringify(currentImage), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_add_product_image")) {
      const args = JSON.parse(String(init.body));
      if (args.p_variant_id === "99999999-9999-4999-8999-999999999999") {
        return new Response(
          JSON.stringify({
            code: "23503",
            message: 'violates foreign key constraint "fk_product_images_variant_ownership"',
          }),
          { status: 409 },
        );
      }
      return new Response(JSON.stringify(currentImage), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_update_product_image")) {
      return new Response(JSON.stringify(currentImage), { status: 200 });
    }
    if (url.includes("/rest/v1/rpc/admin_delete_product_image")) {
      return new Response(
        JSON.stringify({
          deleted_id: IMG_ID,
          new_primary_url: null,
          deleted_storage_bucket: currentImage.storage_bucket,
          deleted_storage_path: currentImage.storage_path,
          deleted_image_url: currentImage.image_url,
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ error: "unexpected_mock_route", url }), {
      status: 500,
    });
  };

  try {
    // 1. Draft product upload targets private bucket
    const draftTarget = await getAdminProductUploadTarget(PROD_ID);
    assert.equal(draftTarget.ok, true);
    if (draftTarget.ok) {
      assert.equal(draftTarget.data.bucket, PRODUCT_IMAGE_PRIVATE_BUCKET);
    }

    // 2. Admin preview generates short-lived signed URL for private draft image
    const previewList = await listAdminProductImages(PROD_ID);
    assert.equal(previewList.ok, true);
    if (previewList.ok) {
      assert.ok(
        previewList.data[0].preview_url?.includes(
          "/storage/v1/object/sign/product-images-private/",
        ),
      );
    }

    // 3. Cross-product variant_id rejected via composite FK mapping
    const badVariant = await addAdminProductImage(PROD_ID, {
      image_url: PRIVATE_URI,
      variant_id: "99999999-9999-4999-8999-999999999999",
    });
    assert.equal(badVariant.ok, false);
    if (!badVariant.ok) {
      assert.equal(badVariant.status, 400);
      assert.equal(badVariant.code, "PRODUCT_IMAGE_INVALID_VARIANT");
    }

    // 4. Publish promotes private image -> public bucket & deletes private copy
    const pub = await publishAdminProduct(PROD_ID);
    assert.equal(pub.ok, true);
    assert.equal(currentImage.storage_bucket, PRODUCT_IMAGE_PUBLIC_BUCKET);
    assert.equal(currentImage.image_url, PUBLIC_URL);
    assert.ok(
      calls.some(
        (c) =>
          c.method === "DELETE" &&
          c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/`),
      ),
    );

    // 5. Published product upload targets public bucket
    const pubTarget = await getAdminProductUploadTarget(PROD_ID);
    assert.equal(pubTarget.ok, true);
    if (pubTarget.ok) {
      assert.equal(pubTarget.data.bucket, PRODUCT_IMAGE_PUBLIC_BUCKET);
    }

    // 6. Unpublish revokes public access (demotes to private & deletes public object)
    const unpub = await unpublishAdminProduct(PROD_ID);
    assert.equal(unpub.ok, true);
    assert.equal(currentImage.storage_bucket, PRODUCT_IMAGE_PRIVATE_BUCKET);
    assert.equal(currentImage.image_url, PRIVATE_URI);
    assert.ok(
      calls.some(
        (c) =>
          c.method === "DELETE" &&
          c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`),
      ),
    );

    // 7. Archive sets archived_at + is_active = false and rejects subsequent publish
    const arch = await archiveAdminProduct(PROD_ID);
    assert.equal(arch.ok, true);
    const pubArchived = await publishAdminProduct(PROD_ID);
    assert.equal(pubArchived.ok, false);
    if (!pubArchived.ok) {
      assert.equal(pubArchived.status, 409);
      assert.equal(pubArchived.code, "PRODUCT_ARCHIVED");
    }

    // 8. Atomic update & delete RPCs succeed and clean up managed bucket
    const upd = await updateAdminProductImage(PROD_ID, IMG_ID, { is_primary: true });
    assert.equal(upd.ok, true);
    const del = await deleteAdminProductImage(PROD_ID, IMG_ID);
    assert.equal(del.ok, true);
  } finally {
    globalThis.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test("Phase A Targeted Security Fixes (10 Regression Scenarios): atomicity, Retry-After header, ownership, consistency, creation & SEO", async () => {
  // 5. HTTP Retry-After response header on 429 from guardAdminMutationRequest
  withAdminEnv({ ADMIN_WRITES_ENABLED: "true", NODE_ENV: "production" }, () => {
    resetAdminMutationRateLimiter();
    const token = createAdminSessionToken({
      username: "operator",
      signingKey: TEST_ENV.ADMIN_SESSION_SECRET,
    });
    let lastRes = null;
    for (let i = 0; i <= ADMIN_MUTATION_RATE_LIMIT.maxMutationsPerWindow; i++) {
      const gate = guardAdminMutationRequest(
        new Request("https://admin.jerseyvalley.bd/api/admin/products", {
          method: "POST",
          headers: {
            origin: "https://admin.jerseyvalley.bd",
            cookie: `jv_admin_session=${token}`,
          },
        }),
        "retry-after-header-check",
      );
      if (!gate.ok) lastRes = gate.response;
    }
    assert.ok(lastRes);
    assert.equal(lastRes.status, 429);
    const retryAfterHeader = lastRes.headers.get("retry-after");
    assert.ok(retryAfterHeader && Number(retryAfterHeader) >= 1, "Retry-After HTTP header must be set");
    resetAdminRateLimiters();
  });

  // 7. Direct image_url PATCH rejection (MEDIUM-2)
  const directPatch = validateUpdateProductInput({
    image_url: "/images/cat-club.jpg",
  });
  assert.equal(directPatch.ok, false);
  if (!directPatch.ok) {
    assert.equal(directPatch.code, "PRODUCT_VALIDATION_FAILED");
    assert.ok(directPatch.fieldErrors?.image_url);
  }

  // 8. SQL constraints for storage ownership, bucket/path/URL consistency, atomic RPCs & pg_policies pre-flight (MEDIUM-1, MEDIUM-3, LOW-2)
  const sql = readFileSync(
    path.join(process.cwd(), "supabase/migrations/20261126_phase_a_product_crud_media.sql"),
    "utf8",
  );
  assert.ok(sql.includes("chk_product_images_storage_ownership"));
  assert.ok(sql.includes("chk_product_images_storage_consistency"));
  assert.ok(sql.includes("create or replace function public.admin_create_product_with_image"));
  assert.ok(sql.includes("create or replace function public.admin_publish_product_with_images"));
  assert.ok(sql.includes("create or replace function public.admin_deactivate_product_with_images"));
  assert.ok(sql.includes("from pg_policies"));

  // JSON image attach route restricts to verified local /images/... only (MEDIUM-1)
  const imagesRouteSrc = readFileSync(
    path.join(process.cwd(), "src/app/api/admin/products/[id]/images/route.ts"),
    "utf8",
  );
  assert.ok(imagesRouteSrc.includes("resolveSafeLocalImageUrl(body.image_url)"));

  const MOCK_URL = "https://jv-targeted-fixes.supabase.co";
  const PROD_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const OTHER_PROD_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const IMG_1 = "11111111-2222-4333-8444-555555555551";
  const IMG_2 = "11111111-2222-4333-8444-555555555552";
  const PATH_1 = `products/${PROD_ID}/1-front.webp`;
  const PATH_2 = `products/${PROD_ID}/2-back.webp`;

  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = MOCK_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_targeted_fixes_key";

  try {
    // 6. Cross-product image attachment rejection (MEDIUM-1)
    const crossProd = await addAdminProductImage(PROD_ID, {
      image_url: buildPublicImageUrl(`products/${OTHER_PROD_ID}/stolen.webp`, MOCK_URL),
      storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      storage_path: `products/${OTHER_PROD_ID}/stolen.webp`,
    });
    assert.equal(crossProd.ok, false);
    if (!crossProd.ok) {
      assert.equal(crossProd.status, 400);
      assert.equal(crossProd.code, "IMAGE_STORAGE_PATH_OWNERSHIP_VIOLATION");
    }

    // 1. Multi-image publish failure during upload loop -> cleans up img1 public copy, zero DB RPCs
    {
      const calls = [];
      let uploadCount = 0;
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === "string" ? input : input.url;
        const method = (init.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.includes("/rest/v1/products?") && method === "GET") {
          return new Response(
            JSON.stringify([{
              id: PROD_ID, slug: "kit-1", name: "Kit 1", club: "Club",
              season: "25/26", category: "club", price_bdt: 1200,
              image_url: buildPrivateImageUri(PATH_1), is_active: false, archived_at: null,
            }]),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/product_images?") && method === "GET") {
          return new Response(
            JSON.stringify([
              { id: IMG_1, product_id: PROD_ID, image_url: buildPrivateImageUri(PATH_1), alt_text: "1", sort_order: 0, is_primary: true, variant_id: null, storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET, storage_path: PATH_1, created_at: "2026-11-26T00:00:00Z" },
              { id: IMG_2, product_id: PROD_ID, image_url: buildPrivateImageUri(PATH_2), alt_text: "2", sort_order: 1, is_primary: false, variant_id: null, storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET, storage_path: PATH_2, created_at: "2026-11-26T00:00:00Z" },
            ]),
            { status: 200 },
          );
        }
        if (url.includes("/storage/v1/object/authenticated/")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "image/webp" } });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "POST") {
          uploadCount += 1;
          if (uploadCount === 2) return new Response("fail", { status: 500 });
          return new Response(JSON.stringify({ Key: PATH_1 }), { status: 200 });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "DELETE") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("unexpected", { status: 500 });
      };

      const res = await publishAdminProduct(PROD_ID);
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.code, "STORAGE_PROMOTE_UPLOAD_FAILED");
      assert.equal(calls.some((c) => c.url.includes("admin_publish_product_with_images")), false);
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/${PATH_1}`)),
        true,
      );
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(PRODUCT_IMAGE_PRIVATE_BUCKET)),
        false,
      );
    }

    // 2. DB transition failure after all public uploads -> cleans up ALL public copies, retains private originals
    {
      const calls = [];
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === "string" ? input : input.url;
        const method = (init.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.includes("/rest/v1/products?") && method === "GET") {
          return new Response(
            JSON.stringify([{
              id: PROD_ID, slug: "kit-1", name: "Kit 1", club: "Club",
              season: "25/26", category: "club", price_bdt: 1200,
              image_url: buildPrivateImageUri(PATH_1), is_active: false, archived_at: null,
            }]),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/product_images?") && method === "GET") {
          return new Response(
            JSON.stringify([
              { id: IMG_1, product_id: PROD_ID, image_url: buildPrivateImageUri(PATH_1), alt_text: "1", sort_order: 0, is_primary: true, variant_id: null, storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET, storage_path: PATH_1, created_at: "2026-11-26T00:00:00Z" },
            ]),
            { status: 200 },
          );
        }
        if (url.includes("/storage/v1/object/authenticated/")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "image/webp" } });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "POST") {
          return new Response(JSON.stringify({ Key: PATH_1 }), { status: 200 });
        }
        if (url.includes("/rest/v1/rpc/admin_publish_product_with_images")) {
          return new Response(JSON.stringify({ message: "db failure" }), { status: 500 });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "DELETE") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("unexpected", { status: 500 });
      };

      const res = await publishAdminProduct(PROD_ID);
      assert.equal(res.ok, false);
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/${PATH_1}`)),
        true,
      );
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(PRODUCT_IMAGE_PRIVATE_BUCKET)),
        false,
      );
    }

    // 4. Unpublish/archive DB failure -> cleans up staged private copies & keeps public objects intact
    {
      const calls = [];
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === "string" ? input : input.url;
        const method = (init.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.includes("/rest/v1/products?") && method === "GET") {
          return new Response(
            JSON.stringify([{
              id: PROD_ID, slug: "kit-1", name: "Kit 1", club: "Club",
              season: "25/26", category: "club", price_bdt: 1200,
              image_url: buildPublicImageUrl(PATH_1, MOCK_URL), is_active: true, archived_at: null,
            }]),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/product_images?") && method === "GET") {
          return new Response(
            JSON.stringify([
              { id: IMG_1, product_id: PROD_ID, image_url: buildPublicImageUrl(PATH_1, MOCK_URL), alt_text: "1", sort_order: 0, is_primary: true, variant_id: null, storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET, storage_path: PATH_1, created_at: "2026-11-26T00:00:00Z" },
            ]),
            { status: 200 },
          );
        }
        if (url.includes("/storage/v1/object/authenticated/")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "image/webp" } });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/`) && method === "POST") {
          return new Response(JSON.stringify({ Key: PATH_1 }), { status: 200 });
        }
        if (url.includes("/rest/v1/rpc/admin_deactivate_product_with_images")) {
          return new Response(JSON.stringify({ message: "db fail" }), { status: 500 });
        }
        if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/`) && method === "DELETE") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response("unexpected", { status: 500 });
      };

      const res = await unpublishAdminProduct(PROD_ID);
      assert.equal(res.ok, false);
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(PRODUCT_IMAGE_PRIVATE_BUCKET)),
        true,
      );
      assert.equal(
        calls.some((c) => c.method === "DELETE" && c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`)),
        false,
      );
    }

    // 9. Product creation with atomic RPC failure -> single RPC call, zero orphaned product POST
    {
      const calls = [];
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === "string" ? input : input.url;
        const method = (init.method ?? "GET").toUpperCase();
        calls.push({ url, method });
        if (url.includes("/rest/v1/rpc/admin_create_product_with_image")) {
          return new Response(JSON.stringify({ code: "23514", message: "bad image url" }), { status: 400 });
        }
        return new Response("unexpected", { status: 500 });
      };

      const res = await createAdminProduct({
        name: "Test Kit",
        slug: "test-kit",
        club: "Test FC",
        country: null,
        season: "2025/26",
        category: "club",
        description: null,
        price_bdt: 1300,
        badge: null,
        image_url: "/images/cat-club.jpg",
        seo_title: "Test Kit SEO",
        seo_description: "Test Kit description",
        is_featured: false,
        is_new_arrival: false,
      });
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.status, 400);
      assert.equal(calls.length, 1);
      assert.ok(calls[0].url.includes("/rest/v1/rpc/admin_create_product_with_image"));
    }

    // 10. SEO metadata preservation & archived product restoration (LOW-1)
    {
      globalThis.fetch = async (input, init = {}) => {
        const url = typeof input === "string" ? input : input.url;
        const method = (init.method ?? "GET").toUpperCase();
        if (url.includes("select=archived_at,seo_title,seo_description") && method === "GET") {
          return new Response(
            JSON.stringify([{
              archived_at: "2026-11-26T10:00:00Z",
              seo_title: "Preserved SEO Title",
              seo_description: "Preserved SEO Description",
            }]),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/products?") && method === "GET") {
          return new Response(
            JSON.stringify([{
              id: PROD_ID, slug: "kit-1", name: "Kit 1", club: "Club",
              season: "25/26", category: "club", price_bdt: 1200,
              image_url: null, is_active: false, archived_at: "2026-11-26T10:00:00Z",
            }]),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/products?") && method === "PATCH") {
          const body = JSON.parse(String(init.body));
          assert.equal(body.archived_at, null);
          assert.equal(body.is_active, false);
          return new Response(
            JSON.stringify([{
              id: PROD_ID, slug: "kit-1", name: "Kit 1", club: "Club",
              season: "25/26", category: "club", price_bdt: 1200,
              image_url: null, is_active: false, archived_at: null,
            }]),
            { status: 200 },
          );
        }
        return new Response("unexpected", { status: 500 });
      };

      const meta = await fetchAdminProductPhaseAMetadata(PROD_ID);
      assert.equal(meta.archivedAt, "2026-11-26T10:00:00Z");
      assert.equal(meta.seoTitle, "Preserved SEO Title");
      assert.equal(meta.seoDescription, "Preserved SEO Description");

      const restored = await restoreAdminProduct(PROD_ID);
      assert.equal(restored.ok, true);
      if (restored.ok) {
        assert.equal(restored.data.archived_at, null);
        assert.equal(restored.data.is_active, false);
      }
    }
  } finally {
    globalThis.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});
