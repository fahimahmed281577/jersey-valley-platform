import "server-only";

import crypto from "node:crypto";
import {
  getSupabaseServerConfig,
  isSupabaseConfigured,
  supabaseRestRequest,
  supabaseStorageUpload,
} from "@/lib/supabase/server";
import type {
  AdminProductReviewRecord,
  ProductReviewStatus,
  PublicProductReview,
} from "@/types/sales-pack";

type RawReviewRow = {
  id: string;
  product_id: string;
  customer_name: string;
  rating: number;
  comment: string;
  photo_url: string | null;
  order_reference: string | null;
  is_verified_buyer: boolean;
  status: string;
  created_at: string;
  products?:
    | { name?: string; slug?: string }
    | Array<{ name?: string; slug?: string }>
    | null;
};

export const MAX_REVIEW_PHOTO_BYTES = 3 * 1024 * 1024; // 3MB

/**
 * Validates image magic bytes strictly (JPEG, PNG, WebP only — strictly rejects SVG/HTML/etc.).
 */
export function detectSafeImageMime(bytes: Uint8Array): {
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
} | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

export async function uploadReviewPhoto(
  bytes: Uint8Array,
): Promise<{ ok: true; photoUrl: string } | { ok: false; error: string }> {
  if (bytes.length === 0 || bytes.length > MAX_REVIEW_PHOTO_BYTES) {
    return { ok: false, error: "Photo must be under 3 MB." };
  }
  const detected = detectSafeImageMime(bytes);
  if (!detected) {
    return { ok: false, error: "Only JPEG, PNG, and WebP photos are allowed." };
  }

  const config = getSupabaseServerConfig();
  if (!config) {
    return { ok: false, error: "Storage is not configured." };
  }

  const objectPath = `reviews/${Date.now()}-${crypto.randomBytes(6).toString("hex")}.${detected.ext}`;
  const uploaded = await supabaseStorageUpload({
    bucket: "review-photos",
    objectPath,
    bytes,
    contentType: detected.mime,
    upsert: false,
  });

  if (!uploaded.ok) {
    return { ok: false, error: "Could not upload review photo right now." };
  }

  const publicUrl = `${config.url}/storage/v1/object/public/review-photos/${objectPath}`;
  return { ok: true, photoUrl: publicUrl };
}

export async function fetchApprovedProductReviews(
  productId: string,
): Promise<PublicProductReview[]> {
  if (!isSupabaseConfigured() || !productId) return [];
  const res = await supabaseRestRequest<RawReviewRow[]>(
    `product_reviews?product_id=eq.${encodeURIComponent(productId)}&status=eq.approved&select=id,product_id,customer_name,rating,comment,photo_url,is_verified_buyer,created_at&order=created_at.desc&limit=50`,
    { quietMissingTable: true, revalidateSeconds: 300 },
  );
  if (res.error || !Array.isArray(res.data)) return [];

  return res.data.map((r) => ({
    id: r.id,
    productId: r.product_id,
    customerName: r.customer_name,
    rating: Math.min(5, Math.max(1, Math.round(r.rating || 5))),
    comment: r.comment,
    photoUrl: r.photo_url ?? null,
    isVerifiedBuyer: r.is_verified_buyer === true,
    createdAt: r.created_at,
  }));
}

