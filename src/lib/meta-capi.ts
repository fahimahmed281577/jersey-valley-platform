import "server-only";

import crypto from "node:crypto";
import { normalizeCustomerPhone } from "@/lib/customers-service";

/**
 * Jersey Valley — Server-Side Meta Conversions API (CAPI) Helper
 * ---------------------------------------------------------------------------
 * - Reads `META_CAPI_ACCESS_TOKEN` strictly from server environment variables.
 * - Normalizes & SHA-256 hashes all customer PII (`ph`, `em`, `fn`, `ct`, `country`).
 * - Uses matching `event_id` for browser Meta Pixel + server CAPI deduplication.
 * - Wrapped in strict non-blocking try/catch with 3s timeout so Meta API outages
 *   NEVER delay or break live customer checkout.
 */

const PIXEL_ID_PATTERN = /^\d{5,25}$/;

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function normalizeMetaPhone(raw: string): string {
  return normalizeCustomerPhone(raw);
}

export function extractCookieValue(
  cookieHeader: string | null,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      return val || undefined;
    }
  }
  return undefined;
}

export type MetaCapiEventInput = {
  eventName: "Purchase" | "InitiateCheckout" | "AddToCart" | "ViewContent";
  eventId: string;
  eventSourceUrl: string;
  valueBDT: number;
  contentIds: string[];
  numItems: number;
  customer: {
    phone?: string;
    email?: string;
    fullName?: string;
    city?: string;
  };
  clientIpAddress?: string;
  clientUserAgent?: string;
  fbp?: string;
  fbc?: string;
  testEventCode?: string;
};

/**
 * Pure payload builder (exported for QA verification).
 */
export function buildMetaCapiPayload(input: MetaCapiEventInput): Record<string, unknown> {
  const userData: Record<string, unknown> = {
    country: [sha256Hex("bd")],
  };

  const phoneNorm = input.customer.phone
    ? normalizeMetaPhone(input.customer.phone)
    : "";
  if (phoneNorm) {
    userData.ph = [sha256Hex(phoneNorm)];
  }

  const cleanEmail = input.customer.email?.trim().toLowerCase() ?? "";
  if (cleanEmail) {
    userData.em = [sha256Hex(cleanEmail)];
  }

  const firstName = input.customer.fullName
    ?.trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (firstName) {
    userData.fn = [sha256Hex(firstName)];
  }

  const cleanCity = input.customer.city
    ?.trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (cleanCity) {
    userData.ct = [sha256Hex(cleanCity)];
  }

  if (input.clientIpAddress) {
    userData.client_ip_address = input.clientIpAddress;
  }
  if (input.clientUserAgent) {
    userData.client_user_agent = input.clientUserAgent;
  }
  if (input.fbp) {
    userData.fbp = input.fbp;
  }
  if (input.fbc) {
    userData.fbc = input.fbc;
  }

  const eventPayload: Record<string, unknown> = {
    event_name: input.eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: input.eventId,
    action_source: "website",
    event_source_url: input.eventSourceUrl,
    user_data: userData,
    custom_data: {
      currency: "BDT",
      value: Math.max(0, Math.round(input.valueBDT)),
      content_ids: input.contentIds,
      content_type: "product",
      num_items: Math.max(1, Math.round(input.numItems)),
    },
  };

  return {
    data: [eventPayload],
    ...(input.testEventCode?.trim()
      ? { test_event_code: input.testEventCode.trim() }
      : {}),
  };
}

export function isMetaCapiConfigured(pixelIdOverride?: string): boolean {
  const token = process.env.META_CAPI_ACCESS_TOKEN?.trim() ?? "";
  const pixelId =
    (pixelIdOverride ?? "").trim() ||
    (process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "");
  return Boolean(token) && PIXEL_ID_PATTERN.test(pixelId);
}

/**
 * Non-blocking fire-and-forget Meta Conversions API sender (3s timeout).
 */
export async function sendMetaCapiEvent(
  input: MetaCapiEventInput & { pixelIdOverride?: string },
): Promise<{ sent: boolean }> {
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim() ?? "";
  const rawPixelId =
    (input.pixelIdOverride ?? "").trim() ||
    (process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? "");

  if (!accessToken || !PIXEL_ID_PATTERN.test(rawPixelId)) {
    return { sent: false };
  }

  const payload = buildMetaCapiPayload(input);
  const endpoint = `https://graph.facebook.com/v21.0/${rawPixelId}/events?access_token=${encodeURIComponent(accessToken)}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    return { sent: res.ok };
  } catch {
    // Strictly non-blocking: never delay or fail checkout
    return { sent: false };
  }
}
