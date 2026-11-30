"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useCart } from "@/components/cart/CartProvider";
import { CartBundleProgressBar } from "@/components/cart/CartBundleProgressBar";
import { CartItemRow } from "@/components/cart/CartItemRow";
import { CartSummary } from "@/components/cart/CartSummary";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { acquireScrollLock, releaseScrollLock } from "@/lib/scroll-lock";
import { JV_FLAGSHIP_EASE } from "@/lib/motion";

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

/** Spring slide-in for the drawer panel (Phase 2 refinement). */
const DRAWER_PANEL_SPRING = { type: "spring", stiffness: 400, damping: 42 } as const;

/** How long the exit animation may run before the panel unmounts. Time-based
    (not animation-completion based) so unmounting is reliable for
    `prefers-reduced-motion` users whose transform exits are skipped. */
const DRAWER_EXIT_MS = 320;

/**
 * Slide-over cart drawer (Phase 2 refinement: framer spring slide-in).
 * ---------------------------------------------------------------------------
 * - Spring slide-in from the right with a blurred backdrop; unmounting is
 *   TIME-BASED so it is reliable under `prefers-reduced-motion` (where
 *   transform exits are skipped and animation-completion events never fire).
 * - Quantity steppers keep the CSS `jv-value-bump`; row removal feedback is
 *   handled inside `CartItemRow` (reduced-motion aware) before state updates.
 * - `Esc` closes, backdrop click closes, body scroll is locked while open,
 *   focus moves to the close button on open and is restored on close.
 */
export function CartDrawer() {
  const {
    items,
    itemCount,
    deliveryZone,
    deliveryChargeBDT,
    bundleDiscountBDT,
    effectiveDeliveryChargeBDT,
    freeDeliveryUnlocked,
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

  const [rendered, setRendered] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  // Time-based mount/unmount around the exit animation window.
  useEffect(() => {
    if (isDrawerOpen) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), DRAWER_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [isDrawerOpen]);

  // Scroll lock + focus management while the drawer is open.
  useEffect(() => {
    if (!isDrawerOpen) return;
    acquireScrollLock();
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 60);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      releaseScrollLock();
      restoreFocusRef.current?.focus?.();
      restoreFocusRef.current = null;
    };
  }, [isDrawerOpen, closeDrawer]);

  if (!rendered) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-heading"
      id="cart-drawer"
    >
      {/* Backdrop */}
      <motion.div
        aria-hidden="true"
        className="flex-1 bg-ink-deep/75 backdrop-blur-xs"
        initial={{ opacity: 0 }}
        animate={{ opacity: isDrawerOpen ? 1 : 0 }}
        transition={{ duration: 0.24 }}
        onClick={closeDrawer}
      />

      {/* Drawer Panel — spring slide-in */}
      <motion.aside
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl will-change-transform"
        role="group"
        aria-roledescription="cart drawer"
        initial={{ x: "100%" }}
        animate={{ x: isDrawerOpen ? "0%" : "100%" }}
        transition={DRAWER_PANEL_SPRING}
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
            <span
              key={`drawer-count-${itemCount}`}
              className="jv-value-bump inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-cyan px-2 text-xs font-extrabold text-storm"
            >
              {itemCount}
            </span>
          </div>

          <button
            ref={closeRef}
            type="button"
            onClick={closeDrawer}
            aria-label="Close cart drawer"
            className="jv-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/25 text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        {/* Dynamic Cart Bundle & Free Delivery Progress Bar */}
        {!isConceptualMode && itemCount > 0 ? (
          <CartBundleProgressBar
            itemCount={itemCount}
            subtotalBDT={subtotalBDT ?? 0}
            baseDeliveryChargeBDT={deliveryChargeBDT}
            compact
          />
        ) : null}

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
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item) => (
                  <motion.div
                    key={item.lineKey}
                    layout
                    transition={{ duration: 0.28, ease: JV_FLAGSHIP_EASE }}
                  >
                    <CartItemRow
                      item={item}
                      onIncrement={incrementItem}
                      onDecrement={decrementItem}
                      onRemove={removeItem}
                      onNavigate={closeDrawer}
                      compact
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            <div className="mt-5">
              <CartSummary
                itemCount={itemCount}
                subtotalBDT={subtotalBDT}
                bundleDiscountBDT={bundleDiscountBDT}
                effectiveDeliveryChargeBDT={effectiveDeliveryChargeBDT}
                freeDeliveryUnlocked={freeDeliveryUnlocked}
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
      </motion.aside>
    </div>
  );
}

export default CartDrawer;
