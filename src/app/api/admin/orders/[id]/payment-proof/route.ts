import "server-only";

import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import {
  getSupabaseServerConfig,
  supabaseRestRequest,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

type RawProofRow = {
  payment_screenshot_url?: unknown;
};

/**
 * Authenticated Admin-only proxy to stream a private payment screenshot from
 * the `payment-proofs` Supabase Storage bucket without exposing the bucket publicly.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    await requireAdminPanelAccess();

    const { id: rawId } = await context.params;
    const orderId = rawId?.trim().toLowerCase() ?? "";
    if (!isValidUuid(orderId)) {
      return new Response("Invalid order id", { status: 400 });
    }

    const config = getSupabaseServerConfig();
    if (!config) {
      return new Response("Database not configured", { status: 503 });
    }

    const res = await supabaseRestRequest<RawProofRow[]>(
      `orders?id=eq.${encodeURIComponent(orderId)}&select=payment_screenshot_url&limit=1`,
    );

    if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
      return new Response("Order not found", { status: 404 });
    }

    const rawPath =
      typeof res.data[0]?.payment_screenshot_url === "string"
        ? res.data[0].payment_screenshot_url.trim()
        : "";

    if (!rawPath || !rawPath.startsWith("payment-proofs/") || rawPath.includes("..")) {
      return new Response("Payment screenshot not found", { status: 404 });
    }

    const objectKey = rawPath.slice("payment-proofs/".length);
    const storageUrl = `${config.url}/storage/v1/object/payment-proofs/${objectKey}`;
    const storageRes = await fetch(storageUrl, {
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
      },
      cache: "no-store",
    });

    if (!storageRes.ok || !storageRes.body) {
      return new Response("Unable to load payment screenshot", { status: 404 });
    }

    const contentType =
      storageRes.headers.get("content-type") ?? "image/jpeg";
    return new Response(storageRes.body, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }
}
