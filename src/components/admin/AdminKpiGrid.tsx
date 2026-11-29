import Link from "next/link";
import { formatBDT } from "@/lib/money";
import { LOW_STOCK_THRESHOLD } from "@/types/catalogue";
import type { AdminDashboardKpis } from "@/types/admin";
import { AdminStatusBadge, type AdminBadgeTone } from "@/components/admin/AdminStatusBadge";

export type AdminKpiGridProps = {
  kpis: AdminDashboardKpis;
  ordersScanTruncated?: boolean;
};

export function AdminKpiGrid({
  kpis,
  ordersScanTruncated = false,
}: AdminKpiGridProps) {
  const isDeliveredIncomplete =
    kpis.deliveredSumTruncated ||
    ordersScanTruncated ||
    kpis.deliveredTotalBDT === null;

  const deliveredCountFormatted = new Intl.NumberFormat("en-US").format(
    kpis.deliveredOrderCount,
  );

  const cards: ReadonlyArray<{
    id: string;
    href: string;
    eyebrow: string;
    primaryValue: string;
    secondaryLine: string;
    badgeLabel: string;
    badgeTone: AdminBadgeTone;
    highlight?: boolean;
  }> = [
    {
      id: "pending-confirmation",
      href: "/admin/orders?status=Order+Placed",
      eyebrow: "Pending Confirmation",
      primaryValue: String(kpis.pendingConfirmationCount),
      secondaryLine: "Orders at 'Order Placed' (stock not deducted)",
      badgeLabel: kpis.pendingConfirmationCount > 0 ? "Action Queue" : "Clear",
      badgeTone: kpis.pendingConfirmationCount > 0 ? "warning" : "neutral",
      highlight: kpis.pendingConfirmationCount > 0,
    },
    {
      id: "confirmed-in-transit",
      href: "/admin/orders?status=Confirmed",
      eyebrow: "Confirmed / In Transit",
      primaryValue: String(kpis.confirmedOrInTransitCount),
      secondaryLine: "Orders in 'Confirmed' or 'Shipped' status",
      badgeLabel: "Fulfilment",
      badgeTone: kpis.confirmedOrInTransitCount > 0 ? "storm" : "neutral",
    },
    {
      id: "delivered-cod",
      href: "/admin/orders?status=Delivered",
      eyebrow: "Delivered COD",
      primaryValue: isDeliveredIncomplete
        ? "Incomplete"
        : formatBDT(kpis.deliveredTotalBDT ?? 0),
      secondaryLine: isDeliveredIncomplete
        ? `${deliveredCountFormatted} delivered orders (BDT sum exceeded scan limit)`
        : `${deliveredCountFormatted} delivered ${
            kpis.deliveredOrderCount === 1 ? "order" : "orders"
          }`,
      badgeLabel: isDeliveredIncomplete ? "Sum Incomplete" : "Completed COD",
      badgeTone: isDeliveredIncomplete
        ? "warning"
        : kpis.deliveredOrderCount > 0
          ? "success"
          : "neutral",
    },
    {
      id: "active-products",
      href: "/admin/products?active=active",
      eyebrow: "Active Products",
      primaryValue: String(kpis.activeProductCount),
      secondaryLine: `${kpis.inactiveProductCount} inactive / hidden in catalogue`,
      badgeLabel: "Catalogue",
      badgeTone: kpis.activeProductCount > 0 ? "cyan" : "neutral",
    },
    {
      id: "low-stock-variants",
      href: "/admin/inventory",
      eyebrow: "Low / Zero Stock Variants",
      primaryValue: String(kpis.lowOrZeroStockVariantCount),
      secondaryLine: `Available sizes on active kits with ≤ ${LOW_STOCK_THRESHOLD} units`,
      badgeLabel:
        kpis.lowOrZeroStockVariantCount > 0 ? "Restock Watch" : "Healthy",
      badgeTone: kpis.lowOrZeroStockVariantCount > 0 ? "danger" : "success",
    },
  ];

  return (
    <section aria-label="Operational key performance indicators" className="flex flex-col gap-2.5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => (
          <article key={card.id} className="min-w-0">
            <Link
              href={card.href}
              className={
                card.highlight
                  ? "group flex h-full min-w-0 flex-col justify-between rounded-lg border-2 border-storm bg-paper p-5 transition-all hover:-translate-y-0.5 hover:border-cyan hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                  : "group flex h-full min-w-0 flex-col justify-between rounded-lg border border-line/50 bg-paper p-5 transition-all hover:-translate-y-0.5 hover:border-storm hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              }
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted break-words group-hover:text-ink">
                  {card.eyebrow}
                </p>
                <AdminStatusBadge label={card.badgeLabel} tone={card.badgeTone} />
              </div>

              <p className="mt-4 min-w-0 max-w-full font-display text-3xl leading-tight tracking-tight text-ink tabular-nums break-words [overflow-wrap:anywhere] sm:text-4xl xl:text-3xl">
                {card.primaryValue}
              </p>

              <div className="mt-3 flex items-end justify-between gap-2 border-t border-line/25 pt-2.5 text-xs leading-snug text-muted">
                <span className="min-w-0 break-words">{card.secondaryLine}</span>
                <span
                  aria-hidden="true"
                  className="shrink-0 font-semibold text-accent-text transition-transform duration-150 group-hover:translate-x-0.5"
                >
                  →
                </span>
              </div>
            </Link>
          </article>
        ))}
      </div>

      {isDeliveredIncomplete ? (
        <p role="status" className="rounded-md border border-warning/35 bg-warning/10 px-4 py-2.5 text-xs font-medium text-warning">
          Delivered COD BDT total is marked incomplete because delivered orders exceeded the bounded 100,000-row pagination ceiling. Exact delivered order count ({deliveredCountFormatted}) is shown; partial BDT sums are withheld.
        </p>
      ) : null}
    </section>
  );
}

export default AdminKpiGrid;
