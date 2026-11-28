import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  GET as getStorageCleanup,
  POST as postStorageCleanup,
} from "@/app/api/admin/products/[id]/storage-cleanup/route";
import {
  buildPrivateImageUri,
  buildPublicImageUrl,
  PRODUCT_IMAGE_PRIVATE_BUCKET,
  PRODUCT_IMAGE_PUBLIC_BUCKET,
} from "@/lib/server/admin/product-media";
import {
  publishAdminProduct,
  unpublishAdminProduct,
} from "@/lib/server/admin/products-write-service";
import { createAdminSessionToken } from "@/lib/server/admin/session";
import {
  CLEANUP_BASE_BACKOFF_SECONDS,
  CLEANUP_MAX_BACKOFF_SECONDS,
  computeCleanupBackoffSeconds,
  isValidCleanupJobTarget,
  MAX_STORAGE_CLEANUP_ATTEMPTS,
  processProductStorageCleanupJobs,
} from "@/lib/server/admin/storage-cleanup-service";

const MOCK_URL = "https://jv-cleanup-qa.supabase.co";
const PROD_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PROD_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";
const TEST_ENV = {
  ADMIN_USERNAME: "operator",
  ADMIN_PASSWORD_HASH:
    "scrypt$16384$8$1$" + "a".repeat(32) + "$" + "b".repeat(128),
  ADMIN_SESSION_SECRET: "s".repeat(64),
  ADMIN_TRUSTED_ORIGIN: "https://admin.jerseyvalley.bd",
};

function withEnv(overrides, fn) {
  const keys = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
    "ADMIN_WRITES_ENABLED",
    "NODE_ENV",
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];
  Object.assign(process.env, TEST_ENV, {
    NEXT_PUBLIC_SUPABASE_URL: MOCK_URL,
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_cleanup_test_key",
  });
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === "function") {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test("1, 2, 3, 8, 9, 10, 12 (SQL): Durable outbox schema, atomic enqueue, SKIP LOCKED, RLS, ownership, and rollback", () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261126_phase_a_product_crud_media.sql",
    ),
    "utf8",
  );

  // Outbox table, deduplication unique index, RLS with ZERO public policies, least-privilege grants
  assert.ok(sql.includes("create table if not exists public.product_storage_cleanup_jobs"));
  assert.ok(sql.includes("uq_storage_cleanup_jobs_active_object"));
  assert.ok(sql.includes("alter table public.product_storage_cleanup_jobs enable row level security"));
  assert.ok(sql.includes("revoke all on table public.product_storage_cleanup_jobs from public, anon, authenticated"));
  assert.ok(sql.includes("grant select, insert, update on table public.product_storage_cleanup_jobs to service_role"));
  assert.equal(/create policy[^;]*on public\.product_storage_cleanup_jobs/i.test(sql), false);

  // 1 & 2: Atomic enqueue inside unpublish, archive, publish, and image delete RPCs
  assert.ok(sql.includes("'unpublish_revoke_public'"));
  assert.ok(sql.includes("'archive_revoke_public'"));
  assert.ok(sql.includes("'publish_remove_private'"));
  assert.ok(sql.includes("'image_delete'"));

  // 8 & 12: Concurrency-safe FOR UPDATE SKIP LOCKED + excludes completed jobs
  assert.ok(sql.includes("create or replace function public.admin_claim_storage_cleanup_jobs"));
  assert.ok(sql.includes("for update skip locked"));
  assert.ok(sql.includes("create or replace function public.admin_complete_storage_cleanup_job"));
  assert.ok(sql.includes("create or replace function public.admin_fail_storage_cleanup_job"));

  // 9: Cross-product ownership enforced on cleanup jobs table
  assert.ok(sql.includes("storage_path like ('products/' || product_id::text || '/%')"));

  // Rollback drops cleanup RPCs and table cleanly
  assert.ok(sql.includes("drop function if exists public.admin_claim_storage_cleanup_jobs"));
  assert.ok(sql.includes("drop table if exists public.product_storage_cleanup_jobs"));
});

