"use client";

import { useEffect, useState } from "react";
import { useCart } from "@/components/cart/CartProvider";
import { CartItemRow } from "@/components/cart/CartItemRow";
import { CartSummary } from "@/components/cart/CartSummary";
import { ButtonLink } from "@/components/ui/ButtonLink";

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-5 w-5"}
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function CartDrawer() {
  const {
    items,
    itemCount,
    deliveryZone,
    deliveryChargeBDT,
    subtotalBDT,
    totalBDT,
    isConceptualMode,
    isDrawerOpen,
    expiredNotice,
    closeDrawer,
    dismissExpiredNotice,
    setDeliveryZone,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
  } = useCart();

  const [rendered, setRendered] = useState(isDrawerOpen);
  const [visible, setVisible] = useState(isDrawerOpen);

  useEffect(() => {
    if (isDrawerOpen) {
      setRendered(true);
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (reducedMotion) {
        setVisible(true);
        return;
      }
      const raf = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }

    setVisible(false);
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reducedMotion) {
      setRendered(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, 360);
    return () => window.clearTimeout(timer);
  }, [isDrawerOpen]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen, closeDrawer]);

  if (!rendered) return null;

  return (
    <div
      className="jv-drawer-backdrop fixed inset-0 z-50 flex justify-end bg-ink-deep/75 backdrop-blur-xs"
      data-open={visible}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-heading"
      id="cart-drawer"
    >
      {/* Backdrop click target */}
      <div
        aria-hidden="true"
        className="flex-1"
        onClick={closeDrawer}
      />

      {/* Drawer Panel */}
      <div
        className="jv-drawer-panel flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
        data-open={visible}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-line/40 bg-ink-deep px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <h2
              id="cart-drawer-heading"
              className="font-display text-2xl uppercase tracking-tight text-white -skew-x-6"
            >
              YOUR CART
            </h2>
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-cyan px-2 text-xs font-extrabold text-storm">
              {itemCount}
            </span>
          </div>

          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close cart drawer"
            className="jv-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        {/* 7-Day Expiration Notice Banner */}
        {expiredNotice ? (
          <div
            role="status"
            className="flex items-center justify-between gap-2 border-b border-line/40 bg-bone px-5 py-3 text-xs text-ink"
          >
            <span>
              Your previous guest cart expired after 7 days and has been reset.
            </span>
            <button
              type="button"
              onClick={dismissExpiredNotice}
              className="font-bold uppercase tracking-wide text-accent-text hover:underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Drawer Body */}
        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <p className="font-display text-2xl uppercase tracking-tight text-ink -skew-x-6">
              YOUR CART IS EMPTY
            </p>
            <p className="mt-2 max-w-xs text-sm text-muted">
              Select your size on any club, national team, or retro jersey to add it to your persistent 7-day guest cart.
            </p>
            <ButtonLink
              href="/shop"
              variant="primary"
              size="md"
              onClick={closeDrawer}
              className="mt-6 font-bold uppercase tracking-[0.08em]"
            >
              BROWSE ALL JERSEYS
            </ButtonLink>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                Saved for 7 Days · Separate Sizes Preserved
              </p>
              <button
                type="button"
                onClick={clearCart}
                className="text-xs font-bold uppercase tracking-[0.06em] text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Clear Cart
              </button>
            </div>

            <div className="flex flex-col gap-3">
              {items.map((item) => (
                <CartItemRow
                  key={item.lineKey}
                  item={item}
                  onIncrement={incrementItem}
                  onDecrement={decrementItem}
                  onRemove={removeItem}
                  onNavigate={closeDrawer}
                  compact
                />
              ))}
            </div>

            <div className="mt-5">
              <CartSummary
                itemCount={itemCount}
                subtotalBDT={subtotalBDT}
                deliveryZone={deliveryZone}
                deliveryChargeBDT={deliveryChargeBDT}
                totalBDT={totalBDT}
                isConceptualMode={isConceptualMode}
                onSelectDeliveryZone={setDeliveryZone}
                onNavigate={closeDrawer}
                showFullCartLink
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default CartDrawer;
