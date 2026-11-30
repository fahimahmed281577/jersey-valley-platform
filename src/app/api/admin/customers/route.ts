import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { fetchCustomersDirectory } from "@/lib/customers-service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "customers:view");
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const rawSort = url.searchParams.get("sort");
  const sort =
    rawSort === "most_orders" || rawSort === "highest_spend"
      ? rawSort
      : "newest";
  const page = Number(url.searchParams.get("page") ?? "1") || 1;

  const result = await fetchCustomersDirectory({ q, sort, page, pageSize: 25 });
  if (!result.ok) {
    return jsonError(result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502, result.error);
  }

  return jsonOk(result);
}
