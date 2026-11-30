import { getDeliveryChargeBDT, type DeliveryZone } from "@/lib/delivery";
import {
  computeCartPromotions,
  DEFAULT_PROMOTIONS_CONFIG,
  type PromotionsConfig,
} from "@/lib/promotions";

export type CartPricingItemInput = {
  quantity: number;
  unitPriceBDT: number | null;
  isConceptual?: boolean;
};

export type CartPricingInput = {
  /** Cart line items (used to derive itemCount and subtotalBdt when not explicitly overridden). */
  items?: readonly CartPricingItemInput[];
  /** Optional explicit item count override (e.g. server-validated line count). */
  itemCount?: number;
  /** Optional explicit subtotal override (e.g. server-authoritative subtotal). */
  subtotalBdt?: number | null;
  /** Alias for subtotalBdt used by server order service. */
  subtotalOverrideBdt?: number | null;
  /** Selected delivery zone used to determine base delivery fee unless baseDeliveryFeeBdt is given. */
  deliveryZone?: DeliveryZone;
  /** Optional explicit base delivery fee override in BDT. */
  baseDeliveryFeeBdt?: number;
  /** Promotions configuration (defaults to DEFAULT_PROMOTIONS_CONFIG). */
  promotionsConfig?: Partial<PromotionsConfig>;
  /** Optional validated coupon discount in BDT. */
  couponDiscountBdt?: number;
  /** Optional validated coupon free-shipping flag. */
  couponFreeShipping?: boolean;
  /** True when pricing is in Conceptual Demo Mode (disables bundle/free-delivery promos). */
  isConceptualMode?: boolean;
  /** Alias for isConceptualMode. */
  isConceptualOverride?: boolean;
};

export type CartPricingResult = {
  itemCount: number;
  isConceptual: boolean;
  subtotalBdt: number | null;
  bundleDiscountBdt: number;
  couponDiscountBdt: number;
  baseDeliveryFeeBdt: number;
  deliveryFeeBdt: number;
  freeDeliveryUnlocked: boolean;
  totalBdt: number | null;
};

/**
 * Single Source of Truth for Cart, Drawer, Checkout, and Server Order pricing.
 * ---------------------------------------------------------------------------
 * Deterministically computes:
 * - itemCount
 * - subtotalBdt
 * - bundleDiscountBdt (৳100 for 2 jerseys, ৳200 for 3+ jerseys by default)
 * - deliveryFeeBdt (৳0 FREE when itemCount >= 2 by default, else zone charge)
 * - totalBdt = max(0, subtotalBdt - bundleDiscountBdt - couponDiscountBdt) + deliveryFeeBdt
 *
 * Used identically across CartProvider, CartDrawer, /cart, /checkout (both
 * "Payable Upon Delivery" and "Final Order Total"), and POST /api/orders.
 */
export function calculateCartPricing(input: CartPricingInput): CartPricingResult {
  const items = input.items ?? [];

  const itemCount =
    typeof input.itemCount === "number"
      ? Math.max(0, Math.floor(input.itemCount))
      : items.reduce((sum, item) => sum + Math.max(0, Math.floor(item.quantity)), 0);

  let subtotalBdt: number | null;
  const rawSubtotalOverride =
    input.subtotalBdt !== undefined ? input.subtotalBdt : input.subtotalOverrideBdt;
  if (rawSubtotalOverride !== undefined) {
    subtotalBdt =
      rawSubtotalOverride !== null ? Math.max(0, Math.round(rawSubtotalOverride)) : null;
  } else if (items.length === 0) {
    subtotalBdt = 0;
  } else if (items.some((item) => item.unitPriceBDT === null)) {
    subtotalBdt = null;
  } else {
    subtotalBdt = Math.round(
      items.reduce(
        (sum, item) =>
          sum + Math.max(0, item.unitPriceBDT ?? 0) * Math.max(0, Math.floor(item.quantity)),
        0,
      ),
    );
  }

  const baseDeliveryFeeBdt =
    typeof input.baseDeliveryFeeBdt === "number"
      ? Math.max(0, Math.round(input.baseDeliveryFeeBdt))
      : getDeliveryChargeBDT(input.deliveryZone ?? "inside_sylhet");

  const isConceptual =
    input.isConceptualMode === true ||
    input.isConceptualOverride === true ||
    subtotalBdt === null ||
    items.some((item) => item.isConceptual);

  if (isConceptual || itemCount === 0 || subtotalBdt === null) {
    return {
      itemCount,
      isConceptual: isConceptual || items.length === 0,
      subtotalBdt,
      bundleDiscountBdt: 0,
      couponDiscountBdt: 0,
      baseDeliveryFeeBdt,
      deliveryFeeBdt: baseDeliveryFeeBdt,
      freeDeliveryUnlocked: false,
      totalBdt: subtotalBdt !== null ? subtotalBdt + baseDeliveryFeeBdt : null,
    };
  }

  const config: PromotionsConfig = {
    freeDeliveryMinQty:
      input.promotionsConfig?.freeDeliveryMinQty ??
      DEFAULT_PROMOTIONS_CONFIG.freeDeliveryMinQty,
    bundle2DiscountBdt:
      input.promotionsConfig?.bundle2DiscountBdt ??
      DEFAULT_PROMOTIONS_CONFIG.bundle2DiscountBdt,
    bundle3DiscountBdt:
      input.promotionsConfig?.bundle3DiscountBdt ??
      DEFAULT_PROMOTIONS_CONFIG.bundle3DiscountBdt,
  };

  const promo = computeCartPromotions({
    itemCount,
    subtotalBDT: subtotalBdt,
    baseDeliveryChargeBDT: baseDeliveryFeeBdt,
    config,
  });

  const bundleDiscountBdt = promo.bundleDiscountBDT;
  const subtotalAfterBundle = Math.max(0, subtotalBdt - bundleDiscountBdt);
  const couponDiscountBdt = Math.min(
    subtotalAfterBundle,
    Math.max(0, Math.round(input.couponDiscountBdt ?? 0)),
  );
  const freeDeliveryUnlocked =
    promo.freeDeliveryUnlocked || input.couponFreeShipping === true;
  const deliveryFeeBdt = freeDeliveryUnlocked ? 0 : baseDeliveryFeeBdt;
  const totalBdt =
    Math.max(0, subtotalBdt - bundleDiscountBdt - couponDiscountBdt) +
    deliveryFeeBdt;

  return {
    itemCount,
    isConceptual: false,
    subtotalBdt,
    bundleDiscountBdt,
    couponDiscountBdt,
    baseDeliveryFeeBdt,
    deliveryFeeBdt,
    freeDeliveryUnlocked,
    totalBdt,
  };
}

export const computeCartPricing = calculateCartPricing;
