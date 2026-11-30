import "server-only";

import { NextResponse } from "next/server";
import { upsertIncompleteOrderDraft } from "@/lib/incomplete-orders-service";
import { isValidBangladeshPhone } from "@/lib/validation";
import type { IncompleteOrderCartItem } from "@/types/operations";

export const runtime = "nodejs";

const MAX_PAYLOAD_BYTES = 16_384;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 25;
const draftRateLimitMap = new Map<string, number[]>();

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
  const prev = draftRateLimitMap.get(clientKey) ?? [];
  const active = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (active.length >= RATE_MAX_REQUESTS) {
    draftRateLimitMap.set(clientKey, active);
    return false;
  }
  active.push(now);
  if (draftRateLimitMap.size > 5_000) {
    draftRateLimitMap.clear();
  }
  draftRateLimitMap.set(clientKey, active);
  return true;
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const reqUrl = new URL(request.url);
    const origUrl = new URL(origin);
    if (origUrl.host === reqUrl.host) return true;
    const forwardedHost = request.headers.get("x-forwarded-host")?.trim();
    if (forwardedHost && origUrl.host === forwardedHost) return true;
    return false;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ ok: false, error: "Origin rejected." }, { status: 403 });
  }

  const clientKey = getClientKey(request);
  if (!checkRateLimit(clientKey)) {
    return NextResponse.json({ ok: false, error: "Too many draft saves." }, { status: 429 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_PAYLOAD_BYTES) {
    return NextResponse.json({ ok: false, error: "Payload too large." }, { status: 413 });
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return NextResponse.json({ ok: false, error: "Malformed request." }, { status: 400 });
  }
  if (Buffer.byteLength(rawText, "utf8") > MAX_PAYLOAD_BYTES) {
    return NextResponse.json({ ok: false, error: "Payload too large." }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const sessionToken = typeof body.sessionToken === "string" ? body.sessionToken.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const address = typeof body.address === "string" ? body.address.trim() : "";
  const city = typeof body.city === "string" ? body.city.trim() : "";
  const subtotalBDT =
    typeof body.subtotalBDT === "number" && Number.isFinite(body.subtotalBDT)
      ? Math.max(0, Math.round(body.subtotalBDT))
      : 0;

  if (sessionToken.length < 8 || sessionToken.length > 120) {
    return NextResponse.json({ ok: false, error: "Invalid session token." }, { status: 400 });
  }
  if (!isValidBangladeshPhone(phone)) {
    return NextResponse.json({ ok: false, error: "Valid BD phone required." }, { status: 400 });
  }

  const rawItems = Array.isArray(body.cartItems) ? body.cartItems : [];
  const cartItems: IncompleteOrderCartItem[] = rawItems
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
    .slice(0, 30)
    .map((item) => ({
      productId: typeof item.productId === "string" ? item.productId.slice(0, 80) : undefined,
      name: typeof item.name === "string" ? item.name.slice(0, 120) : "Jersey Item",
      size: typeof item.size === "string" ? item.size.slice(0, 12) : "",
      quantity:
        typeof item.quantity === "number" && Number.isFinite(item.quantity)
          ? Math.max(1, Math.min(99, Math.round(item.quantity)))
          : 1,
      unitPriceBDT:
        typeof item.unitPriceBDT === "number" && Number.isFinite(item.unitPriceBDT)
          ? Math.max(0, Math.round(item.unitPriceBDT))
          : undefined,
      customName:
        typeof item.customName === "string" && item.customName.trim()
          ? item.customName.trim().slice(0, 24)
          : undefined,
      customNumber:
        typeof item.customNumber === "string" && item.customNumber.trim()
          ? item.customNumber.trim().slice(0, 6)
          : undefined,
    }));

  if (cartItems.length === 0) {
    return NextResponse.json({ ok: false, error: "Cart items required." }, { status: 400 });
  }

  const result = await upsertIncompleteOrderDraft({
    sessionToken,
    fullName,
    phone,
    address,
    city,
    cartItems,
    subtotalBDT,
  });

  return NextResponse.json({ ok: result.ok }, { status: 200 });
}
