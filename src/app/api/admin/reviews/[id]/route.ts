import "server-only";

import { revalidatePath } from "next/cache";
import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  deleteReviewById,
  moderateReviewStatus,
} from "@/lib/reviews-service";
import type { ProductReviewStatus } from "@/types/sales-pack";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "reviews:manage", {
    mutation: true,
    scope: "reviews:moderate",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ID", { message: "Invalid review ID." });
  }

  let body: { status?: unknown };
  try {
    body = (await request.json()) as { status?: unknown };
  } catch {
    return jsonError(400, "INVALID_JSON", { message: "Malformed payload." });
  }

  const status = body.status;
  if (status !== "approved" && status !== "rejected" && status !== "pending") {
    return jsonError(400, "INVALID_STATUS", {
      message: "Status must be approved, rejected, or pending.",
    });
  }

  const res = await moderateReviewStatus(id, status as ProductReviewStatus);
  if (!res.ok) {
    return jsonError(res.status, "REVIEW_UPDATE_FAILED", {
      message: res.error,
    });
  }

  if (res.productSlug) {
    revalidatePath(`/products/${res.productSlug}`);
  }
  revalidatePath("/admin/reviews");

  return jsonOk({ status });
}

export async function DELETE(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "reviews:manage", {
    mutation: true,
    scope: "reviews:delete",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ID", { message: "Invalid review ID." });
  }

  const res = await deleteReviewById(id);
  if (!res.ok) {
    return jsonError(502, "REVIEW_DELETE_FAILED", {
      message: res.error || "Could not delete review.",
    });
  }

  revalidatePath("/admin/reviews");
  return jsonOk({ deleted: true });
}
