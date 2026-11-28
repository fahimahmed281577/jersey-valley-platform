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

function safeErrorForRpcMessage(message: string | null | undefined): string {
  const text = (message ?? "").toUpperCase();
  if (text.includes("ORDER_NOT_FOUND")) return "ORDER_NOT_FOUND";
  if (text.includes("INVALID_ORDER_STATE")) return "ORDER_NOT_ELIGIBLE";
  if (text.includes("INSUFFICIENT_STOCK")) return "INSUFFICIENT_STOCK";
  if (text.includes("VARIANT_NOT_FOUND")) return "VARIANT_NOT_FOUND";
  return "RPC_FAILED";
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "order-confirm");
    if (!gate.ok) {
      return gate.response;
    }

    const { id: rawId } = await context.params;
    const orderId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(orderId)) {
      return jsonError(400, "ADMIN_INVALID_ORDER_ID");
    }

    // Bounded body: empty or {} only.
    let bodyValue: unknown = {};
    const contentLength = request.headers.get("content-length");
    if (contentLength !== null && contentLength.trim() !== "0") {
      const parsed = await readJsonBody(request, {
        maxBytes: ADMIN_MAX_BODY_BYTES,
      });
      if (!parsed.ok) {
        return jsonError(parsed.status, parsed.error);
      }
      bodyValue = parsed.value;
    }

    if (
      typeof bodyValue !== "object" ||
      bodyValue === null ||
      Array.isArray(bodyValue) ||
      Object.keys(bodyValue as Record<string, unknown>).length > 0
    ) {
      return jsonError(400, "ADMIN_INVALID_INPUT");
    }

    if (!getSupabaseServerConfig()) {
      return jsonError(503, "ADMIN_DB_NOT_CONFIGURED");
    }

    const res = await supabaseRestRequest<unknown>("rpc/confirm_order_and_deduct_stock", {
      method: "POST",
      body: JSON.stringify({ p_order_id: orderId }),
    });

    if (res.error) {
      const safe = safeErrorForRpcMessage(res.message);
      if (safe === "ORDER_NOT_FOUND") {
        return jsonError(404, "ORDER_NOT_FOUND");
      }
      if (safe === "ORDER_NOT_ELIGIBLE") {
        return jsonError(409, "ORDER_NOT_ELIGIBLE");
      }
      if (safe === "INSUFFICIENT_STOCK") {
        return jsonError(409, "INSUFFICIENT_STOCK");
      }
      return jsonError(502, "ADMIN_DB_UNAVAILABLE");
    }

    const payload =
      Array.isArray(res.data) ? res.data[0] : res.data;
    const status =
      payload && typeof payload === "object"
        ? (payload as { status?: unknown }).status
        : null;

    if (status === "already_confirmed" || status === "already_deducted") {
      return jsonError(409, "ORDER_ALREADY_CONFIRMED");
    }

    if (status !== "confirmed") {
      return jsonError(502, "ADMIN_DB_UNAVAILABLE");
    }

    return jsonOk({ ok: true, status: "confirmed" });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
