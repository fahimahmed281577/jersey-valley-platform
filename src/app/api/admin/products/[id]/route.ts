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
  updateAdminProduct,
  validateUpdateProductInput,
} from "@/lib/server/admin/products-write-service";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-update");
    if (!gate.ok) return gate.response;

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const parsed = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error);
    }

    const validated = validateUpdateProductInput(parsed.value);
    if (!validated.ok) {
      return Response.json(
        {
          ok: false,
          error: validated.code,
          ...(validated.fieldErrors
            ? { fieldErrors: validated.fieldErrors }
            : {}),
        },
        {
          status: 400,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    const result = await updateAdminProduct(productId, validated.value);
    if (!result.ok) {
      return Response.json(
        {
          ok: false,
          error: result.code,
          ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}),
        },
        {
          status: result.status,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }

    revalidatePath("/");
    revalidatePath("/shop");
    revalidatePath(`/products/${result.data.slug}`);

    return jsonOk({ ok: true, product: result.data });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
