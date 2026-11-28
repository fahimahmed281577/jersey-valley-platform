import "server-only";

import { guardAdminRequest } from "@/lib/server/admin/guard";
import { jsonError, jsonOk } from "@/lib/server/admin/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Minimal auth probe: no token, no username, no expiry leaves this file.
export async function GET(request: Request): Promise<Response> {
  try {
    const result = guardAdminRequest(request);

    if (!result.ok) {
      if (result.status === 503) {
        return jsonOk(
          { authenticated: false, error: "ADMIN_NOT_CONFIGURED" },
          { status: 503 },
        );
      }

      return jsonOk({ authenticated: false }, { status: 401 });
    }

    return jsonOk({ authenticated: true });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
