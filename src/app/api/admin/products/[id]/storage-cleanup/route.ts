import "server-only";

import { guardAdminRequest } from "@/lib/server/admin/guard";
import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { isValidUuid } from "@/lib/server/admin/products-service";
import {
  listProductStorageCleanupJobs,
  processProductStorageCleanupJobs,
} from "@/lib/server/admin/storage-cleanup-service";

export const runtime = "nodejs";

/**
 * Authenticated Admin inspection of pending/failed Storage cleanup jobs for a product.
 * Never exposed publicly; `Cache-Control: private, no-store`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = guardAdminRequest(request, { mutation: false });
    if (!auth.ok) {
      return jsonError(auth.status, auth.code);
    }

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const summary = await listProductStorageCleanupJobs(productId);
    return jsonOk({ ok: true, ...summary });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}

/**
 * Guarded Admin action to retry eligible pending/failed Storage cleanup jobs for a product.
 * Enforces Admin HMAC session, strict Origin check, `ADMIN_WRITES_ENABLED`, and rate limit.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(
      request,
      "product-storage-cleanup-retry",
    );
    if (!gate.ok) return gate.response;

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const result = await processProductStorageCleanupJobs({
      productId,
      limit: 20,
      includeFailed: true,
    });
    if (!result.ok) {
      return jsonError(result.status, result.code);
    }

    const summary = await listProductStorageCleanupJobs(productId);
    return jsonOk({
      ok: true,
      processed: {
        claimedCount: result.claimedCount,
        completedCount: result.completedCount,
        failedCount: result.failedCount,
        requeuedCount: result.requeuedCount,
      },
      ...summary,
    });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
