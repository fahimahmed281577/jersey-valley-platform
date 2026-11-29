import "server-only";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import {
  createAdminModerator,
  listAdminModerators,
} from "@/lib/server/moderators-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "team:manage");
  if (!gate.ok) return gate.response;

  const result = await listAdminModerators();
  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return jsonOk({ ok: true, moderators: result.moderators });
}

export async function POST(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "team:manage", {
    mutation: true,
    scope: "moderator-create",
  });
  if (!gate.ok) return gate.response;

  const parsed = await readJsonBody(request, { maxBytes: ADMIN_MAX_BODY_BYTES });
  if (!parsed.ok) {
    return jsonError(parsed.status, parsed.error);
  }
  if (typeof parsed.value !== "object" || parsed.value === null) {
    return jsonError(400, "ADMIN_INVALID_INPUT");
  }

  const body = parsed.value as Record<string, unknown>;
  const result = await createAdminModerator({
    name: body.name,
    email: body.email,
    password: body.password,
    permissions: body.permissions,
  });

  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return jsonOk({ ok: true, moderator: result.moderator }, { status: 201 });
}
