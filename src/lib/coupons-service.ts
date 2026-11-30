import "server-only";

import { evaluateCouponDiscount } from "@/lib/promotions";
import {
  isSupabaseConfigured,
  supabaseRestRequest,
} from "@/lib/supabase/server";
import type {
  CouponDiscountType,
  CouponRecord,
  CouponValidationPreview,
} from "@/types/sales-pack";

type RawCouponRow = {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  min_order_bdt: number;
  max_discount_bdt: number | null;
  usage_limit: number | null;
  used_count: number;
  is_active: boolean;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

const VALID_TYPES = new Set<CouponDiscountType>([
  "percentage",
  "fixed_bdt",
  "free_shipping",
]);

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function mapCouponRow(row: RawCouponRow): CouponRecord {
  return {
    id: row.id,
    code: row.code,
    discountType: VALID_TYPES.has(row.discount_type as CouponDiscountType)
      ? (row.discount_type as CouponDiscountType)
      : "fixed_bdt",
    discountValue: Math.max(0, Math.round(row.discount_value || 0)),
    minOrderBDT: Math.max(0, Math.round(row.min_order_bdt || 0)),
    maxDiscountBDT:
      typeof row.max_discount_bdt === "number" ? row.max_discount_bdt : null,
    usageLimit: typeof row.usage_limit === "number" ? row.usage_limit : null,
    usedCount: Math.max(0, Math.round(row.used_count || 0)),
    isActive: row.is_active === true,
    startsAt: row.starts_at ?? null,
    expiresAt: row.expires_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function fetchAllCoupons(): Promise<
  | { ok: true; coupons: CouponRecord[]; tableMissing: boolean }
  | { ok: false; error: "ADMIN_DB_NOT_CONFIGURED" | "ADMIN_DB_UNAVAILABLE" }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "ADMIN_DB_NOT_CONFIGURED" };
  }

  const res = await supabaseRestRequest<RawCouponRow[]>(
    "coupons?select=*&order=created_at.desc&limit=200",
    { quietMissingTable: true },
  );

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return { ok: true, coupons: [], tableMissing: true };
  }
  if (res.error || !Array.isArray(res.data)) {
    return { ok: false, error: "ADMIN_DB_UNAVAILABLE" };
  }

  return {
    ok: true,
    coupons: res.data.map(mapCouponRow),
    tableMissing: false,
  };
}

export async function validateCouponForOrder(params: {
  rawCode: string;
  subtotalAfterBundleBDT: number;
  deliveryChargeBDT: number;
}): Promise<
  | { ok: true; coupon: CouponRecord; preview: CouponValidationPreview }
  | { ok: false; error: string }
> {
  const code = normalizeCouponCode(params.rawCode);
  if (code.length < 3 || code.length > 32 || !/^[A-Z0-9_-]+$/.test(code)) {
    return { ok: false, error: "Enter a valid promo code (3–32 letters/numbers)." };
  }

  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Promo codes are unavailable right now." };
  }

  const res = await supabaseRestRequest<RawCouponRow[]>(
    `coupons?code=eq.${encodeURIComponent(code)}&select=*&limit=1`,
    { quietMissingTable: true },
  );

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return { ok: false, error: "Promo code not found." };
  }
  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, error: "Invalid promo code." };
  }

  const coupon = mapCouponRow(res.data[0]);
  const evaluation = evaluateCouponDiscount({
    coupon,
    subtotalAfterBundleBDT: params.subtotalAfterBundleBDT,
    deliveryChargeBDT: params.deliveryChargeBDT,
  });

  if (!evaluation.valid) {
    return { ok: false, error: evaluation.reason };
  }

  return {
    ok: true,
    coupon,
    preview: {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      couponDiscountBDT: evaluation.couponDiscountBDT,
      freeShippingApplied: evaluation.freeShippingApplied,
      summary: evaluation.summary,
    },
  };
}

