import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { LOW_STOCK_THRESHOLD } from "@/types/catalogue";
import type { AdminLowStockVariantRow } from "@/types/admin";

export type AdminLowStockPanelProps = {
  variants: readonly AdminLowStockVariantRow[];
  activeProductCount: number;
};

export function AdminLowStockPanel({
  variants,
  activeProductCount,
}: AdminLowStockPanelProps) {
  return (
    <section
      aria-labelledby="low-stock-heading"
      className="flex min-w-0 flex-col rounded-lg border border-line/50 bg-paper"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 px-5 py-4 sm:px-6">
        <div>
          <h2
            id="low-stock-heading"
            className="font-display text-xl uppercase tracking-tight text-ink"
          >
            Low-Stock Watchlist
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Available sizes on active kits with ≤ {LOW_STOCK_THRESHOLD} units (lowest first).
          </p>
        </div>
        <AdminStatusBadge
          label={`${variants.length} ${variants.length === 1 ? "Variant" : "Variants"}`}
          tone={variants.length > 0 ? "warning" : "neutral"}
        />
      </div>

      {variants.length === 0 ? (
        <div className="flex flex-col items-start justify-center gap-2 px-5 py-10 sm:px-6">
          <p className="font-display text-lg uppercase tracking-tight text-ink">
            {activeProductCount === 0
              ? "No Active Products Yet"
              : "No Low-Stock Variants"}
          </p>
          <p className="text-sm leading-relaxed text-muted">
            {activeProductCount === 0
              ? "There are currently zero active products in the catalogue."
              : `Every available size across active products currently holds more than ${LOW_STOCK_THRESHOLD} units.`}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line/35">
          {variants.map((variant) => {
            const isZero = variant.stockQuantity === 0;
            const productDetailHref = `/admin/products/${encodeURIComponent(variant.productId)}`;
            return (
              <li
                key={variant.variantId}
                className="flex min-w-0 items-start justify-between gap-3 px-5 py-3.5 sm:items-center sm:px-6"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={productDetailHref}
                    title={variant.productName}
                    className="block min-w-0 max-w-full text-sm font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                  >
                    {variant.productName}
                  </Link>
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">
                    <span
                      title={variant.club}
                      className="min-w-0 max-w-full truncate"
                    >
                      {variant.club}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex max-w-full items-center rounded-sm border border-line-strong px-1.5 py-0.5 text-2xs font-semibold text-ink break-words [overflow-wrap:anywhere]">
                      Size {variant.size}
                    </span>
                    <span className="text-2xs uppercase tracking-wider text-muted">
                      {variant.isAvailable ? "Available" : "Unavailable"}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-display text-xl leading-none text-ink tabular-nums">
                    {variant.stockQuantity}{" "}
                    <span className="font-sans text-xs font-medium text-muted">
                      {variant.stockQuantity === 1 ? "unit" : "units"}
                    </span>
                  </span>
                  <AdminStatusBadge
                    label={isZero ? "0 Left" : "Low Stock"}
                    tone={isZero ? "danger" : "warning"}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default AdminLowStockPanel;
