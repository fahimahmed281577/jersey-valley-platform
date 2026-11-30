import "server-only";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  isValidUuid,
  VALID_ORDER_STATUSES,
} from "@/lib/server/admin/orders-service";
import {
  getSupabaseServerConfig,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import type { OrderStatus } from "@/types/order";

export const runtime = "nodejs";

function safeRpcError(message: string | null | undefined): {
  status: number;
  code: string;
} {
  const upper = (message ?? "").toUpperCase();
  if (upper.includes("ORDER_NOT_FOUND")) {
    return { status: 404, code: "ORDER_NOT_FOUND" };
  }
  if (upper.includes("INSUFFICIENT_STOCK")) {
    return { status: 409, code: "INSUFFICIENT_STOCK" };
  }
  if (upper.includes("INVALID_ORDER_TRANSITION")) {
    return { status: 409, code: "INVALID_ORDER_TRANSITION" };
  }
  if (upper.includes("VARIANT_NOT_FOUND")) {
    return { status: 409, code: "VARIANT_NOT_FOUND" };
  }
  return { status: 502, code: "ADMIN_DB_UNAVAILABLE" };
}

/**
 * Full Order Lifecycle Transition Endpoint (`POST /api/admin/order-status`).
 * Enforces:
 * - `503 FAIL CLOSED`, CSRF Origin, live session verification
 * - `orders:manage` RBAC permission (`403 ADMIN_PERMISSION_DENIED` otherwise)
 * - `ADMIN_WRITES_ENABLED` kill-switch & mutation rate limit
 * - Atomic `public.transition_order_status(...)` RPC with idempotent stock deduction/restore
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const gate = await guardAdminApiPermission(request, "orders:manage", {
      mutation: true,
      scope: "order-status",
    });
    if (!gate.ok) {
      return gate.response;
    }

    const parsed = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error);
    }

    const body =
      parsed.value &&
      typeof parsed.value === "object" &&
      !Array.isArray(parsed.value)
        ? (parsed.value as Record<string, unknown>)
        : null;
    if (!body) {
      return jsonError(400, "ADMIN_INVALID_INPUT");
    }

    const orderId =
      typeof body.orderId === "string" ? body.orderId.trim().toLowerCase() : "";
    const targetStatus =
      typeof body.status === "string" ? body.status.trim() : "";
    const cancelReason =
      typeof body.cancelReason === "string"
        ? body.cancelReason.trim().slice(0, 300)
        : null;
    const trackingNumber =
      typeof body.trackingNumber === "string"
        ? body.trackingNumber.trim().slice(0, 100)
        : null;

    if (!isValidUuid(orderId)) {
      return jsonError(400, "ADMIN_INVALID_ORDER_ID");
    }
    if (!(VALID_ORDER_STATUSES as readonly string[]).includes(targetStatus)) {
      return jsonError(400, "ADMIN_INVALID_ORDER_STATUS");
    }

    if (!getSupabaseServerConfig()) {
      return jsonError(503, "ADMIN_DB_NOT_CONFIGURED");
    }

    const res = await supabaseRestRequest<unknown>(
      "rpc/transition_order_status",
      {
        method: "POST",
        body: JSON.stringify({
          p_order_id: orderId,
          p_target_status: targetStatus as OrderStatus,
          p_cancel_reason: cancelReason || null,
          p_tracking_number: trackingNumber || null,
        }),
      },
    );

    if (res.error) {
      if (res.postgrestCode === "PGRST202") {
        return jsonError(503, "ORDER_LIFECYCLE_MIGRATION_REQUIRED");
      }
      const mapped = safeRpcError(res.message);
      return jsonError(mapped.status, mapped.code);
    }

    const payload = Array.isArray(res.data) ? res.data[0] : res.data;
    const record =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : null;

    return jsonOk({
      ok: true,
      orderId,
      status:
        typeof record?.order_status === "string"
          ? record.order_status
          : targetStatus,
      stockDeducted: record?.stock_deducted === true,
      stockAction:
        typeof record?.stock_action === "string" ? record.stock_action : "none",
    });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
