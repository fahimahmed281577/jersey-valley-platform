import "server-only";

import crypto from "node:crypto";
import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  getSupabaseServerConfig,
  logSupabaseDiagnostic,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

const ALLOWED_ASSET_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MAX_SITE_ASSET_BYTES = 3 * 1024 * 1024; // 3 MB

function detectSafeImageExt(bytes: Uint8Array, mime: string): string | null {
  if (bytes.length < 12) return null;
  if (mime === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    mime === "image/png" &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  if (
    mime === "image/webp" &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export async function POST(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "cms:manage", {
    mutation: true,
    scope: "site-asset-upload",
  });
  if (!gate.ok) return gate.response;

  const supabase = getSupabaseServerConfig();
  if (!supabase) {
    return jsonError(503, "ADMIN_DB_NOT_CONFIGURED");
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const slotRaw = formData.get("slot");
    const slot =
      typeof slotRaw === "string" && /^[a-z0-9-]{2,32}$/.test(slotRaw)
        ? slotRaw
        : "asset";

    if (!(file instanceof File)) {
      return jsonError(400, "IMAGE_FILE_REQUIRED");
    }
    if (!ALLOWED_ASSET_MIMES.has(file.type)) {
      return jsonError(400, "UNSUPPORTED_IMAGE_TYPE");
    }
    if (file.size <= 0 || file.size > MAX_SITE_ASSET_BYTES) {
      return jsonError(400, "IMAGE_TOO_LARGE");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = detectSafeImageExt(bytes, file.type);
    if (!ext) {
      return jsonError(400, "INVALID_IMAGE_SIGNATURE");
    }

    const objectPath = `${slot}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const uploadUrl = `${supabase.url}/storage/v1/object/site-assets/${objectPath}`;
    const uploadRes = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        apikey: supabase.serviceRoleKey,
        Authorization: `Bearer ${supabase.serviceRoleKey}`,
        "Content-Type": file.type,
        "x-upsert": "false",
      },
      body: bytes,
      cache: "no-store",
    });

    if (!uploadRes.ok) {
      logSupabaseDiagnostic("admin-site-asset-upload", {
        status: uploadRes.status,
        message: "failed to upload asset to site-assets bucket",
      });
      return jsonError(502, "STORAGE_UPLOAD_FAILED");
    }

    const publicUrl = `${supabase.url}/storage/v1/object/public/site-assets/${objectPath}`;
    return jsonOk({ ok: true, url: publicUrl }, { status: 201 });
  } catch {
    return jsonError(400, "MALFORMED_UPLOAD");
  }
}