export async function submitProductReview(input: {
  productId: string;
  customerName: string;
  rating: number;
  comment: string;
  orderReference?: string;
  photoUrl?: string | null;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Reviews are temporarily unavailable." };
  }

  const name = input.customerName.trim();
  const comment = input.comment.trim();
  const rating = Math.round(input.rating);
  const orderRef = input.orderReference?.trim().toUpperCase().slice(0, 40) || null;

  if (name.length < 2 || name.length > 80) {
    return { ok: false, status: 400, error: "Enter your name (2–80 characters)." };
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, status: 400, error: "Select a star rating from 1 to 5." };
  }
  if (comment.length < 5 || comment.length > 800) {
    return { ok: false, status: 400, error: "Write a review between 5 and 800 characters." };
  }

  // Optional auto-verification against Confirmed / Processing / Shipped / Delivered orders
  let isVerifiedBuyer = false;
  if (orderRef) {
    const orderRes = await supabaseRestRequest<{ id: string; status: string }[]>(
      `orders?order_number=eq.${encodeURIComponent(orderRef)}&status=in.(Confirmed,Processing,Shipped,Delivered)&select=id,status&limit=1`,
    );
    if (Array.isArray(orderRes.data) && orderRes.data.length > 0) {
      isVerifiedBuyer = true;
    }
  }

  const res = await supabaseRestRequest("product_reviews", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      product_id: input.productId,
      customer_name: name,
      rating,
      comment,
      photo_url: input.photoUrl ?? null,
      order_reference: orderRef,
      is_verified_buyer: isVerifiedBuyer,
      status: "pending",
    }),
    quietMissingTable: true,
  });

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return {
      ok: false,
      status: 503,
      error: "Reviews are not enabled yet (Phase 7 migration pending).",
    };
  }
  if (res.error) {
    return { ok: false, status: 502, error: "Could not submit your review right now." };
  }

  return { ok: true };
}

export async function fetchAdminReviews(): Promise<
  | {
      ok: true;
      reviews: AdminProductReviewRecord[];
      counts: Record<ProductReviewStatus, number>;
      tableMissing: boolean;
    }
  | { ok: false; error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE" }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const res = await supabaseRestRequest<RawReviewRow[]>(
    "product_reviews?select=id,product_id,customer_name,rating,comment,photo_url,order_reference,is_verified_buyer,status,created_at,products(name,slug)&order=created_at.desc&limit=300",
    { quietMissingTable: true },
  );

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return {
      ok: true,
      reviews: [],
      counts: { pending: 0, approved: 0, rejected: 0 },
      tableMissing: true,
    };
  }

  if (res.error || !Array.isArray(res.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  const counts: Record<ProductReviewStatus, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
  };

  const reviews: AdminProductReviewRecord[] = res.data.map((r) => {
    const prod = Array.isArray(r.products) ? r.products[0] : r.products;
    const status: ProductReviewStatus =
      r.status === "approved" || r.status === "rejected" ? r.status : "pending";
    counts[status] += 1;

    return {
      id: r.id,
      productId: r.product_id,
      productName: prod?.name || "Jersey",
      productSlug: prod?.slug || "",
      customerName: r.customer_name,
      rating: Math.min(5, Math.max(1, Math.round(r.rating || 5))),
      comment: r.comment,
      photoUrl: r.photo_url ?? null,
      orderReference: r.order_reference ?? null,
      isVerifiedBuyer: r.is_verified_buyer === true,
      status,
      createdAt: r.created_at,
    };
  });

  return { ok: true, reviews, counts, tableMissing: false };
}

export async function fetchPendingReviewsCount(): Promise<number> {
  if (!isSupabaseConfigured()) return 0;
  try {
    const res = await supabaseRestRequest<{ id: string }[]>(
      "product_reviews?select=id&status=eq.pending&limit=1",
      {
        headers: { Prefer: "count=exact" },
        quietMissingTable: true,
      },
    );
    if (res.error || typeof res.totalCount !== "number") return 0;
    return res.totalCount;
  } catch {
    return 0;
  }
}

export async function moderateReviewStatus(
  id: string,
  status: ProductReviewStatus,
): Promise<
  | { ok: true; productSlug: string | null }
  | { ok: false; status: number; error: string }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Database is not configured." };
  }

  const res = await supabaseRestRequest<RawReviewRow[]>(
    `product_reviews?id=eq.${encodeURIComponent(id)}&select=id,product_id,products(slug)`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status }),
      quietMissingTable: true,
    },
  );

  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, status: 404, error: "Review not found." };
  }

  const prod = Array.isArray(res.data[0].products)
    ? res.data[0].products[0]
    : res.data[0].products;
  return { ok: true, productSlug: prod?.slug || null };
}

export async function deleteReviewById(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Database is not configured." };
  }
  const res = await supabaseRestRequest(
    `product_reviews?id=eq.${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
      quietMissingTable: true,
    },
  );
  if (res.error) return { ok: false, error: "Could not delete review." };
  return { ok: true };
}
