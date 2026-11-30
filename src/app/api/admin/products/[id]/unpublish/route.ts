import "server-only";

import { revalidatePath } from "next/cache";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { isValidUuid } from "@/lib/server/admin/products-service";
import { unpublishAdminProduct } from "@/lib/server/admin/products-write-service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-unpublish");
    if (!gate.ok) return gate.response;

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const result = await unpublishAdminProduct(productId);
    if (!result.ok) {
      return jsonError(result.status, result.code);
    }

    revalidatePath("/");
    revalidatePath("/shop");
    revalidatePath(`/products/${result.data.slug}`);

    return jsonOk({ ok: true, product: result.data });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
