import type { CouponDiscountType } from "@/types/sales-pack";

export type PromotionsConfig = {
  freeDeliveryMinQty: number;
  bundle2DiscountBdt: number;
  bundle3DiscountBdt: number;
};

export const DEFAULT_PROMOTIONS_CONFIG: PromotionsConfig = {
  freeDeliveryMinQty: 2,
  bundle2DiscountBdt: 100,
  bundle3DiscountBdt: 200,
};

export type CartPromotionsResult = {
  bundleDiscountBDT: number;
  freeDeliveryUnlocked: boolean;
  effectiveDeliveryChargeBDT: number;
  progressPercent: number;
  bannerText: string;
  unlockedLabel: string | null;
  isEnabled: boolean;
};

/**
 * Pure deterministic calculation for Dynamic Cart Bundle & Free Delivery.
 * Used identically on the Client (Cart Drawer / Checkout) and Server (/api/orders).
 */
export function computeCartPromotions(params: {
  itemCount: number;
  subtotalBDT: number;
  baseDeliveryChargeBDT: number;
  config: PromotionsConfig;
}): CartPromotionsResult {
  const qty = Math.max(0, Math.floor(params.itemCount));
  const subtotal = Math.max(0, Math.round(params.subtotalBDT));
  const baseDelivery = Math.max(0, Math.round(params.baseDeliveryChargeBDT));

  const freeMinQty = Math.max(0, Math.floor(params.config.freeDeliveryMinQty || 0));
  const b2 = Math.max(0, Math.round(params.config.bundle2DiscountBdt || 0));
  const b3 = Math.max(0, Math.round(params.config.bundle3DiscountBdt || 0));

  const isEnabled = freeMinQty > 0 || b2 > 0 || b3 > 0;
  if (!isEnabled || qty === 0) {
    return {
      bundleDiscountBDT: 0,
      freeDeliveryUnlocked: false,
      effectiveDeliveryChargeBDT: baseDelivery,
      progressPercent: 0,
      bannerText: "",
      unlockedLabel: null,
      isEnabled,
    };
  }

  let rawBundleDiscount = 0;
  if (qty >= 3 && b3 > 0) {
    rawBundleDiscount = Math.max(b3, b2);
  } else if (qty >= 2 && b2 > 0) {
    rawBundleDiscount = b2;
  }

  const bundleDiscountBDT = Math.min(subtotal, rawBundleDiscount);
  const freeDeliveryUnlocked = freeMinQty > 0 && qty >= freeMinQty;
  const effectiveDeliveryChargeBDT = freeDeliveryUnlocked ? 0 : baseDelivery;

  // Build motivating progress text & percentage
  const targetQty =
    qty < (freeMinQty || 2)
      ? freeMinQty || 2
      : qty < 3 && b3 > b2
        ? 3
        : Math.max(freeMinQty || 2, 2);

  const progressPercent = Math.min(100, Math.round((qty / targetQty) * 100));

  const unlockedParts: string[] = [];
  if (freeDeliveryUnlocked) unlockedParts.push("FREE Delivery");
  if (bundleDiscountBDT > 0) {
    unlockedParts.push(`৳${bundleDiscountBDT} Bundle Savings`);
  }

  const unlockedLabel =
    unlockedParts.length > 0 ? `Unlocked: ${unlockedParts.join(" + ")}!` : null;

  let bannerText = "";
  if (qty < (freeMinQty || 2)) {
    const need = (freeMinQty || 2) - qty;
    const rewardParts: string[] = [];
    if (freeMinQty > 0 && qty + need >= freeMinQty) rewardParts.push("FREE Delivery");
    if (b2 > 0 && qty + need >= 2) rewardParts.push(`৳${b2} Bundle Savings`);
    bannerText = `Add ${need} more ${need === 1 ? "jersey" : "jerseys"} to unlock ${rewardParts.join(" + ")}!`;
  } else if (qty === 2 && b3 > b2) {
    bannerText = `${unlockedLabel ?? "Great choice!"} Add 1 more jersey for ৳${b3} Bundle Savings!`;
  } else {
    bannerText = unlockedLabel ?? "Bundle savings applied!";
  }

  return {
    bundleDiscountBDT,
    freeDeliveryUnlocked,
    effectiveDeliveryChargeBDT,
    progressPercent,
    bannerText,
    unlockedLabel,
    isEnabled,
  };
}

