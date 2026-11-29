import "server-only";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import {
  getSupabaseServerConfig,
  supabaseRestRequest,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

const ALLOWED_TARGET_STATUSES = new Set(["verified", "rejected"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "order-payment-status");
    if (!gate.ok) {
      return gate.response;
    }

    const { id: rawId } = await context.params;
    const orderId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(orderId)) {
      return jsonError(400, "ADMIN_INVALID_ORDER_ID");
    }

    const parsed = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error);
    }

    const body = parsed.value;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return jsonError(400, "ADMIN_INVALID_INPUT");
    }

    const rawPaymentStatus = (body as { paymentStatus?: unknown }).paymentStatus;
    if (
      typeof rawPaymentStatus !== "string" ||
      !ALLOWED_TARGET_STATUSES.has(rawPaymentStatus)
    ) {
      return jsonError(400, "ADMIN_INVALID_PAYMENT_STATUS");
    }

    if (!getSupabaseServerConfig()) {
      return jsonError(503, "ADMIN_DB_NOT_CONFIGURED");
    }

    const res = await supabaseRestRequest<unknown>(
      "rpc/update_order_payment_status",
      {
        method: "POST",
        body: JSON.stringify({
          p_order_id: orderId,
          p_payment_status: rawPaymentStatus,
        }),
      },
    );

    if (res.error) {
      const msg = (res.message ?? "").toUpperCase();
      if (msg.includes("ORDER_NOT_FOUND")) {
        return jsonError(404, "ORDER_NOT_FOUND");
      }
      return jsonError(502, "ADMIN_DB_UNAVAILABLE");
    }

    return jsonOk({ ok: true, paymentStatus: rawPaymentStatus });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
