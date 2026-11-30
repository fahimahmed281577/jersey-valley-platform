import "server-only";

import {
  computeSteadfastCodAmount,
  createSteadfastOrder,
  getSteadfastStatus,
  isSteadfastConfigured,
} from "@/lib/steadfast";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import { normalizeBangladeshPhone } from "@/lib/validation";

export type CustomerTrustLevel = "new" | "trusted" | "caution";

export type CustomerTrustSummary = {
  level: CustomerTrustLevel;
  label: string;
  totalOrders: number;
  deliveredCount: number;
  cancelledCount: number;
  otherActiveCount: number;
};

/**
 * Computes an instant internal Return-Risk / Trust Badge by querying `public.orders`
 * for the customer's phone number (normalized 01XXXXXXXXX).
 */
export async function fetchCustomerTrustByPhone(
  rawPhone: string,
): Promise<CustomerTrustSummary> {
  const fallback: CustomerTrustSummary = {
    level: "new",
    label: "New Customer",
    totalOrders: 1,
    deliveredCount: 0,
    cancelledCount: 0,
    otherActiveCount: 1,
  };

  if (!isSupabaseConfigured()) return fallback;

  const cleanPhone = normalizeBangladeshPhone(rawPhone);
  if (!cleanPhone) return fallback;

  try {
    const res = await supabaseRestRequest<{ id: string; status: string }[]>(
      `orders?order_phone=eq.${encodeURIComponent(cleanPhone)}&select=id,status&limit=200`,
    );
    if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
      return fallback;
    }

    let deliveredCount = 0;
    let cancelledCount = 0;
    let otherActiveCount = 0;
    for (const row of res.data) {
      if (row.status === "Delivered") deliveredCount += 1;
      else if (row.status === "Cancelled") cancelledCount += 1;
      else otherActiveCount += 1;
    }

    const totalOrders = res.data.length;
    if (cancelledCount > 0) {
      return {
        level: "caution",
        label: `Caution / High Cancel Risk (${cancelledCount} Cancelled)`,
        totalOrders,
        deliveredCount,
        cancelledCount,
        otherActiveCount,
      };
    }

    if (deliveredCount > 0) {
      return {
        level: "trusted",
        label: `Trusted Repeat Buyer (${deliveredCount} Delivered, 0 Cancelled)`,
        totalOrders,
        deliveredCount,
        cancelledCount,
        otherActiveCount,
      };
    }

    return {
      level: "new",
      label: totalOrders > 1 ? `New Customer (${totalOrders} Active Orders)` : "New Customer",
      totalOrders,
      deliveredCount,
      cancelledCount,
      otherActiveCount,
    };
  } catch {
    return fallback;
  }
}

export const SUPPORTED_MANUAL_COURIERS = [
  "Steadfast",
  "Pathao",
  "RedX",
  "Sundarban",
] as const;

export type SupportedCourierName = (typeof SUPPORTED_MANUAL_COURIERS)[number];

type RawOrderForCourier = {
  id: string;
  order_number: string;
  customer_name: string;
  order_phone: string;
  delivery_address: string;
  delivery_notes: string | null;
  total_bdt: number;
  payment_status: string | null;
  status: string;
  courier_name?: string | null;
  courier_consignment_id?: string | null;
  courier_tracking_code?: string | null;
  courier_status?: string | null;
  courier_dispatched_at?: string | null;
};

