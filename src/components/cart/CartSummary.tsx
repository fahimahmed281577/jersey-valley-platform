"use client";

import {
  DELIVERY_ZONES,
  getDeliveryZoneLabel,
  type DeliveryZone,
} from "@/lib/delivery";
import { formatBDT } from "@/lib/money";
import { cn } from "@/lib/cn";
import { ButtonLink } from "@/components/ui/ButtonLink";

export type CartSummaryProps = {
  itemCount: number;
  subtotalBDT: number | null;
  bundleDiscountBDT: number;
  effectiveDeliveryChargeBDT: number;
  freeDeliveryUnlocked: boolean;
  deliveryZone: DeliveryZone;
  deliveryChargeBDT: number;
  totalBDT: number | null;
  isConceptualMode: boolean;
  onSelectDeliveryZone: (zone: DeliveryZone) => void;
  onNavigate?: () => void;
  showFullCartLink?: boolean;
};

export function CartSummary({
  itemCount,
  subtotalBDT,
  bundleDiscountBDT,
  effectiveDeliveryChargeBDT,
  freeDeliveryUnlocked,
  deliveryZone,
  deliveryChargeBDT,
  totalBDT,
  isConceptualMode,
  onSelectDeliveryZone,
  onNavigate,
  showFullCartLink = false,
}: CartSummaryProps) {
  return (
    <div className="rounded-2xl border border-line/50 bg-bone/45 p-5 shadow-xs">
      <div className="flex items-center justify-between border-b border-line/40 pb-3.5">
        <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
          ORDER SUMMARY
        </h2>
        <span
          key={`count-${itemCount}`}
          className="jv-value-bump rounded-md bg-storm px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] tabular-nums text-cyan"
        >
          {itemCount} {itemCount === 1 ? "Item" : "Items"}
        </span>
      </div>

      {/* Confirmed Sylhet Delivery Zone Selector */}
      <fieldset className="mt-4 border-b border-line/40 pb-4">
        <legend className="text-xs font-bold uppercase tracking-[0.08em] text-ink">
          Delivery Location (Sylhet / Nationwide)
        </legend>
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DELIVERY_ZONES.map((zone) => {
            const selected = deliveryZone === zone.id;
            return (
              <button
                key={zone.id}
                type="button"
                onClick={() => onSelectDeliveryZone(zone.id)}
                aria-pressed={selected}
                className={cn(
                  "jv-press flex items-center justify-between rounded-lg border px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                  selected
                    ? "border-storm bg-storm text-white shadow-xs ring-2 ring-cyan/40"
                    : "border-line-strong/60 bg-white text-ink hover:border-storm",
                )}
              >
                <span className="text-xs font-bold">{zone.label}</span>
                <span
                  className={cn(
                    "text-xs font-extrabold tabular-nums",
                    selected ? "text-cyan" : "text-ink",
                  )}
                >
                  {formatBDT(zone.chargeBDT)}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Price Breakdown */}
      <dl className="mt-4 flex flex-col gap-2.5 text-sm">
        <div className="flex items-center justify-between">
          <dt className="font-medium text-muted">Merchandise Subtotal</dt>
          <dd
            key={`subtotal-${subtotalBDT ?? "tba"}`}
            className="jv-value-bump font-bold tabular-nums text-ink"
          >
            {subtotalBDT !== null ? formatBDT(subtotalBDT) : "Price TBA (Concept)"}
          </dd>
        </div>

        {bundleDiscountBDT > 0 ? (
          <div className="flex items-center justify-between">
            <dt className="font-medium text-muted text-accent-text">
              Bundle Savings
            </dt>
            <dd
              key="bundle-discount"
              className="jv-value-bump font-bold tabular-nums text-accent-text"
            >
              −{formatBDT(bundleDiscountBDT)}
            </dd>
          </div>
        ) : null}

        <div className="flex items-center justify-between">
          <dt className="font-medium text-muted">
            Delivery ({getDeliveryZoneLabel(deliveryZone)})
            {freeDeliveryUnlocked ? " — FREE" : ""}
          </dt>
          <dd
            key={`delivery-${effectiveDeliveryChargeBDT}`}
            className="jv-value-bump font-bold tabular-nums text-ink"
          >
            {effectiveDeliveryChargeBDT === 0 ? "FREE" : formatBDT(effectiveDeliveryChargeBDT)}
          </dd>
        </div>

        <div className="flex items-center justify-between">
          <dt className="font-medium text-muted">Payment Method</dt>
          <dd className="rounded bg-white px-2 py-0.5 text-xs font-bold uppercase tracking-[0.05em] text-ink">
            Cash on Delivery
          </dd>
        </div>

        <div className="mt-2 flex items-baseline justify-between border-t border-line/40 pt-3">
          <dt className="font-display text-lg uppercase tracking-tight text-ink -skew-x-6">
            Estimated Total
          </dt>
          <dd
            key={`total-${totalBDT ?? "tba"}-${deliveryChargeBDT}`}
            className="jv-value-bump text-right font-sans text-lg font-extrabold tabular-nums text-ink"
          >
            {totalBDT !== null ? (
              formatBDT(totalBDT)
            ) : (
              <span>
                Price TBA + {formatBDT(deliveryChargeBDT)}
                <span className="block text-[11px] font-medium text-muted">
                  Conceptual Demo Mode
                </span>
              </span>
            )}
          </dd>
        </div>
      </dl>

      {/* Conceptual Demo Mode Banner */}
      {isConceptualMode ? (
        <div className="mt-4 rounded-xl border border-line/50 bg-white p-3">
          <p className="border-l-2 border-cyan pl-2.5 text-xs leading-relaxed text-ink-soft">
            <strong className="font-bold text-ink">Conceptual Demo Mode:</strong>{" "}
            Real catalogue prices are not yet seeded. Delivery charges (
            {formatBDT(70)} Inside Sylhet / {formatBDT(120)} Outside Sylhet) are
            confirmed, while merchandise prices remain{" "}
            <span className="font-semibold">Price TBA</span>.
          </p>
        </div>
      ) : null}

      {/* Actions */}
      <div className="mt-5 flex flex-col gap-2.5">
        <ButtonLink
          href="/checkout"
          variant="primary"
          size="lg"
          onClick={onNavigate}
          className="w-full font-bold uppercase tracking-[0.08em]"
        >
          PROCEED TO CHECKOUT
        </ButtonLink>

        {showFullCartLink ? (
          <ButtonLink
            href="/cart"
            variant="secondary"
            size="md"
            onClick={onNavigate}
            className="w-full bg-white font-bold uppercase tracking-[0.08em]"
          >
            VIEW FULL CART PAGE
          </ButtonLink>
        ) : null}
      </div>
    </div>
  );
}

export default CartSummary;
