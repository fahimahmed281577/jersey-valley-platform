import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { fetchAnalyticsSummary } from "@/lib/analytics-service";
import type { AnalyticsRange } from "@/types/sales-pack";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "analytics:view");
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const rawRange = url.searchParams.get("range");
  const range: AnalyticsRange =
    rawRange === "7d" || rawRange === "all" ? rawRange : "30d";

  const result = await fetchAnalyticsSummary(range);
  if (!result.ok) {
    return jsonError(
      result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502,
      result.error,
    );
  }

  return jsonOk(result.data);
}