export type CourierDispatchResponse =
  | {
      ok: true;
      courierName: string;
      courierConsignmentId: string | null;
      courierTrackingCode: string;
      courierStatus: string;
      courierDispatchedAt: string;
      orderStatus: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export async function dispatchOrderToCourier(input: {
  orderId: string;
  mode: "steadfast" | "manual" | "refresh";
  courierName?: string;
  trackingCode?: string;
  markShipped?: boolean;
}): Promise<CourierDispatchResponse> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Database is not configured." };
  }

  const orderRes = await supabaseRestRequest<RawOrderForCourier[]>(
    `orders?id=eq.${encodeURIComponent(input.orderId)}&select=*&limit=1`,
  );
  if (orderRes.error || !Array.isArray(orderRes.data) || orderRes.data.length === 0) {
    return { ok: false, status: 404, error: "Order not found." };
  }

  const order = orderRes.data[0];

  if (input.mode === "refresh") {
    const cid = order.courier_consignment_id?.trim() ?? "";
    if (!cid) {
      return {
        ok: false,
        status: 400,
        error: "No Steadfast consignment ID recorded on this order.",
      };
    }
    const statusRes = await getSteadfastStatus(cid);
    if (!statusRes.ok) {
      return {
        ok: false,
        status: statusRes.statusCode ?? 502,
        error: statusRes.error,
      };
    }

    const patchRes = await supabaseRestRequest(
      `orders?id=eq.${encodeURIComponent(order.id)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          courier_status: statusRes.deliveryStatus,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (patchRes.error) {
      return {
        ok: false,
        status: 503,
        error: "Failed to save refreshed courier status. Ensure Phase 6 SQL migration is applied.",
      };
    }

    return {
      ok: true,
      courierName: order.courier_name || "Steadfast",
      courierConsignmentId: cid,
      courierTrackingCode: order.courier_tracking_code || "",
      courierStatus: statusRes.deliveryStatus,
      courierDispatchedAt: order.courier_dispatched_at || new Date().toISOString(),
      orderStatus: order.status,
    };
  }

  const nowIso = new Date().toISOString();

  if (input.mode === "steadfast") {
    if (!isSteadfastConfigured()) {
      return {
        ok: false,
        status: 503,
        error:
          "Add STEADFAST_API_KEY & STEADFAST_SECRET_KEY in environment variables for 1-click Steadfast booking.",
      };
    }

    const codAmount = computeSteadfastCodAmount({
      paymentStatus: order.payment_status ?? "unpaid",
      totalBDT: order.total_bdt,
    });

    const booked = await createSteadfastOrder({
      invoice: order.order_number,
      recipientName: order.customer_name,
      recipientPhone: order.order_phone,
      recipientAddress: order.delivery_address,
      codAmount,
      note: order.delivery_notes ?? undefined,
    });

    if (!booked.ok) {
      return {
        ok: false,
        status: booked.statusCode ?? 502,
        error: booked.error,
      };
    }

    const nextOrderStatus =
      input.markShipped &&
      order.status !== "Delivered" &&
      order.status !== "Cancelled"
        ? "Shipped"
        : order.status;

    const patchRes = await supabaseRestRequest(
      `orders?id=eq.${encodeURIComponent(order.id)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          courier_name: "Steadfast",
          courier_consignment_id: booked.consignmentId,
          courier_tracking_code: booked.trackingCode,
          courier_status: booked.status,
          courier_dispatched_at: nowIso,
          ...(nextOrderStatus !== order.status ? { status: nextOrderStatus } : {}),
          updated_at: nowIso,
        }),
      },
    );

    if (patchRes.error) {
      return {
        ok: false,
        status: 503,
        error:
          "Parcel booked with Steadfast, but failed to save tracking columns to Supabase. Apply Phase 6 SQL migration.",
      };
    }

    return {
      ok: true,
      courierName: "Steadfast",
      courierConsignmentId: booked.consignmentId,
      courierTrackingCode: booked.trackingCode,
      courierStatus: booked.status,
      courierDispatchedAt: nowIso,
      orderStatus: nextOrderStatus,
    };
  }

  // Manual courier save mode
  const cleanCourier = (input.courierName ?? "").trim();
  const cleanTracking = (input.trackingCode ?? "").trim().slice(0, 80);

  if (
    !(SUPPORTED_MANUAL_COURIERS as readonly string[]).includes(cleanCourier)
  ) {
    return {
      ok: false,
      status: 400,
      error: "Select a supported courier (Steadfast, Pathao, RedX, or Sundarban).",
    };
  }
  if (cleanTracking.length < 3) {
    return {
      ok: false,
      status: 400,
      error: "Enter a valid courier tracking code (at least 3 characters).",
    };
  }

  const nextOrderStatus =
    input.markShipped &&
    order.status !== "Delivered" &&
    order.status !== "Cancelled"
      ? "Shipped"
      : order.status;

  const patchRes = await supabaseRestRequest(
    `orders?id=eq.${encodeURIComponent(order.id)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        courier_name: cleanCourier,
        courier_tracking_code: cleanTracking,
        courier_status: "dispatched",
        courier_dispatched_at: nowIso,
        ...(nextOrderStatus !== order.status ? { status: nextOrderStatus } : {}),
        updated_at: nowIso,
      }),
    },
  );

  if (patchRes.error) {
    return {
      ok: false,
      status: 503,
      error:
        "Failed to save courier tracking code. Ensure Phase 6 SQL migration is applied.",
    };
  }

  return {
    ok: true,
    courierName: cleanCourier,
    courierConsignmentId: order.courier_consignment_id ?? null,
    courierTrackingCode: cleanTracking,
    courierStatus: "dispatched",
    courierDispatchedAt: nowIso,
    orderStatus: nextOrderStatus,
  };
}