test("4, 5, 6, 7, 8, 9, 12 (Worker): completion, recoverable retry, exponential backoff, 404 success, concurrency, ownership & completed skip", async () => {
  // 6: Exponential backoff verification
  assert.equal(computeCleanupBackoffSeconds(1), CLEANUP_BASE_BACKOFF_SECONDS);
  assert.equal(computeCleanupBackoffSeconds(2), CLEANUP_BASE_BACKOFF_SECONDS * 2);
  assert.equal(computeCleanupBackoffSeconds(3), CLEANUP_BASE_BACKOFF_SECONDS * 4);
  assert.equal(computeCleanupBackoffSeconds(20), CLEANUP_MAX_BACKOFF_SECONDS);

  // 9: Ownership helper validation
  assert.equal(
    isValidCleanupJobTarget({
      product_id: PROD_ID,
      storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      storage_path: `products/${PROD_ID}/kit.webp`,
    }),
    true,
  );
  assert.equal(
    isValidCleanupJobTarget({
      product_id: PROD_ID,
      storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
      storage_path: `products/${OTHER_PROD_ID}/stolen.webp`,
    }),
    false,
  );

  const origFetch = globalThis.fetch;
  const fixedNow = 1_700_000_000_000;

  await withEnv({}, async () => {
    try {
      // 4: Successful deletion marks job completed
      {
        const calls = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          calls.push({ url, method, body: init.body });
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            return new Response(
              JSON.stringify([{
                id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${PROD_ID}/a.webp`,
                operation_type: "unpublish_revoke_public",
                status: "processing", attempt_count: 1, last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (url.includes("admin_complete_storage_cleanup_job")) {
            return new Response(JSON.stringify({ id: JOB_ID, status: "completed" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow });
        assert.equal(out.ok, true);
        if (out.ok) {
          assert.equal(out.completedCount, 1);
          assert.equal(out.failedCount, 0);
        }
        assert.ok(calls.some((c) => c.url.includes("admin_complete_storage_cleanup_job")));
      }

      // 7: Already-deleted object (404) treated as success
      {
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            return new Response(
              JSON.stringify([{
                id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${PROD_ID}/gone.webp`,
                operation_type: "archive_revoke_public",
                status: "processing", attempt_count: 1, last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            return new Response("not found", { status: 404 });
          }
          if (url.includes("admin_complete_storage_cleanup_job")) {
            return new Response(JSON.stringify({ id: JOB_ID, status: "completed" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow });
        assert.equal(out.ok, true);
        if (out.ok) assert.equal(out.completedCount, 1);
      }

      // 5 & 6: Failed Storage deletion requeues with exponential backoff until MAX_STORAGE_CLEANUP_ATTEMPTS
      {
        let failPayload = null;
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            return new Response(
              JSON.stringify([{
                id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${PROD_ID}/retry.webp`,
                operation_type: "unpublish_revoke_public",
                status: "processing", attempt_count: 2, last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            return new Response("upstream error", { status: 503 });
          }
          if (url.includes("admin_fail_storage_cleanup_job")) {
            failPayload = JSON.parse(String(init.body));
            return new Response(JSON.stringify({ id: JOB_ID, status: "pending" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow });
        assert.equal(out.ok, true);
        if (out.ok) {
          assert.equal(out.requeuedCount, 1);
          assert.equal(out.failedCount, 0);
        }
        assert.equal(failPayload.p_mark_failed, false);
        assert.equal(
          failPayload.p_next_retry_at,
          new Date(fixedNow + 60 * 1000).toISOString(),
        );
      }

      // 5 (exhausted): Marks permanently failed at MAX_STORAGE_CLEANUP_ATTEMPTS
      {
        let failPayload = null;
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            return new Response(
              JSON.stringify([{
                id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${PROD_ID}/exhausted.webp`,
                operation_type: "unpublish_revoke_public",
                status: "processing", attempt_count: MAX_STORAGE_CLEANUP_ATTEMPTS,
                last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            return new Response("upstream error", { status: 500 });
          }
          if (url.includes("admin_fail_storage_cleanup_job")) {
            failPayload = JSON.parse(String(init.body));
            return new Response(JSON.stringify({ id: JOB_ID, status: "failed" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow });
        assert.equal(out.ok, true);
        if (out.ok) assert.equal(out.failedCount, 1);
        assert.equal(failPayload.p_mark_failed, true);
      }

      // 9: Cross-product object deletion is rejected WITHOUT calling Storage DELETE
      {
        const calls = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          calls.push({ url, method, body: init.body });
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            return new Response(
              JSON.stringify([{
                id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${OTHER_PROD_ID}/victim.webp`,
                operation_type: "image_delete",
                status: "processing", attempt_count: 1, last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("admin_fail_storage_cleanup_job")) {
            return new Response(JSON.stringify({ id: JOB_ID, status: "failed" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow });
        assert.equal(out.ok, true);
        if (out.ok) assert.equal(out.failedCount, 1);
        assert.equal(calls.some((c) => c.url.includes("/storage/v1/object/")), false);
      }

      // 8 & 12: Concurrent worker gets 0 jobs; completed job is never deleted again
      {
        let claimedOnce = false;
        const deleteCalls = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            if (!claimedOnce) {
              claimedOnce = true;
              return new Response(
                JSON.stringify([{
                  id: JOB_ID, product_id: PROD_ID, product_image_id: null,
                  storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET,
                  storage_path: `products/${PROD_ID}/done.webp`,
                  operation_type: "publish_remove_private",
                  status: "completed", attempt_count: 1, last_error: null,
                  created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                  next_retry_at: "2026-11-26T00:00:00Z", completed_at: "2026-11-26T00:00:01Z",
                }]),
                { status: 200 },
              );
            }
            return new Response(JSON.stringify([]), { status: 200 });
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            deleteCalls.push(url);
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const [w1, w2] = await Promise.all([
          processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow }),
          processProductStorageCleanupJobs({ productId: PROD_ID, nowMs: fixedNow }),
        ]);
        assert.equal(w1.ok, true);
        assert.equal(w2.ok, true);
        if (w2.ok) assert.equal(w2.claimedCount, 0);
        assert.equal(deleteCalls.length, 0);
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

test("10 & 11 (API Security): Unauthorized users blocked and Admin retry respects ADMIN_WRITES_ENABLED", async () => {
  await withEnv({ ADMIN_WRITES_ENABLED: undefined, NODE_ENV: "production" }, async () => {
    // 10a: Unauthenticated GET -> 401
    const unauthGet = await getStorageCleanup(
      new Request(`https://admin.jerseyvalley.bd/api/admin/products/${PROD_ID}/storage-cleanup`),
      { params: Promise.resolve({ id: PROD_ID }) },
    );
    assert.equal(unauthGet.status, 401);

    // 10b: Unauthenticated POST -> 401
    const unauthPost = await postStorageCleanup(
      new Request(`https://admin.jerseyvalley.bd/api/admin/products/${PROD_ID}/storage-cleanup`, {
        method: "POST",
        headers: { origin: "https://admin.jerseyvalley.bd" },
      }),
      { params: Promise.resolve({ id: PROD_ID }) },
    );
    assert.equal(unauthPost.status, 401);

    // 11: Authenticated POST with valid Origin, but ADMIN_WRITES_ENABLED disabled -> 503
    const token = createAdminSessionToken({
      username: "operator",
      signingKey: TEST_ENV.ADMIN_SESSION_SECRET,
    });
    const disabledPost = await postStorageCleanup(
      new Request(`https://admin.jerseyvalley.bd/api/admin/products/${PROD_ID}/storage-cleanup`, {
        method: "POST",
        headers: {
          origin: "https://admin.jerseyvalley.bd",
          cookie: `jv_admin_session=${token}`,
        },
      }),
      { params: Promise.resolve({ id: PROD_ID }) },
    );
    assert.equal(disabledPost.status, 503);
    const body = await disabledPost.json();
    assert.equal(body.error, "ADMIN_WRITES_DISABLED");
  });
});

test("Final Remediation (9 Regression Scenarios): supersede opposite transitions, active exclusion, concurrent 409, attempt cap 20, ON DELETE RESTRICT & rollback guard", async () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261126_phase_a_product_crud_media.sql",
    ),
    "utf8",
  );

  // 1 & 2: Both publish and deactivate RPCs lock matching pending/processing/failed jobs
  // in deterministic `order by j.id asc` + `for update` (eliminating READ COMMITTED TOCTOU),
  // abort on `processing`, and supersede by locked ID (`where id = v_cleanup_job.id`).
  assert.equal(
    (sql.match(/for v_cleanup_job in/g) ?? []).length,
    2,
  );
  assert.equal(
    (sql.match(/and j\.status in \('pending', 'processing', 'failed'\)/g) ?? []).length,
    2,
  );
  assert.equal(
    (sql.match(/order by j\.id asc\s+for update/g) ?? []).length,
    2,
  );
  assert.equal(
    (sql.match(/where id = v_cleanup_job\.id;/g) ?? []).length,
    2,
  );
  assert.equal(
    (sql.match(/last_error = 'SUPERSEDED_BY_OPPOSITE_TRANSITION'/g) ?? []).length,
    2,
  );
  assert.ok(sql.includes("CLEANUP_IN_PROGRESS_RETRY_PUBLISH"));
  assert.ok(sql.includes("CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE"));

  // 3: Active product_images paths excluded in admin_claim_storage_cleanup_jobs
  assert.ok(sql.includes("and not exists ("));
  assert.ok(sql.includes("from public.product_images pi"));
  assert.ok(sql.includes("and pi.storage_bucket = j.storage_bucket"));
  assert.ok(sql.includes("and pi.storage_path = j.storage_path"));

  // 5: Attempt count 20 eligibility guard + capped increment
  assert.ok(sql.includes("and j.attempt_count < 20"));
  assert.ok(sql.includes("attempt_count = least(target.attempt_count + 1, 20)"));

  // 7: Product deletion restricted while unresolved cleanup jobs exist
  assert.ok(
    sql.includes("product_id uuid not null references public.products(id) on delete restrict"),
  );
  assert.equal(
    sql.includes("product_id uuid not null references public.products(id) on delete cascade") &&
      sql.indexOf("product_storage_cleanup_jobs") <
        sql.lastIndexOf("product_id uuid not null references public.products(id) on delete cascade"),
    false,
  );

  // 8: Rollback Step R1 aborts when unresolved cleanup jobs exist
  assert.ok(sql.includes("v_unresolved_cleanup integer"));
  assert.ok(sql.includes("unresolved Storage cleanup job(s) exist"));

  const origFetch = globalThis.fetch;
  const IMG_ID = "44444444-4444-4444-8444-444444444444";
  const OBJ_PATH = `products/${PROD_ID}/repub.webp`;

  await withEnv({}, async () => {
    try {
      // 4a: Concurrent processing public-revoke job blocks republish with 409 & cleans up staged public upload
      {
        const calls = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          calls.push({ url, method });
          if (url.includes("/rest/v1/products?") && method === "GET") {
            return new Response(
              JSON.stringify([{
                id: PROD_ID, slug: "kit-race", name: "Kit Race", club: "Club",
                season: "25/26", category: "club", price_bdt: 1300,
                image_url: buildPrivateImageUri(OBJ_PATH), is_active: false, archived_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/rest/v1/product_images?") && method === "GET") {
            return new Response(
              JSON.stringify([{
                id: IMG_ID, product_id: PROD_ID, image_url: buildPrivateImageUri(OBJ_PATH),
                alt_text: "Kit", sort_order: 0, is_primary: true, variant_id: null,
                storage_bucket: PRODUCT_IMAGE_PRIVATE_BUCKET, storage_path: OBJ_PATH,
                created_at: "2026-11-26T00:00:00Z",
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/authenticated/")) {
            return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "image/webp" } });
          }
          if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "POST") {
            return new Response(JSON.stringify({ Key: OBJ_PATH }), { status: 200 });
          }
          if (url.includes("/rest/v1/rpc/admin_publish_product_with_images")) {
            return new Response(
              JSON.stringify({ message: "CLEANUP_IN_PROGRESS_RETRY_PUBLISH" }),
              { status: 409 },
            );
          }
          if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/`) && method === "DELETE") {
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const res = await publishAdminProduct(PROD_ID);
        assert.equal(res.ok, false);
        if (!res.ok) {
          assert.equal(res.status, 409);
          assert.equal(res.code, "CLEANUP_IN_PROGRESS_RETRY_PUBLISH");
        }
        assert.ok(
          calls.some(
            (c) =>
              c.method === "DELETE" &&
              c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PUBLIC_BUCKET}/${OBJ_PATH}`),
          ),
        );
      }

      // 4b: Concurrent processing private-remove job blocks deactivate with 409 & cleans up staged private upload
      {
        const calls = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          calls.push({ url, method });
          if (url.includes("/rest/v1/products?") && method === "GET") {
            return new Response(
              JSON.stringify([{
                id: PROD_ID, slug: "kit-race", name: "Kit Race", club: "Club",
                season: "25/26", category: "club", price_bdt: 1300,
                image_url: buildPublicImageUrl(OBJ_PATH, MOCK_URL), is_active: true, archived_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/rest/v1/product_images?") && method === "GET") {
            return new Response(
              JSON.stringify([{
                id: IMG_ID, product_id: PROD_ID, image_url: buildPublicImageUrl(OBJ_PATH, MOCK_URL),
                alt_text: "Kit", sort_order: 0, is_primary: true, variant_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET, storage_path: OBJ_PATH,
                created_at: "2026-11-26T00:00:00Z",
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/authenticated/")) {
            return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "Content-Type": "image/webp" } });
          }
          if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/`) && method === "POST") {
            return new Response(JSON.stringify({ Key: OBJ_PATH }), { status: 200 });
          }
          if (url.includes("/rest/v1/rpc/admin_deactivate_product_with_images")) {
            return new Response(
              JSON.stringify({ message: "CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE" }),
              { status: 409 },
            );
          }
          if (url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/`) && method === "DELETE") {
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const res = await unpublishAdminProduct(PROD_ID);
        assert.equal(res.ok, false);
        if (!res.ok) {
          assert.equal(res.status, 409);
          assert.equal(res.code, "CLEANUP_IN_PROGRESS_RETRY_DEACTIVATE");
        }
        assert.ok(
          calls.some(
            (c) =>
              c.method === "DELETE" &&
              c.url.includes(`/storage/v1/object/${PRODUCT_IMAGE_PRIVATE_BUCKET}/${OBJ_PATH}`),
          ),
        );
      }

      // 6 & 9: Other due jobs continue processing when a max-attempt (20) job or superseded job exists
      {
        const OTHER_JOB_ID = "55555555-5555-4555-8555-555555555555";
        const deletedPaths = [];
        globalThis.fetch = async (input, init = {}) => {
          const url = typeof input === "string" ? input : input.url;
          const method = (init.method ?? "GET").toUpperCase();
          if (url.includes("admin_claim_storage_cleanup_jobs")) {
            // DB excludes attempt_count >= 20 and completed/superseded jobs; returns only eligible due job
            return new Response(
              JSON.stringify([{
                id: OTHER_JOB_ID, product_id: PROD_ID, product_image_id: null,
                storage_bucket: PRODUCT_IMAGE_PUBLIC_BUCKET,
                storage_path: `products/${PROD_ID}/other-due.webp`,
                operation_type: "image_delete",
                status: "processing", attempt_count: 1, last_error: null,
                created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z",
                next_retry_at: "2026-11-26T00:00:00Z", completed_at: null,
              }]),
              { status: 200 },
            );
          }
          if (url.includes("/storage/v1/object/") && method === "DELETE") {
            deletedPaths.push(url);
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          }
          if (url.includes("admin_complete_storage_cleanup_job")) {
            return new Response(JSON.stringify({ id: OTHER_JOB_ID, status: "completed" }), { status: 200 });
          }
          return new Response("unexpected", { status: 500 });
        };

        const out = await processProductStorageCleanupJobs({ productId: PROD_ID });
        assert.equal(out.ok, true);
        if (out.ok) {
          assert.equal(out.claimedCount, 1);
          assert.equal(out.completedCount, 1);
        }
        assert.equal(deletedPaths.length, 1);
        assert.ok(deletedPaths[0].includes("other-due.webp"));
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
