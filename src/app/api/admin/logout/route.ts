import "server-only";

import { getAdminConfig } from "@/lib/server/admin/config";
import { checkMutationOrigin } from "@/lib/server/admin/guard";
import { clearAdminSession } from "@/lib/server/admin/login-service";
import { jsonError, jsonOk } from "@/lib/server/admin/http";

export const runtime = "nodejs";

// Idempotent: no session is required or inspected, only the origin matters.
export async function POST(request: Request): Promise<Response> {
  try {
    const config = getAdminConfig();

    if (!config) {
      return jsonError(503, "ADMIN_NOT_CONFIGURED");
    }

    const origin = checkMutationOrigin(request, config.trustedOrigins);

    if (!origin.ok) {
      return jsonError(403, "ADMIN_CSRF_REJECTED");
    }

    return jsonOk(
      { ok: true },
      { headers: { "Set-Cookie": clearAdminSession() } },
    );
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
