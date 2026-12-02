"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { formatBDT } from "@/lib/money";
import { MAX_QTY_PER_LINE } from "@/lib/validation";
import { cn } from "@/lib/cn";
import { JerseyMock } from "@/components/home/JerseyMock";
import type { CartItem, CartValidationItemResult } from "@/types/cart";
import { imageBlurProps } from "@/lib/image-blur";

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

export type CartItemRowProps = {
  item: CartItem;
  onIncrement: (lineKey: string) => void;
  onDecrement: (lineKey: string) => void;
  onRemove: (lineKey: string) => void;
  onNavigate?: () => void;
  compact?: boolean;
  /**
   * Server-authoritative validation for THIS line (JV-FIN-003).
   * Display-only: it drives the OUT OF STOCK / LOW STOCK badges so the cart
   * shows the same live stock state as checkout, without touching pricing math.
   */
  validation?: CartValidationItemResult;
};

export function CartItemRow({
  item,
  onIncrement,
  onDecrement,
  onRemove,
  onNavigate,
  compact = false,
  validation,
}: CartItemRowProps) {
  const [isRemoving, setIsRemoving] = useState(false);
  const removeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (removeTimerRef.current !== null) {
        window.clearTimeout(removeTimerRef.current);
      }
    };
  }, []);

  function triggerRemove() {
    if (isRemoving) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      onRemove(item.lineKey);
      return;
    }
    setIsRemoving(true);
    removeTimerRef.current = window.setTimeout(() => {
      onRemove(item.lineKey);
    }, 220);
  }

  function handleDecrement() {
    if (isRemoving) return;
    if (item.quantity <= 1) {
      triggerRemove();
      return;
    }
    onDecrement(item.lineKey);
  }

  function handleIncrement() {
    if (isRemoving || item.quantity >= MAX_QTY_PER_LINE) return;
    onIncrement(item.lineKey);
  }

  const hasCustomPrint = Boolean(
    item.customPrint?.name || item.customPrint?.number,
  );
  const lineSubtotal =
    item.unitPriceBDT !== null ? item.unitPriceBDT * item.quantity : null;

  return (
    <article
      data-removing={isRemoving ? "true" : undefined}
      className={cn(
        "jv-row flex gap-3.5 rounded-xl border border-line/50 bg-white shadow-xs sm:gap-4",
        compact ? "p-3.5" : "p-4 sm:p-5",
      )}
    >
      {/* Jersey Studio Thumbnail */}
      <Link
        href={`/products/${item.slug}`}
        onClick={onNavigate}
        aria-label={`View ${item.name} (${item.size})`}
        className={cn(
          "relative shrink-0 overflow-hidden rounded-lg bg-ink-deep p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
          compact ? "h-22 w-18" : "h-26 w-22 sm:h-28 sm:w-24",
        )}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(80% 80% at 50% 30%, rgba(2,239,240,0.22), rgba(8,32,38,0) 70%)",
          }}
        />
        {item.imageUrl ? (
          <Image
            src={item.imageUrl}
            alt={`${item.name} ${item.size}`}
            fill
            sizes="(max-width: 768px) 200px, 300px"
            className="jv-img-reveal object-contain drop-shadow-[0_8px_14px_rgba(0,0,0,0.5)]"
            {...imageBlurProps(item.imageUrl, "dark")}
          />
        ) : (
          <JerseyMock
            uid={`cart-item-${item.lineKey}`}
            colourway={item.colourway}
            view={hasCustomPrint ? "back" : "front"}
            customName={item.customPrint?.name}
            customNumber={item.customPrint?.number}
            className="relative z-10 drop-shadow-[0_8px_14px_rgba(0,0,0,0.5)]"
          />
        )}
      </Link>

      {/* Item Details & Controls */}
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-sans text-sm font-bold leading-snug text-ink sm:text-base">
                <Link
                  href={`/products/${item.slug}`}
                  onClick={onNavigate}
                  className="hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  {item.name}
                </Link>
              </h3>
              <p className="mt-0.5 text-xs font-medium text-muted">
                {[item.club, item.season].filter(Boolean).join(" · ")}
              </p>
            </div>

            <button
              type="button"
              onClick={triggerRemove}
              disabled={isRemoving}
              aria-label={`Remove ${item.name} (Size ${item.size}) from cart`}
              className="jv-press inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted hover:bg-bone hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
            >
              <TrashIcon className="h-4 w-4" />
            </button>
          </div>

          {/* Size Pill & Custom Print Badge */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-md bg-storm px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-white">
              Size: {item.size}
            </span>
            {hasCustomPrint ? (
              <span className="inline-flex items-center rounded-md border border-storm/30 bg-cyan/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-ink">
                Print: {item.customPrint?.name || "—"} #{item.customPrint?.number || "—"}
              </span>
            ) : null}
            {validation?.stockStatus === "oos" ? (
              <span className="inline-flex items-center rounded-md bg-danger/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-danger">
                Out of stock
              </span>
            ) : null}
            {validation?.stockStatus === "low" ? (
              <span className="inline-flex items-center rounded-md bg-warning/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.05em] text-warning">
                Low stock
              </span>
            ) : null}
            {item.isConceptual ? (
              <span className="inline-flex items-center rounded-md border border-line/40 bg-bone px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-ink-soft">
                Concept Item
              </span>
            ) : null}
          </div>
        </div>

        {/* Bottom row: Quantity Stepper + Price / Subtotal */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-bone pt-2.5">
          <div
            role="group"
            aria-label={`Quantity controls for ${item.name} (Size ${item.size})`}
            className="inline-flex items-center rounded-lg border border-line-strong/60 bg-bone/40"
          >
            <button
              type="button"
              onClick={handleDecrement}
              disabled={isRemoving}
              aria-label={`Decrease quantity of ${item.name} (Size ${item.size})`}
              className="jv-press inline-flex h-11 w-11 items-center justify-center rounded-l-lg text-sm font-bold text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
            >
              −
            </button>
            <span
              key={`qty-${item.quantity}`}
              aria-live="polite"
              className="jv-value-bump inline-flex h-11 min-w-8 items-center justify-center px-2 text-xs font-extrabold tabular-nums text-ink sm:h-9"
            >
              {item.quantity}
            </span>
            <button
              type="button"
              onClick={handleIncrement}
              disabled={isRemoving || item.quantity >= MAX_QTY_PER_LINE}
              aria-label={`Increase quantity of ${item.name} (Size ${item.size})`}
              className="jv-press inline-flex h-11 w-11 items-center justify-center rounded-r-lg text-sm font-bold text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
            >
              +
            </button>
          </div>

          <div className="text-right">
            {lineSubtotal !== null ? (
              <p
                key={`sub-${lineSubtotal}`}
                className="jv-value-bump font-sans text-sm font-extrabold tabular-nums text-ink sm:text-base"
              >
                {formatBDT(lineSubtotal)}
              </p>
            ) : (
              <p className="font-sans text-sm font-extrabold text-ink">
                Price TBA
                <span
                  key={`tba-qty-${item.quantity}`}
                  className="jv-value-bump block text-[11px] font-medium tabular-nums text-muted"
                >
                  Qty: {item.quantity} × TBA
                </span>
              </p>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export default CartItemRow;
