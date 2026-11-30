import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { dispatchOrderToCourier } from "@/lib/courier-service";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "orders:manage", {
    mutation: true,
    scope: "orders:courier",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ORDER_ID", { message: "Invalid order ID." });
  }

  let body: {
    mode?: unknown;
    courierName?: unknown;
    trackingCode?: unknown;
    markShipped?: unknown;
  };
  try {
    body = (await request.json()) as {
      mode?: unknown;
      courierName?: unknown;
      trackingCode?: unknown;
      markShipped?: unknown;
    };
  } catch {
    return jsonError(400, "INVALID_JSON", { message: "Malformed request payload." });
  }

  const mode = body.mode;
  if (mode !== "steadfast" && mode !== "manual" && mode !== "refresh") {
    return jsonError(400, "INVALID_COURIER_MODE", {
      message: "Mode must be steadfast, manual, or refresh.",
    });
  }

  const result = await dispatchOrderToCourier({
    orderId: id,
    mode,
    courierName: typeof body.courierName === "string" ? body.courierName : undefined,
    trackingCode: typeof body.trackingCode === "string" ? body.trackingCode : undefined,
    markShipped: body.markShipped !== false,
  });

  if (!result.ok) {
    return jsonError(result.status, "COURIER_DISPATCH_FAILED", {
      message: result.error,
    });
  }

  return jsonOk({
    courier: {
      courierName: result.courierName,
      courierConsignmentId: result.courierConsignmentId,
      courierTrackingCode: result.courierTrackingCode,
      courierStatus: result.courierStatus,
      courierDispatchedAt: result.courierDispatchedAt,
    },
    orderStatus: result.orderStatus,
  });
}
