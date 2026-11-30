import "server-only";

import { jsonError } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  buildPrintQueueCsv,
  fetchPrintQueueItems,
} from "@/lib/print-queue-service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "orders:view");
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const includeAllActive = url.searchParams.get("scope") === "all";

  const result = await fetchPrintQueueItems({ includeAllActive });
  if (!result.ok) {
    return jsonError(
      result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502,
      result.error,
    );
  }

  const csv = buildPrintQueueCsv(result.items);
  const filename = includeAllActive
    ? "jersey-valley-packing-queue.csv"
    : "jersey-valley-custom-print-queue.csv";

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
