import "server-only";

import { jsonError } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  buildCustomersCsv,
  fetchCustomersDirectory,
} from "@/lib/customers-service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "customers:view");
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const result = await fetchCustomersDirectory({ q, page: 1, pageSize: 200 });
  if (!result.ok) {
    return jsonError(result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502, result.error);
  }

  const csv = buildCustomersCsv(result.customers);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="jersey-valley-customers.csv"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
