import "server-only";

import { revalidatePath } from "next/cache";
import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  fetchSiteSettings,
  saveSiteSettings,
} from "@/lib/server/site-settings-service";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "cms:manage");
  if (!gate.ok) return gate.response;

  const config = await fetchSiteSettings();
  return jsonOk({ ok: true, config });
}

export async function PUT(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "cms:manage", {
    mutation: true,
    scope: "site-settings-save",
  });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, { maxBytes: ADMIN_MAX_BODY_BYTES });
  if (!parsed.ok) {
    return jsonError(parsed.status, parsed.error);
  }

  const rawPayload =
    parsed.value &&
    typeof parsed.value === "object" &&
    !Array.isArray(parsed.value) &&
    "config" in parsed.value
      ? (parsed.value as { config: unknown }).config
      : parsed.value;

  const saved = await saveSiteSettings(rawPayload, gate.actor.username);
  if (!saved.ok) {
    return jsonError(saved.status, saved.error);
  }

  revalidatePath("/", "layout");
  return jsonOk({ ok: true, config: saved.config });
}