export type CouponEvaluatable = {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderBDT: number;
  maxDiscountBDT: number | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
  startsAt: string | null;
  expiresAt: string | null;
};

export type CouponEvaluationResult =
  | {
      valid: true;
      couponDiscountBDT: number;
      freeShippingApplied: boolean;
      summary: string;
    }
  | {
      valid: false;
      reason: string;
    };

/**
 * Pure authoritative server-side coupon evaluation.
 * Enforces isActive, startsAt/expiresAt, minOrderBDT, usageLimit, percentage max cap,
 * and never lets discount exceed subtotalAfterBundleBDT.
 */
export function evaluateCouponDiscount(params: {
  coupon: CouponEvaluatable;
  subtotalAfterBundleBDT: number;
  deliveryChargeBDT: number;
  now?: Date;
}): CouponEvaluationResult {
  const { coupon } = params;
  const now = params.now ?? new Date();
  const subtotal = Math.max(0, Math.round(params.subtotalAfterBundleBDT));

  if (!coupon.isActive) {
    return { valid: false, reason: "This promo code is currently paused." };
  }

  if (coupon.startsAt) {
    const startTs = Date.parse(coupon.startsAt);
    if (Number.isFinite(startTs) && now.getTime() < startTs) {
      return { valid: false, reason: "This promo code is not active yet." };
    }
  }

  if (coupon.expiresAt) {
    const expTs = Date.parse(coupon.expiresAt);
    if (Number.isFinite(expTs) && now.getTime() > expTs) {
      return { valid: false, reason: "This promo code has expired." };
    }
  }

  if (
    coupon.usageLimit !== null &&
    coupon.usageLimit >= 0 &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    return { valid: false, reason: "This promo code has reached its usage limit." };
  }

  if (subtotal < coupon.minOrderBDT) {
    return {
      valid: false,
      reason: `Minimum order of ৳${coupon.minOrderBDT} required for code ${coupon.code}.`,
    };
  }

  if (coupon.discountType === "free_shipping") {
    return {
      valid: true,
      couponDiscountBDT: 0,
      freeShippingApplied: true,
      summary: `Free Delivery unlocked with ${coupon.code}`,
    };
  }

  if (coupon.discountType === "percentage") {
    const pct = Math.min(100, Math.max(0, coupon.discountValue));
    let discount = Math.round((subtotal * pct) / 100);
    if (coupon.maxDiscountBDT !== null && coupon.maxDiscountBDT >= 0) {
      discount = Math.min(discount, coupon.maxDiscountBDT);
    }
    discount = Math.min(subtotal, Math.max(0, discount));
    return {
      valid: true,
      couponDiscountBDT: discount,
      freeShippingApplied: false,
      summary: `${pct}% off (-৳${discount}) applied`,
    };
  }

  // fixed_bdt
  const fixed = Math.min(subtotal, Math.max(0, Math.round(coupon.discountValue)));
  return {
    valid: true,
    couponDiscountBDT: fixed,
    freeShippingApplied: false,
    summary: `৳${fixed} off applied`,
  };
}

/**
 * Pure Net Profit math helper (shared by Analytics service and QA tests).
 */
export function computeNetProfitMetrics(params: {
  grossRevenueBDT: number;
  estimatedCogsBDT: number;
  estimatedPrintCostBDT: number;
  discountsGivenBDT: number;
  orderCount: number;
}): {
  netProfitBDT: number;
  profitMarginPercent: number;
  averageOrderValueBDT: number;
} {
  const gross = Math.max(0, Math.round(params.grossRevenueBDT));
  const cogs = Math.max(0, Math.round(params.estimatedCogsBDT));
  const printCost = Math.max(0, Math.round(params.estimatedPrintCostBDT));
  const discounts = Math.max(0, Math.round(params.discountsGivenBDT));
  const netProfitBDT = gross - cogs - printCost;
  const profitMarginPercent =
    gross > 0 ? Math.round((netProfitBDT / gross) * 1000) / 10 : 0;
  const averageOrderValueBDT =
    params.orderCount > 0 ? Math.round(gross / params.orderCount) : 0;

  void discounts;
  return {
    netProfitBDT,
    profitMarginPercent,
    averageOrderValueBDT,
  };
}
