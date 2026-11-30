import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { fetchIncompleteOrders } from "@/lib/incomplete-orders-service";
import type { IncompleteOrderStatus } from "@/types/operations";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "orders:view");
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status") ?? "all";
  const status =
    rawStatus === "open" ||
    rawStatus === "contacted" ||
    rawStatus === "recovered" ||
    rawStatus === "dismissed"
      ? (rawStatus as IncompleteOrderStatus)
      : "all";
  const search = url.searchParams.get("q") ?? "";

  const result = await fetchIncompleteOrders({ status, search });
  if (!result.ok) {
    return jsonError(
      result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502,
      result.error,
    );
  }

  return jsonOk(result);
}
