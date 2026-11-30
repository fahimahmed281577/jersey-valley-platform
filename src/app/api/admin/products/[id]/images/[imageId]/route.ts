import "server-only";

import { revalidatePath } from "next/cache";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { isValidUuid } from "@/lib/server/admin/products-service";
import {
  deleteAdminProductImage,
  updateAdminProductImage,
} from "@/lib/server/admin/products-write-service";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; imageId: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-image-update");
    if (!gate.ok) return gate.response;

    const { id: rawId, imageId: rawImageId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    const imageId = rawImageId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId) || !isValidUuid(imageId)) {
      return jsonError(400, "ADMIN_INVALID_ID");
    }

    const parsed = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error);
    }
    if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      return jsonError(400, "ADMIN_INVALID_INPUT");
    }

    const body = parsed.value as Record<string, unknown>;
    const result = await updateAdminProductImage(productId, imageId, {
      alt_text: typeof body.alt_text === "string" ? body.alt_text : undefined,
      sort_order:
        typeof body.sort_order === "number" ? body.sort_order : undefined,
      is_primary:
        typeof body.is_primary === "boolean" ? body.is_primary : undefined,
    });
    if (!result.ok) {
      return jsonError(result.status, result.code);
    }

    revalidatePath("/");
    revalidatePath("/shop");
    return jsonOk({ ok: true, image: result.data });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; imageId: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-image-delete");
    if (!gate.ok) return gate.response;

    const { id: rawId, imageId: rawImageId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    const imageId = rawImageId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId) || !isValidUuid(imageId)) {
      return jsonError(400, "ADMIN_INVALID_ID");
    }

    const result = await deleteAdminProductImage(productId, imageId);
    if (!result.ok) {
      return jsonError(result.status, result.code);
    }

    revalidatePath("/");
    revalidatePath("/shop");
    return jsonOk({ ok: true, ...result.data });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
