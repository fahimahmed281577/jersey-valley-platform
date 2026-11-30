import "server-only";

import { NextResponse } from "next/server";
import { validateCouponForOrder } from "@/lib/coupons-service";

export const runtime = "nodejs";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 15;
const couponRateMap = new Map<string, number[]>();

function getClientKey(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const prev = couponRateMap.get(clientKey) ?? [];
  const active = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (active.length >= RATE_MAX_REQUESTS) {
    couponRateMap.set(clientKey, active);
    return false;
  }
  active.push(now);
  if (couponRateMap.size > 5_000) couponRateMap.clear();
  couponRateMap.set(clientKey, active);
  return true;
}

export async function POST(request: Request): Promise<Response> {
  if (!checkRateLimit(getClientKey(request))) {
    return NextResponse.json(
      { ok: false, error: "Too many promo code attempts. Please wait a minute." },
      { status: 429 },
    );
  }

  let body: {
    code?: unknown;
    subtotalAfterBundleBDT?: unknown;
    deliveryChargeBDT?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const rawCode = typeof body.code === "string" ? body.code : "";
  const subtotalAfterBundleBDT =
    typeof body.subtotalAfterBundleBDT === "number" &&
    Number.isFinite(body.subtotalAfterBundleBDT)
      ? Math.max(0, Math.round(body.subtotalAfterBundleBDT))
      : 0;
  const deliveryChargeBDT =
    typeof body.deliveryChargeBDT === "number" &&
    Number.isFinite(body.deliveryChargeBDT)
      ? Math.max(0, Math.round(body.deliveryChargeBDT))
      : 0;

  const result = await validateCouponForOrder({
    rawCode,
    subtotalAfterBundleBDT,
    deliveryChargeBDT,
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }

  return NextResponse.json({ ok: true, preview: result.preview }, { status: 200 });
}
