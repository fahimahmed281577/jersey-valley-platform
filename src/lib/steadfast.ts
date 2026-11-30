import "server-only";

import type { PaymentStatus } from "@/lib/payment-config";

/**
 * Jersey Valley — Steadfast Courier Server Adapter
 * ---------------------------------------------------------------------------
 * Reads STEADFAST_API_KEY, STEADFAST_SECRET_KEY, and optional STEADFAST_BASE_URL
 * strictly on the server. Never exposes credentials to the client.
 */

const DEFAULT_STEADFAST_BASE_URL = "https://portal.packzy.com/api/v1";

export type SteadfastConfig = {
  apiKey: string;
  secretKey: string;
  baseUrl: string;
};

export function getSteadfastConfig(): SteadfastConfig | null {
  const apiKey = process.env.STEADFAST_API_KEY?.trim() ?? "";
  const secretKey = process.env.STEADFAST_SECRET_KEY?.trim() ?? "";
  if (!apiKey || !secretKey) return null;

  const rawBase = process.env.STEADFAST_BASE_URL?.trim() || DEFAULT_STEADFAST_BASE_URL;
  const baseUrl = rawBase.replace(/\/+$/, "");
  return { apiKey, secretKey, baseUrl };
}

export function isSteadfastConfigured(): boolean {
  return getSteadfastConfig() !== null;
}

/**
 * Computes exact Cash-on-Delivery collection amount for Steadfast:
 * - Returns `0` when payment is already verified (prepaid bKash/Nagad).
 * - Returns full `totalBDT` otherwise (COD or unverified payment).
 */
export function computeSteadfastCodAmount(params: {
  paymentStatus: PaymentStatus | string;
  totalBDT: number;
}): number {
  const safeTotal = Number.isFinite(params.totalBDT)
    ? Math.max(0, Math.round(params.totalBDT))
    : 0;
  if (params.paymentStatus === "verified") {
    return 0;
  }
  return safeTotal;
}

export type CreateSteadfastOrderInput = {
  invoice: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmount: number;
  note?: string;
};

export type SteadfastCreateResult =
  | {
      ok: true;
      consignmentId: string;
      trackingCode: string;
      status: string;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
    };

export async function createSteadfastOrder(
  input: CreateSteadfastOrderInput,
): Promise<SteadfastCreateResult> {
  const config = getSteadfastConfig();
  if (!config) {
    return {
      ok: false,
      error: "Steadfast API credentials are not configured.",
      statusCode: 503,
    };
  }

  try {
    const response = await fetch(`${config.baseUrl}/create_order`, {
      method: "POST",
      headers: {
        "Api-Key": config.apiKey,
        "Secret-Key": config.secretKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        invoice: input.invoice,
        recipient_name: input.recipientName,
        recipient_phone: input.recipientPhone,
        recipient_address: input.recipientAddress,
        cod_amount: Math.max(0, Math.round(input.codAmount)),
        note: input.note?.slice(0, 250) ?? "",
      }),
      cache: "no-store",
    });

    const data = (await response.json().catch(() => null)) as {
      status?: number;
      message?: string;
      consignment?: {
        consignment_id?: string | number;
        tracking_code?: string;
        status?: string;
      };
    } | null;

    if (!response.ok || !data?.consignment) {
      return {
        ok: false,
        error:
          data?.message ||
          `Steadfast rejected the parcel booking (HTTP ${response.status}).`,
        statusCode: response.status,
      };
    }

    const consignmentId = String(data.consignment.consignment_id ?? "").trim();
    const trackingCode = String(data.consignment.tracking_code ?? "").trim();
    const deliveryStatus =
      String(data.consignment.status ?? "in_review").trim() || "in_review";

    if (!consignmentId || !trackingCode) {
      return {
        ok: false,
        error: "Steadfast returned an incomplete consignment response.",
        statusCode: 502,
      };
    }

    return {
      ok: true,
      consignmentId,
      trackingCode,
      status: deliveryStatus,
    };
  } catch {
    return {
      ok: false,
      error: "Unable to reach Steadfast Courier API right now.",
      statusCode: 502,
    };
  }
}

export type SteadfastStatusResult =
  | {
      ok: true;
      deliveryStatus: string;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
    };

export async function getSteadfastStatus(
  consignmentId: string,
): Promise<SteadfastStatusResult> {
  const config = getSteadfastConfig();
  if (!config) {
    return {
      ok: false,
      error: "Steadfast API credentials are not configured.",
      statusCode: 503,
    };
  }

  const cleanId = consignmentId.trim();
  if (!cleanId) {
    return { ok: false, error: "Missing consignment ID.", statusCode: 400 };
  }

  try {
    const response = await fetch(
      `${config.baseUrl}/status_by_cid/${encodeURIComponent(cleanId)}`,
      {
        method: "GET",
        headers: {
          "Api-Key": config.apiKey,
          "Secret-Key": config.secretKey,
          Accept: "application/json",
        },
        cache: "no-store",
      },
    );

    const data = (await response.json().catch(() => null)) as {
      status?: number;
      delivery_status?: string;
      message?: string;
    } | null;

    if (!response.ok || !data?.delivery_status) {
      return {
        ok: false,
        error:
          data?.message ||
          `Unable to refresh Steadfast delivery status (HTTP ${response.status}).`,
        statusCode: response.status,
      };
    }

    return {
      ok: true,
      deliveryStatus: String(data.delivery_status).trim(),
    };
  } catch {
    return {
      ok: false,
      error: "Unable to reach Steadfast Courier API right now.",
      statusCode: 502,
    };
  }
}
