import "server-only";

import { revalidatePath } from "next/cache";

import { guardAdminRequest } from "@/lib/server/admin/guard";
import {
  ADMIN_MAX_BODY_BYTES,
  jsonError,
  jsonOk,
  readJsonBody,
} from "@/lib/server/admin/http";
import { guardAdminMutationRequest } from "@/lib/server/admin/mutation-guard";
import { resolveSafeLocalImageUrl } from "@/lib/server/admin/image-path";
import {
  buildPrivateImageUri,
  buildProductImageStoragePath,
  PRODUCT_IMAGE_PRIVATE_BUCKET,
  validateUploadedProductImage,
} from "@/lib/server/admin/product-media";
import { isValidUuid } from "@/lib/server/admin/products-service";
import {
  addAdminProductImage,
  getAdminProductUploadTarget,
  listAdminProductImages,
} from "@/lib/server/admin/products-write-service";
import {
  supabaseStorageDelete,
  supabaseStorageUpload,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = guardAdminRequest(request, { mutation: false });
    if (!auth.ok) {
      return jsonError(auth.status, auth.code);
    }

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const result = await listAdminProductImages(productId);
    if (!result.ok) {
      return jsonError(result.status, result.code);
    }
    return jsonOk({ ok: true, images: result.data });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const gate = guardAdminMutationRequest(request, "product-image-upload");
    if (!gate.ok) return gate.response;

    const { id: rawId } = await context.params;
    const productId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(productId)) {
      return jsonError(400, "ADMIN_INVALID_PRODUCT_ID");
    }

    const contentType = (request.headers.get("content-type") ?? "").toLowerCase();

    // Branch 1: Multipart file upload to Supabase Storage.
    // Draft/archived products upload strictly to `product-images-private`;
    // already-published products upload to `product-images`.
    if (contentType.includes("multipart/form-data")) {
      const target = await getAdminProductUploadTarget(productId);
      if (!target.ok) {
        return jsonError(target.status, target.code);
      }

      const formData = await request.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return jsonError(400, "IMAGE_FILE_REQUIRED");
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const validation = validateUploadedProductImage({
        bytes,
        declaredMime: file.type,
        filename: file.name,
      });
      if (!validation.ok) {
        return jsonError(validation.status, validation.code);
      }

      const objectPath = buildProductImageStoragePath(
        productId,
        validation.sanitizedFilename,
      );
      const uploaded = await supabaseStorageUpload({
        bucket: target.data.bucket,
        objectPath,
        bytes,
        contentType: validation.mime,
      });
      if (!uploaded.ok) {
        return jsonError(uploaded.status, uploaded.error);
      }

      const altText = String(formData.get("alt_text") ?? "").trim();
      const isPrimary = String(formData.get("is_primary") ?? "") === "true";
      const storedUrl =
        target.data.bucket === PRODUCT_IMAGE_PRIVATE_BUCKET
          ? buildPrivateImageUri(objectPath)
          : uploaded.publicUrl;

      const saved = await addAdminProductImage(productId, {
        image_url: storedUrl,
        alt_text: altText,
        is_primary: isPrimary,
        storage_bucket: target.data.bucket,
        storage_path: objectPath,
      });
      if (!saved.ok) {
        // Roll back Storage upload so no orphaned file remains on DB failure.
        await supabaseStorageDelete({
          bucket: target.data.bucket,
          objectPath,
        });
        return jsonError(saved.status, saved.code);
      }

      revalidatePath("/");
      revalidatePath("/shop");
      return jsonOk({ ok: true, image: saved.data }, { status: 201 });
    }

    // Branch 2: Attach an existing verified local `/images/...` asset via JSON.
    // Managed Supabase Storage objects MUST be uploaded via multipart form-data
    // so cross-product Storage object attachment/hijacking is impossible.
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
    const verifiedUrl = resolveSafeLocalImageUrl(body.image_url);
    if (!verifiedUrl) {
      return jsonError(400, "IMAGE_URL_INVALID");
    }

    const saved = await addAdminProductImage(productId, {
      image_url: verifiedUrl,
      alt_text: typeof body.alt_text === "string" ? body.alt_text : "",
      is_primary: body.is_primary === true,
      storage_bucket: null,
      storage_path: null,
    });
    if (!saved.ok) {
      return jsonError(saved.status, saved.code);
    }

    revalidatePath("/");
    revalidatePath("/shop");
    return jsonOk({ ok: true, image: saved.data }, { status: 201 });
  } catch {
    return jsonError(500, "ADMIN_INTERNAL_ERROR");
  }
}
