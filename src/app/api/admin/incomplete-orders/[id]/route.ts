import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { updateIncompleteOrderStatus } from "@/lib/incomplete-orders-service";
import type { IncompleteOrderStatus } from "@/types/operations";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "orders:manage", {
    mutation: true,
    scope: "incomplete-orders:manage",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ID", { message: "Invalid incomplete order ID." });
  }

  let body: { status?: unknown; adminNote?: unknown };
  try {
    body = (await request.json()) as { status?: unknown; adminNote?: unknown };
  } catch {
    return jsonError(400, "INVALID_JSON", { message: "Malformed request payload." });
  }

  const status = body.status;
  if (
    status !== "open" &&
    status !== "contacted" &&
    status !== "recovered" &&
    status !== "dismissed"
  ) {
    return jsonError(400, "INVALID_STATUS", {
      message: "Status must be open, contacted, recovered, or dismissed.",
    });
  }

  const result = await updateIncompleteOrderStatus({
    id,
    status: status as IncompleteOrderStatus,
    adminNote: typeof body.adminNote === "string" ? body.adminNote : undefined,
  });

  if (!result.ok) {
    return jsonError(result.status, "INCOMPLETE_ORDER_UPDATE_FAILED", {
      message: result.error,
    });
  }

  return jsonOk({ record: result.record });
}
