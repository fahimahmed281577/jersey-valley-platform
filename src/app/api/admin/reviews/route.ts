import "server-only";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { fetchAdminReviews } from "@/lib/reviews-service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "reviews:manage");
  if (!gate.ok) return gate.response;

  const result = await fetchAdminReviews();
  if (!result.ok) {
    return jsonError(
      result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502,
      result.error,
    );
  }

  return jsonOk(result);
}
