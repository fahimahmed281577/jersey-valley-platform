import "server-only";

import { NextResponse } from "next/server";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import {
  MAX_REVIEW_PHOTO_BYTES,
  submitProductReview,
  uploadReviewPhoto,
} from "@/lib/reviews-service";

export const runtime = "nodejs";

const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX_SUBMISSIONS = 5;
const reviewRateMap = new Map<string, number[]>();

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
  const prev = reviewRateMap.get(clientKey) ?? [];
  const active = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (active.length >= RATE_MAX_SUBMISSIONS) {
    reviewRateMap.set(clientKey, active);
    return false;
  }
  active.push(now);
  if (reviewRateMap.size > 5_000) reviewRateMap.clear();
  reviewRateMap.set(clientKey, active);
  return true;
}

export async function POST(request: Request): Promise<Response> {
  if (!checkRateLimit(getClientKey(request))) {
    return NextResponse.json(
      { ok: false, error: "Too many review submissions. Please try again later." },
      { status: 429 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid review form submission." },
      { status: 400 },
    );
  }

  const productId = String(formData.get("productId") ?? "").trim();
  const customerName = String(formData.get("customerName") ?? "").trim();
  const rating = Number(formData.get("rating") ?? 0);
  const comment = String(formData.get("comment") ?? "").trim();
  const orderReference = String(formData.get("orderReference") ?? "").trim();

  if (!isValidUuid(productId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid product identifier." },
      { status: 400 },
    );
  }

  let photoUrl: string | null = null;
  const photoEntry = formData.get("photo");
  if (photoEntry instanceof File && photoEntry.size > 0) {
    if (photoEntry.size > MAX_REVIEW_PHOTO_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Photo must be under 3 MB." },
        { status: 400 },
      );
    }
    const bytes = new Uint8Array(await photoEntry.arrayBuffer());
    const uploaded = await uploadReviewPhoto(bytes);
    if (!uploaded.ok) {
      return NextResponse.json(
        { ok: false, error: uploaded.error },
        { status: 400 },
      );
    }
    photoUrl = uploaded.photoUrl;
  }

  const submitted = await submitProductReview({
    productId,
    customerName,
    rating,
    comment,
    orderReference: orderReference || undefined,
    photoUrl,
  });

  if (!submitted.ok) {
    return NextResponse.json(
      { ok: false, error: submitted.error },
      { status: submitted.status },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message:
        "Thanks! Your review is submitted and will go live after quick verification.",
    },
    { status: 201 },
  );
}
