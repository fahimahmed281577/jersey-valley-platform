import "server-only";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import {
  deleteAdminModerator,
  updateAdminModerator,
} from "@/lib/server/moderators-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "team:manage", {
    mutation: true,
    scope: "moderator-update",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const parsed = await readJsonBody(request, { maxBytes: ADMIN_MAX_BODY_BYTES });
  if (!parsed.ok) {
    return jsonError(parsed.status, parsed.error);
  }
  if (typeof parsed.value !== "object" || parsed.value === null) {
    return jsonError(400, "ADMIN_INVALID_INPUT");
  }

  const body = parsed.value as Record<string, unknown>;
  const result = await updateAdminModerator(id, {
    name: body.name,
    permissions: body.permissions,
    isActive: body.isActive,
    newPassword: body.newPassword,
  });

  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return jsonOk({ ok: true, moderator: result.moderator });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "team:manage", {
    mutation: true,
    scope: "moderator-delete",
  });
  if (!gate.ok) return gate.response;

  const { id } = await context.params;
  const result = await deleteAdminModerator(id);
  if (!result.ok) {
    return jsonError(result.status, result.error);
  }
  return jsonOk({ ok: true });
}
