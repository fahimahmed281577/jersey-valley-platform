"use client";

import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { computeCartPromotions } from "@/lib/promotions";

type Props = {
  itemCount: number;
  subtotalBDT: number;
  baseDeliveryChargeBDT: number;
  compact?: boolean;
};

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

  if (!promo.isEnabled || itemCount === 0 || !promo.bannerText) return null;

  const isFullyUnlocked = promo.progressPercent >= 100 && promo.unlockedLabel !== null;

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
        <div
          className={
            isFullyUnlocked
              ? "h-full rounded-full bg-emerald-600 transition-all duration-300"
              : "h-full rounded-full bg-storm transition-all duration-300"
          }
          style={{ width: `${promo.progressPercent}%` }}
        />
      </div>
    </div>
  );
}
