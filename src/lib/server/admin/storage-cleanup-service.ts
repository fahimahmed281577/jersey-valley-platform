import "server-only";

import {
  PRODUCT_IMAGE_PRIVATE_BUCKET,
  PRODUCT_IMAGE_PUBLIC_BUCKET,
} from "@/lib/server/admin/product-media";
import { isValidUuid } from "@/lib/server/admin/products-service";
import {
  getSupabaseServerConfig,
  supabaseRestRequest,
  supabaseStorageDelete,
} from "@/lib/supabase/server";
import type {
  StorageCleanupJobRecord,
  StorageCleanupJobStatus,
  StorageCleanupOperationType,
} from "@/types/admin";

export type {
  StorageCleanupJobRecord,
  StorageCleanupJobStatus,
  StorageCleanupOperationType,
};

export const MAX_STORAGE_CLEANUP_ATTEMPTS = 5;
export const CLEANUP_BASE_BACKOFF_SECONDS = 30;
export const CLEANUP_MAX_BACKOFF_SECONDS = 3600;

export type StorageCleanupSummary = {
  pendingCount: number;
  failedCount: number;
  jobs: StorageCleanupJobRecord[];
};

export type ProcessCleanupOutcome = {
  ok: true;
  claimedCount: number;
  completedCount: number;
  failedCount: number;
  requeuedCount: number;
} | {
  ok: false;
  status: number;
  code: string;
};

const VALID_BUCKETS = new Set<string>([
  PRODUCT_IMAGE_PUBLIC_BUCKET,
  PRODUCT_IMAGE_PRIVATE_BUCKET,
]);

/**
 * Exponential backoff with hard upper bound: 30s, 60s, 120s, 240s, 480s... capped at 1h.
 */
export function computeCleanupBackoffSeconds(attemptCount: number): number {
  const safeAttempt = Number.isInteger(attemptCount) && attemptCount > 0 ? attemptCount : 1;
  const delay = CLEANUP_BASE_BACKOFF_SECONDS * 2 ** (safeAttempt - 1);
  return Math.min(CLEANUP_MAX_BACKOFF_SECONDS, delay);
}

/**
 * Validates that a claimed cleanup job targets an allowed managed bucket and
 * an object path strictly owned by `job.product_id` (no traversal, no cross-product paths).
 */
export function isValidCleanupJobTarget(job: {
  product_id: string;
  storage_bucket: string;
  storage_path: string;
}): boolean {
  if (!isValidUuid(job.product_id)) return false;
  if (!VALID_BUCKETS.has(job.storage_bucket)) return false;
  const cleanPath = job.storage_path?.trim() ?? "";
  if (!cleanPath || cleanPath.length > 512) return false;
  if (cleanPath.includes("..") || cleanPath.includes("\\")) return false;
  return cleanPath.startsWith(`products/${job.product_id.toLowerCase()}/`);
}

