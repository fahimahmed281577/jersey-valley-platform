"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart/CartProvider";
import { CartBundleProgressBar } from "@/components/cart/CartBundleProgressBar";
import { CartItemRow } from "@/components/cart/CartItemRow";
import { CartSummary } from "@/components/cart/CartSummary";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Skeleton } from "@/components/ui/Skeleton";
import { calculateCartPricing } from "@/lib/cart-pricing";
import { formatBDT } from "@/lib/money";
import { useAuthoritativeCartValidation } from "@/lib/cart-validation-client";

export function CartPageClient() {
  const siteSettings = useSiteSettings();
  const {
    items,
    itemCount,
    deliveryZone,
    deliveryChargeBDT,
    subtotalBDT,
    isConceptualMode,
    isHydrated,
    expiredNotice,
    dismissExpiredNotice,
    setDeliveryZone,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
    expiresAt,
  } = useCart();

  const {
    status,
    mode,
    priceChanges,
    warnings,
    unavailableMessage,
    authoritativeSubtotalBDT,
    authoritativeDeliveryChargeBDT,
    getValidationForItem,
    revalidateNow,
  } = useAuthoritativeCartValidation({
    isHydrated,
    expiresAt,
    deliveryZone,
    items,
    onExpired: clearCart,
  });

  const effectiveConceptual = isConceptualMode || mode === "conceptual_demo";

  const pricing = useMemo(
    () =>
      calculateCartPricing({
        items,
        itemCount,
        subtotalBdt: authoritativeSubtotalBDT ?? subtotalBDT,
        deliveryZone,
        baseDeliveryFeeBdt: authoritativeDeliveryChargeBDT ?? deliveryChargeBDT,
        isConceptualMode: effectiveConceptual,
        promotionsConfig: {
          freeDeliveryMinQty: siteSettings.operations.freeDeliveryMinQty,
          bundle2DiscountBdt: siteSettings.operations.bundle2DiscountBdt,
          bundle3DiscountBdt: siteSettings.operations.bundle3DiscountBdt,
        },
      }),
    [
      items,
      itemCount,
      authoritativeSubtotalBDT,
      subtotalBDT,
      deliveryZone,
      authoritativeDeliveryChargeBDT,
      deliveryChargeBDT,
      effectiveConceptual,
      siteSettings.operations.freeDeliveryMinQty,
      siteSettings.operations.bundle2DiscountBdt,
      siteSettings.operations.bundle3DiscountBdt,
    ],
  );

  return (
    <div className="bg-white pb-14">
      {/* Dark Storm Green Editorial Header — top padding clears the sticky
          header with generous breathing room (`pt-24 sm:pt-28`), and the
          scroll margin keeps the heading below the header for hash/back nav. */}
      <section
        aria-labelledby="cart-page-heading"
        className="relative isolate overflow-hidden bg-ink-deep pb-10 pt-24 text-white scroll-mt-24 sm:pb-14 sm:pt-28 sm:scroll-mt-28"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(70% 80% at 78% 30%, rgba(2,239,240,0.2) 0%, rgba(15,40,47,0.85) 55%, rgba(8,32,38,1) 100%)",
          }}
        />
        <Container className="relative">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span
                aria-hidden="true"
                className="mb-3 block h-1.5 w-14 rounded-full bg-cyan"
              />
              <h1
                id="cart-page-heading"
                className="font-display text-[clamp(2.5rem,5.5vw,4.25rem)] uppercase leading-[0.9] tracking-[-0.02em] text-white -skew-x-6"
              >
                YOUR <span className="text-cyan">JERSEY CART</span>
              </h1>
              <p className="mt-2.5 text-sm text-white/85 sm:text-base">
                Persistent 7-day guest cart · Each jersey size &amp; custom print is tracked separately.
              </p>
            </div>

            <Link
              href="/shop"
              className="text-xs font-bold uppercase tracking-[0.08em] text-cyan underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
            >
              ← Continue Shopping
            </Link>
          </div>
        </Container>
      </section>

      <Container className="pt-8 sm:pt-10">
        {/* 7-Day Expiration Alert */}
        {expiredNotice ? (
          <div
            role="status"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line/50 bg-bone p-4 text-sm text-ink"
          >
            <p>
              <strong className="font-bold">Guest Cart Expired:</strong> Your
              saved guest cart was older than 7 days and has been automatically
              cleared.
            </p>
            <button
              type="button"
              onClick={dismissExpiredNotice}
              className="text-xs font-bold uppercase tracking-[0.06em] text-accent-text hover:underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Authoritative Cart Validation Alerts (JV-FIN-003) */}
        {status === "expired" && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-danger bg-danger/10 p-4 text-sm font-semibold text-danger"
          >
            <p className="font-bold">Cart Expired</p>
            <p className="mt-1">{warnings[0] || "Your guest cart expired after 7 days and has been cleared."}</p>
          </div>
        )}

        {status === "unavailable" && unavailableMessage && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm text-ink"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p>{unavailableMessage}</p>
              <button
                type="button"
                onClick={revalidateNow}
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-3 text-xs font-bold uppercase tracking-[0.08em] text-cyan transition-colors hover:bg-storm/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Retry Validation
              </button>
            </div>
          </div>
        )}

        {priceChanges.length > 0 && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-cyan/50 bg-cyan/10 p-4 text-sm text-ink"
          >
            <p className="font-bold text-cyan">Price Updates Detected</p>
            <ul className="mt-2 list-disc list-inside space-y-1">
              {priceChanges.map((change) => (
                <li key={change.lineKey}>
                  <span className="font-medium">{change.name}</span> ({change.size}):{" "}
                  {formatBDT(change.previousUnitPriceBDT)} →{" "}
                  <span className="font-bold text-cyan">{formatBDT(change.currentUnitPriceBDT)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Server-authoritative prices have been applied to your cart.
            </p>
          </div>
        )}

        {warnings.length > 0 && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm text-ink"
          >
            <p className="font-bold text-warning">Stock & Availability Notices</p>
            <ul className="mt-2 list-disc list-inside space-y-1">
              {warnings.map((warning, idx) => (
                <li key={idx}>{warning}</li>
              ))}
            </ul>
          </div>
        )}

        {!isHydrated ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="flex flex-col gap-4 lg:col-span-8">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
            <div className="lg:col-span-4">
              <Skeleton className="h-80 w-full rounded-2xl" />
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="jv-state-enter flex flex-col items-center justify-center rounded-2xl border border-line/50 bg-bone/35 px-6 py-16 text-center">
            <h2 className="jv-heading-editorial text-2xl sm:text-3xl text-ink">
              YOUR CART IS CURRENTLY EMPTY
            </h2>
            <p className="mt-2.5 max-w-md text-sm leading-relaxed text-muted sm:text-base">
              Explore our conceptual club, national team, and retro jersey collections, select your size, and add your kit to the cart.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <ButtonLink
                href="/shop"
                variant="primary"
                size="lg"
                className="jv-press font-bold uppercase tracking-[0.08em]"
              >
                SHOP ALL JERSEYS
              </ButtonLink>
              <ButtonLink
                href="/track-order"
                variant="secondary"
                size="lg"
                className="jv-press bg-white font-bold uppercase tracking-[0.08em]"
              >
                TRACK AN ORDER
              </ButtonLink>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
            {/* Left Column: Line Items */}
            <div className="lg:col-span-8">
              {!effectiveConceptual && itemCount > 0 ? (
                <div className="mb-4">
                  <CartBundleProgressBar
                    itemCount={pricing.itemCount}
                    subtotalBDT={pricing.subtotalBdt ?? 0}
                    baseDeliveryChargeBDT={pricing.baseDeliveryFeeBdt}
                  />
                </div>
              ) : null}

              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/40 bg-bone/35 px-4 py-3">
                <p
                  key={`cart-counts-${items.length}-${itemCount}`}
                  className="jv-value-bump text-sm font-bold tabular-nums text-ink"
                >
                  {items.length} Distinct{" "}
                  {items.length === 1 ? "Size Line Item" : "Size Line Items"} (
                  {itemCount} Total {itemCount === 1 ? "Jersey" : "Jerseys"})
                </p>
                <button
                  type="button"
                  onClick={clearCart}
                  className="jv-press text-xs font-bold uppercase tracking-[0.06em] text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear Entire Cart
                </button>
              </div>

              <div className="flex flex-col gap-4">
                {items.map((item) => (
                  <CartItemRow
                    key={item.lineKey}
                    item={item}
                    onIncrement={incrementItem}
                    onDecrement={decrementItem}
                    onRemove={removeItem}
                    validation={getValidationForItem(item.lineKey)}
                  />
                ))}
              </div>
            </div>

            {/* Right Column: Order Summary */}
            <div className="lg:col-span-4">
              <CartSummary
                itemCount={pricing.itemCount}
                subtotalBDT={pricing.subtotalBdt}
                bundleDiscountBDT={pricing.bundleDiscountBdt}
                effectiveDeliveryChargeBDT={pricing.deliveryFeeBdt}
                freeDeliveryUnlocked={pricing.freeDeliveryUnlocked}
                deliveryZone={deliveryZone}
                deliveryChargeBDT={pricing.baseDeliveryFeeBdt}
                totalBDT={pricing.totalBdt}
                isConceptualMode={effectiveConceptual}
                onSelectDeliveryZone={setDeliveryZone}
              />
            </div>
          </div>
        )}
      </Container>
    </div>
  );
}

export default CartPageClient;
