import "server-only";

import { revalidatePath } from "next/cache";

import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import {
  createAdminProduct,
  validateCreateProductInput,
} from "@/lib/server/admin/products-write-service";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-create");
    if (!gate.ok) return gate.response;

    const parsed = await readJsonBody(request, {
      maxBytes: ADMIN_MAX_BODY_BYTES,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error);
    }

    const validated = validateCreateProductInput(parsed.value);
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

    const result = await createAdminProduct(validated.value);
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

    return jsonOk({ ok: true, product: result.data }, { status: 201 });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