function sanitizeCleanupError(raw: string): string {
  return raw
    .replace(/\b(sb_secret|sb_publishable|eyJ)[A-Za-z0-9_\-.]{8,}/g, "[redacted]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

/**
 * Claims due cleanup jobs via `FOR UPDATE SKIP LOCKED` (`admin_claim_storage_cleanup_jobs`),
 * validates bucket + product ownership, deletes objects from Supabase Storage
 * (treating 404 already-deleted as success), and updates job state durably.
 */
export async function processProductStorageCleanupJobs(options: {
  productId?: string;
  limit?: number;
  includeFailed?: boolean;
  nowMs?: number;
} = {}): Promise<ProcessCleanupOutcome> {
  if (options.productId && !isValidUuid(options.productId)) {
    return { ok: false, status: 400, code: "ADMIN_INVALID_PRODUCT_ID" };
  }
  if (!getSupabaseServerConfig()) {
    return { ok: false, status: 503, code: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const claimRes = await supabaseRestRequest<StorageCleanupJobRecord[]>(
    "rpc/admin_claim_storage_cleanup_jobs",
    {
      method: "POST",
      body: JSON.stringify({
        p_product_id: options.productId ?? null,
        p_limit: Math.max(1, Math.min(50, Math.floor(options.limit ?? 10))),
        p_include_failed: options.includeFailed === true,
      }),
    },
  );

  if (claimRes.error) {
    return { ok: false, status: 502, code: "ADMIN_DB_UNAVAILABLE" };
  }

  const claimed = Array.isArray(claimRes.data) ? claimRes.data : [];
  let completedCount = 0;
  let failedCount = 0;
  let requeuedCount = 0;
  const nowMs = options.nowMs ?? Date.now();

  for (const job of claimed) {
    // Defense-in-depth: never process a completed job or a cross-product path.
    if (job.status === "completed") continue;

    if (!isValidCleanupJobTarget(job)) {
      await supabaseRestRequest("rpc/admin_fail_storage_cleanup_job", {
        method: "POST",
        body: JSON.stringify({
          p_job_id: job.id,
          p_error: "CROSS_PRODUCT_STORAGE_PATH_REJECTED",
          p_next_retry_at: new Date(nowMs + CLEANUP_MAX_BACKOFF_SECONDS * 1000).toISOString(),
          p_mark_failed: true,
        }),
      });
      failedCount += 1;
      continue;
    }

    // supabaseStorageDelete treats 404 (already deleted) as { ok: true, status: 404 }.
    const del = await supabaseStorageDelete({
      bucket: job.storage_bucket,
      objectPath: job.storage_path,
    });

    if (del.ok) {
      const done = await supabaseRestRequest("rpc/admin_complete_storage_cleanup_job", {
        method: "POST",
        body: JSON.stringify({ p_job_id: job.id }),
      });
      if (!done.error) {
        completedCount += 1;
      }
      continue;
    }

    const exhausted = job.attempt_count >= MAX_STORAGE_CLEANUP_ATTEMPTS;
    const backoffSec = computeCleanupBackoffSeconds(job.attempt_count);
    const nextRetryIso = new Date(nowMs + backoffSec * 1000).toISOString();
    const errorMsg = sanitizeCleanupError(
      `STORAGE_DELETE_FAILED_HTTP_${del.status}`,
    );

    await supabaseRestRequest("rpc/admin_fail_storage_cleanup_job", {
      method: "POST",
      body: JSON.stringify({
        p_job_id: job.id,
        p_error: errorMsg,
        p_next_retry_at: nextRetryIso,
        p_mark_failed: exhausted,
      }),
    });

    if (exhausted) {
      failedCount += 1;
    } else {
      requeuedCount += 1;
    }
  }

  return {
    ok: true,
    claimedCount: claimed.length,
    completedCount,
    failedCount,
    requeuedCount,
  };
}

/**
 * Lists unresolved (pending, processing, failed) cleanup jobs for an Admin product view.
 * Degrades gracefully to empty summary if the Phase A migration is not yet applied.
 */
export async function listProductStorageCleanupJobs(
  productId: string,
): Promise<StorageCleanupSummary> {
  if (!isValidUuid(productId) || !getSupabaseServerConfig()) {
    return { pendingCount: 0, failedCount: 0, jobs: [] };
  }

  const res = await supabaseRestRequest<StorageCleanupJobRecord[]>(
    `product_storage_cleanup_jobs?product_id=eq.${encodeURIComponent(productId)}&status=in.(pending,processing,failed)&select=id,product_id,product_image_id,storage_bucket,storage_path,operation_type,status,attempt_count,last_error,created_at,updated_at,next_retry_at,completed_at&order=created_at.desc&limit=50`,
  );

  if (res.error || !Array.isArray(res.data)) {
    return { pendingCount: 0, failedCount: 0, jobs: [] };
  }

  const jobs = res.data;
  const pendingCount = jobs.filter(
    (j) => j.status === "pending" || j.status === "processing",
  ).length;
  const failedCount = jobs.filter((j) => j.status === "failed").length;

  return { pendingCount, failedCount, jobs };
}
