import "server-only";

import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";

export const runtime = "nodejs";

/**
 * SPS-CMS 1-Click JSON Snapshot Export (secret-free).
 * Gated strictly behind `cms:manage` RBAC permission.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "cms:manage");
  if (!gate.ok) return gate.response;

  const config = await fetchSiteSettings();
  const payload = {
    schema: "jersey-valley-sps-cms-v1",
    exportedAt: new Date().toISOString(),
    config,
  };

  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="jersey-valley-cms-backup.json"',
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
