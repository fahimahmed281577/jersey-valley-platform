import { NextResponse } from "next/server";
import {
  checkTrackOrderIdRateLimit,
  checkTrackOrderRateLimit,
  clearTrackOrderFailures,
  getTrackClientIdentity,
  lookupOrderByIdAndPhone,
  recordTrackOrderFailure,
} from "@/lib/server/order-service";
import {
  isValidBangladeshPhone,
  isValidOrderNumberFormat,
  normalizeBangladeshPhone,
  normalizeOrderNumber,
} from "@/lib/validation";

function rateLimitedResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    {
      found: false,
      error: `Too many lookup attempts. Please wait ${retryAfterSeconds} seconds before trying again.`,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}

/**
 * Guest order tracking: requires BOTH the Order ID and the matching order_phone.
 *
 * Rate limiting (JV-P4-005):
 *   1. Per-client-IP 10 requests / 60s — applied only when the client identity
 *      is supplied by a trusted proxy configuration (see
 *      `getTrackClientIdentity`). A spoofed `x-forwarded-for` header can never
 *      create a fresh rate-limit bucket.
 *   2. Per-Order-ID 5 failed lookups / 10 minutes — the primary brute-force
 *      defence, keyed on the normalized Order ID only (never the phone number).
 *
 * Both counters are process-local; see the production limitation documented in
 * `src/lib/server/order-service.ts`.
 */
export async function POST(request: Request) {
  const identity = getTrackClientIdentity(request);

  if (identity.trusted) {
    const ipLimit = checkTrackOrderRateLimit(identity.key);
    if (!ipLimit.allowed) {
      return rateLimitedResponse(ipLimit.retryAfterSeconds);
    }
  }

  try {
    const body = (await request.json()) as {
      orderNumber?: unknown;
      orderPhone?: unknown;
    };

    const rawOrderNumber =
      typeof body?.orderNumber === "string" ? body.orderNumber.trim() : "";
    const rawOrderPhone =
      typeof body?.orderPhone === "string" ? body.orderPhone.trim() : "";

    if (!rawOrderNumber || !rawOrderPhone) {
      return NextResponse.json(
        {
          found: false,
          error: "Both Order ID and Customer Phone Number (order_phone) are required.",
        },
        { status: 400 },
      );
    }

    if (!isValidOrderNumberFormat(rawOrderNumber)) {
      return NextResponse.json(
        {
          found: false,
          error:
            "Enter a valid Jersey Valley Order ID (e.g. JV-261124-1234 or JV-DEMO-261124-1234).",
        },
        { status: 400 },
      );
    }

    if (!isValidBangladeshPhone(rawOrderPhone)) {
      return NextResponse.json(
        {
          found: false,
          error:
            "Enter a valid 11-digit Bangladesh mobile phone number (e.g. 017XXXXXXXX).",
        },
        { status: 400 },
      );
    }

    const orderNumber = normalizeOrderNumber(rawOrderNumber);

    // Secondary limiter: repeated wrong phone numbers for the same Order ID.
    const orderLimit = checkTrackOrderIdRateLimit(orderNumber);
    if (!orderLimit.allowed) {
      return rateLimitedResponse(orderLimit.retryAfterSeconds);
    }

    const result = await lookupOrderByIdAndPhone({
      orderNumber,
      orderPhone: normalizeBangladeshPhone(rawOrderPhone),
    });

    if (!result.found || !result.order) {
      recordTrackOrderFailure(orderNumber);
      return NextResponse.json(
        {
          found: false,
          mode: result.mode,
          error:
            "No matching order was found for that Order ID and Phone Number combination.",
        },
        { status: 404 },
      );
    }

    // Successful verification resets the failure counter for this Order ID.
    clearTrackOrderFailures(orderNumber);

    return NextResponse.json(
      {
        found: true,
        mode: result.mode,
        order: result.order,
      },
      { status: 200 },
    );
  } catch {
    return NextResponse.json(
      {
        found: false,
        error: "Malformed order tracking request.",
      },
      { status: 400 },
    );
  }
}
