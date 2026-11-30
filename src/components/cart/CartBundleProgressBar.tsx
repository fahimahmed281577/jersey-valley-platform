"use client";

import { useEffect, useRef, useState } from "react";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { computeCartPromotions } from "@/lib/promotions";
import { cn } from "@/lib/cn";

type Props = {
  itemCount: number;
  subtotalBDT: number;
  baseDeliveryChargeBDT: number;
  compact?: boolean;
};

/** How long the unlock micro-celebration pulse runs (matches the CSS keyframe). */
const CELEBRATE_MS = 620;

export function CartBundleProgressBar({
  itemCount,
  subtotalBDT,
  baseDeliveryChargeBDT,
  compact = false,
}: Props) {
  const settings = useSiteSettings();
  const promo = computeCartPromotions({
    itemCount,
    subtotalBDT,
    baseDeliveryChargeBDT,
    config: {
      freeDeliveryMinQty: settings.operations.freeDeliveryMinQty,
      bundle2DiscountBdt: settings.operations.bundle2DiscountBdt,
      bundle3DiscountBdt: settings.operations.bundle3DiscountBdt,
    },
  });

  const isFullyUnlocked =
    promo.progressPercent >= 100 && promo.unlockedLabel !== null;

  // Micro-celebration: pulse ONLY on the false -> true transition of a reward
  // tier, never on every re-render while already unlocked.
  const wasUnlockedRef = useRef(isFullyUnlocked);
  const [celebrate, setCelebrate] = useState(false);
  const celebrateTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const wasUnlocked = wasUnlockedRef.current;
    wasUnlockedRef.current = isFullyUnlocked;

    if (!isFullyUnlocked || wasUnlocked) return;

    setCelebrate(true);
    if (celebrateTimerRef.current !== null) {
      window.clearTimeout(celebrateTimerRef.current);
    }
    celebrateTimerRef.current = window.setTimeout(
      () => setCelebrate(false),
      CELEBRATE_MS,
    );
  }, [isFullyUnlocked]);

  useEffect(() => {
    return () => {
      if (celebrateTimerRef.current !== null) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    };
  }, []);

  if (!promo.isEnabled || itemCount === 0 || !promo.bannerText) return null;

  const clampedPercent = Math.max(0, Math.min(100, promo.progressPercent));

  return (
    <div
      className={
        compact
          ? "border-b border-line/40 bg-bone/75 px-5 py-3"
          : "rounded-xl border border-storm/25 bg-bone/70 p-4"
      }
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ink">
        <span className="leading-snug">{promo.bannerText}</span>
        <span className="shrink-0 font-mono text-[11px] font-bold text-storm tabular-nums">
          {promo.progressPercent}%
        </span>
      </div>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-line/40"
        role="progressbar"
        aria-valuenow={promo.progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Bundle and free delivery progress"
      >
        {/* GPU-only fill: scaleX transform (never an animated `width` layout
            property). The cyan shimmer sweep + unlock pulse are CSS-driven and
            disabled for `prefers-reduced-motion` users. */}
        <div
          className={cn(
            "jv-bundle-fill h-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
            isFullyUnlocked ? "bg-emerald-600" : "bg-storm",
            celebrate ? "jv-bundle-celebrate" : null,
          )}
          style={{ transform: `scaleX(${clampedPercent / 100})` }}
        />
      </div>
    </div>
  );
}

export default CartBundleProgressBar;
