import "server-only";

import { revalidatePath } from "next/cache";

import { jsonError, jsonOk } from "@/lib/server/admin/http";
import { isValidUuid } from "@/lib/server/admin/orders-service";
import { guardAdminApiPermission } from "@/lib/server/admin/rbac";
import {
  createCoupon,
  deleteCoupon,
  fetchAllCoupons,
  updateCoupon,
} from "@/lib/coupons-service";
import type { CouponDiscountType } from "@/types/sales-pack";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "coupons:manage");
  if (!gate.ok) return gate.response;

  const result = await fetchAllCoupons();
  if (!result.ok) {
    return jsonError(
      result.error === "ADMIN_DB_NOT_CONFIGURED" ? 503 : 502,
      result.error,
    );
  }
  return jsonOk(result);
}

export async function POST(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "coupons:manage", {
    mutation: true,
    scope: "coupons:create",
  });
  if (!gate.ok) return gate.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError(400, "INVALID_JSON", { message: "Malformed JSON payload." });
  }

  const code = typeof body.code === "string" ? body.code : "";
  const discountType = body.discountType as CouponDiscountType;
  const discountValue = Number(body.discountValue ?? 0);
  const minOrderBDT = Number(body.minOrderBDT ?? 0);
  const maxDiscountBDT =
    body.maxDiscountBDT === null ||
    body.maxDiscountBDT === "" ||
    body.maxDiscountBDT === undefined
      ? null
      : Number(body.maxDiscountBDT);
  const usageLimit =
    body.usageLimit === null ||
    body.usageLimit === "" ||
    body.usageLimit === undefined
      ? null
      : Number(body.usageLimit);
  const expiresAt =
    typeof body.expiresAt === "string" && body.expiresAt.trim()
      ? body.expiresAt.trim()
      : null;
  const isActive = body.isActive !== false;

  const created = await createCoupon({
    code,
    discountType,
    discountValue,
    minOrderBDT,
    maxDiscountBDT,
    usageLimit,
    expiresAt,
    isActive,
  });

  if (!created.ok) {
    return jsonError(created.status, "COUPON_CREATE_FAILED", {
      message: created.error,
    });
  }

  revalidatePath("/cart");
  revalidatePath("/checkout");
  return jsonOk({ coupon: created.coupon }, { status: 201 });
}

export async function PATCH(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "coupons:manage", {
    mutation: true,
    scope: "coupons:update",
  });
  if (!gate.ok) return gate.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError(400, "INVALID_JSON", { message: "Malformed JSON payload." });
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ID", { message: "Invalid coupon ID." });
  }

  const updated = await updateCoupon(id, {
    isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    discountValue:
      typeof body.discountValue === "number" ? body.discountValue : undefined,
    minOrderBDT:
      typeof body.minOrderBDT === "number" ? body.minOrderBDT : undefined,
    maxDiscountBDT:
      body.maxDiscountBDT === null
        ? null
        : typeof body.maxDiscountBDT === "number"
          ? body.maxDiscountBDT
          : undefined,
    usageLimit:
      body.usageLimit === null
        ? null
        : typeof body.usageLimit === "number"
          ? body.usageLimit
          : undefined,
    expiresAt:
      body.expiresAt === null
        ? null
        : typeof body.expiresAt === "string"
          ? body.expiresAt
          : undefined,
  });

  if (!updated.ok) {
    return jsonError(updated.status, "COUPON_UPDATE_FAILED", {
      message: updated.error,
    });
  }

  revalidatePath("/cart");
  revalidatePath("/checkout");
  return jsonOk({ coupon: updated.coupon });
}

export async function DELETE(request: Request): Promise<Response> {
  const gate = await guardAdminApiPermission(request, "coupons:manage", {
    mutation: true,
    scope: "coupons:delete",
  });
  if (!gate.ok) return gate.response;

  const url = new URL(request.url);
  const id = url.searchParams.get("id") ?? "";
  if (!isValidUuid(id)) {
    return jsonError(400, "INVALID_ID", { message: "Invalid coupon ID." });
  }

  const res = await deleteCoupon(id);
  if (!res.ok) {
    return jsonError(502, "COUPON_DELETE_FAILED", {
      message: res.error || "Could not delete coupon.",
    });
  }

  revalidatePath("/cart");
  revalidatePath("/checkout");
  return jsonOk({ deleted: true });
}
