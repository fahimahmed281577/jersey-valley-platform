import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { getRequestAdminActor } from "@/lib/server/admin/rbac";
import { ADMIN_SESSION_COOKIE } from "@/lib/server/admin/session";

export const dynamic = "force-dynamic";

/**
 * Lightweight, non-erroring session probe for the client-side SPS-CMS overlay.
 * Always returns HTTP 200 `{ canEditCms: boolean }` so public visitors incur
 * zero console errors and the storefront RootLayout stays static/ISR-cacheable.
 */
export async function GET() {
  let canEditCms = false;
  try {
    const cookieStore = await cookies();
    if (cookieStore.has(ADMIN_SESSION_COOKIE)) {
      const resolved = await getRequestAdminActor();
      if (resolved.ok) {
        canEditCms = hasAdminPermission(
          resolved.actor.role,
          resolved.actor.permissions,
          "cms:manage",
        );
      }
    }
  } catch {
    canEditCms = false;
  }

  return NextResponse.json(
    { canEditCms },
    { status: 200, headers: { "Cache-Control": "private, no-store" } },
  );
}