export async function incrementCouponUsedCount(couponId: string, currentUsedCount: number): Promise<void> {
  if (!isSupabaseConfigured() || !couponId) return;
  try {
    await supabaseRestRequest(
      `coupons?id=eq.${encodeURIComponent(couponId)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          used_count: Math.max(0, Math.round(currentUsedCount)) + 1,
          updated_at: new Date().toISOString(),
        }),
        quietMissingTable: true,
      },
    );
  } catch {
    // Non-blocking
  }
}

export async function createCoupon(input: {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderBDT: number;
  maxDiscountBDT: number | null;
  usageLimit: number | null;
  expiresAt: string | null;
  isActive: boolean;
}): Promise<
  | { ok: true; coupon: CouponRecord }
  | { ok: false; status: number; error: string }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Database is not configured." };
  }

  const code = normalizeCouponCode(input.code);
  if (code.length < 3 || code.length > 32 || !/^[A-Z0-9_-]+$/.test(code)) {
    return {
      ok: false,
      status: 400,
      error: "Coupon code must be 3–32 characters (letters, numbers, - or _).",
    };
  }
  if (!VALID_TYPES.has(input.discountType)) {
    return { ok: false, status: 400, error: "Invalid discount type." };
  }

  const discountValue =
    input.discountType === "free_shipping"
      ? 0
      : Math.max(0, Math.round(input.discountValue));
  if (input.discountType === "percentage" && (discountValue < 1 || discountValue > 100)) {
    return { ok: false, status: 400, error: "Percentage discount must be between 1 and 100." };
  }
  if (input.discountType === "fixed_bdt" && discountValue < 1) {
    return { ok: false, status: 400, error: "Fixed BDT discount must be at least ৳1." };
  }

  const nowIso = new Date().toISOString();
  const res = await supabaseRestRequest<RawCouponRow[]>("coupons?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      code,
      discount_type: input.discountType,
      discount_value: discountValue,
      min_order_bdt: Math.max(0, Math.round(input.minOrderBDT || 0)),
      max_discount_bdt:
        input.maxDiscountBDT !== null && Number.isFinite(input.maxDiscountBDT)
          ? Math.max(0, Math.round(input.maxDiscountBDT))
          : null,
      usage_limit:
        input.usageLimit !== null && Number.isFinite(input.usageLimit)
          ? Math.max(1, Math.round(input.usageLimit))
          : null,
      expires_at: input.expiresAt || null,
      is_active: input.isActive,
      created_at: nowIso,
      updated_at: nowIso,
    }),
    quietMissingTable: true,
  });

  if (res.postgrestCode === "PGRST205" || res.status === 404) {
    return {
      ok: false,
      status: 503,
      error: "Coupons table is not migrated yet. Apply Phase 7 SQL migration.",
    };
  }
  if (res.postgrestCode === "23505" || res.status === 409) {
    return { ok: false, status: 409, error: `Coupon code "${code}" already exists.` };
  }
  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, status: 502, error: "Could not create coupon." };
  }

  return { ok: true, coupon: mapCouponRow(res.data[0]) };
}

export async function updateCoupon(
  id: string,
  patch: Partial<{
    isActive: boolean;
    discountValue: number;
    minOrderBDT: number;
    maxDiscountBDT: number | null;
    usageLimit: number | null;
    expiresAt: string | null;
  }>,
): Promise<
  | { ok: true; coupon: CouponRecord }
  | { ok: false; status: number; error: string }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, error: "Database is not configured." };
  }

  const body: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;
  if (typeof patch.discountValue === "number") {
    body.discount_value = Math.max(0, Math.round(patch.discountValue));
  }
  if (typeof patch.minOrderBDT === "number") {
    body.min_order_bdt = Math.max(0, Math.round(patch.minOrderBDT));
  }
  if (patch.maxDiscountBDT !== undefined) {
    body.max_discount_bdt = patch.maxDiscountBDT;
  }
  if (patch.usageLimit !== undefined) body.usage_limit = patch.usageLimit;
  if (patch.expiresAt !== undefined) body.expires_at = patch.expiresAt;

  const res = await supabaseRestRequest<RawCouponRow[]>(
    `coupons?id=eq.${encodeURIComponent(id)}&select=*`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
      quietMissingTable: true,
    },
  );

  if (res.error || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, status: 404, error: "Coupon not found." };
  }
  return { ok: true, coupon: mapCouponRow(res.data[0]) };
}

export async function deleteCoupon(id: string): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Database is not configured." };
  }
  const res = await supabaseRestRequest(
    `coupons?id=eq.${encodeURIComponent(id)}`,
    { method: "DELETE", headers: { Prefer: "return=minimal" }, quietMissingTable: true },
  );
  if (res.error) return { ok: false, error: "Could not delete coupon." };
  return { ok: true };
}
