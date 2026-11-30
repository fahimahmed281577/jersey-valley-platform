"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/money";
import type { AnalyticsRange, AnalyticsSummaryData } from "@/types/sales-pack";

type Props = {
  data: AnalyticsSummaryData;
};

const RANGE_TABS: ReadonlyArray<{ key: AnalyticsRange; label: string }> = [
  { key: "7d", label: "7 Days" },
  { key: "30d", label: "30 Days" },
  { key: "all", label: "All Time" },
];

export function AdminAnalyticsClient({ data }: Props) {
  const totalCostBDT = data.estimatedCogsBDT + data.estimatedPrintCostBDT;

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Business Intelligence · Excludes Cancelled Orders
            </p>
            <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
              Profit &amp; Size Analytics
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted">
              Real-time Net Profit, COGS + custom print cost (
              {formatBDT(data.defaultPrintCostBDT)}/printed jersey), AOV, and
              exact size-demand share for smarter restocking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {RANGE_TABS.map((tab) => {
              const active = data.range === tab.key;
              return (
                <Link
                  key={tab.key}
                  href={`/admin/analytics?range=${tab.key}`}
                  className={cn(
                    "inline-flex h-9 items-center rounded-md px-3.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-storm text-white"
                      : "border border-line/50 bg-white text-ink hover:border-storm",
                  )}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      {/* Financial KPI Grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-line/50 bg-paper p-4">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
            Gross Revenue
          </p>
          <p className="mt-1 font-display text-2xl text-ink tabular-nums">
            {formatBDT(data.grossRevenueBDT)}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {data.orderCount} orders · {data.totalUnitsSold} jerseys
          </p>
        </div>

        <div className="rounded-lg border border-line/50 bg-paper p-4">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
            Est. COGS + Print
          </p>
          <p className="mt-1 font-display text-2xl text-ink tabular-nums">
            {formatBDT(totalCostBDT)}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            Jerseys {formatBDT(data.estimatedCogsBDT)} · Print{" "}
            {formatBDT(data.estimatedPrintCostBDT)}
          </p>
        </div>

        <div className="rounded-lg border border-line/50 bg-paper p-4">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
            Discounts Given
          </p>
          <p className="mt-1 font-display text-2xl text-amber-800 tabular-nums">
            {formatBDT(data.discountsGivenBDT)}
          </p>
          <p className="mt-0.5 text-xs text-muted">Bundle + promo codes</p>
        </div>

        <div className="rounded-lg border border-emerald-300 bg-emerald-50/70 p-4">
          <p className="text-2xs font-semibold uppercase tracking-wider text-emerald-900">
            Est. Net Profit
          </p>
          <p className="mt-1 font-display text-2xl text-emerald-800 tabular-nums">
            {formatBDT(data.netProfitBDT)}
          </p>
          <p className="mt-0.5 text-xs font-semibold text-emerald-900">
            Margin: {data.profitMarginPercent}%
          </p>
        </div>

        <div className="rounded-lg border border-line/50 bg-paper p-4">
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
            Average Order Value
          </p>
          <p className="mt-1 font-display text-2xl text-ink tabular-nums">
            {formatBDT(data.averageOrderValueBDT)}
          </p>
          <p className="mt-0.5 text-xs text-muted">Per non-cancelled order</p>
        </div>
      </div>

      {/* Size-Demand Breakdown + Payment/Category Mix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl uppercase tracking-tight text-ink">
              Size-Demand Breakdown (Restocking Guide)
            </h2>
            {data.topSize ? (
              <span className="rounded-sm bg-storm px-2.5 py-1 text-2xs font-bold uppercase tracking-wider text-cyan">
                #1 Best Seller: Size {data.topSize.size} ({data.topSize.sharePercent}%)
              </span>
            ) : null}
          </div>

          <div className="mt-4 space-y-3">
            {data.sizeDemand.map((row) => {
              const isTop = data.topSize?.size === row.size && row.units > 0;
              return (
                <div key={row.size} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="font-mono font-bold text-ink">
                      Size {row.size}
                      {isTop ? " ★" : ""}
                    </span>
                    <span className="tabular-nums text-muted">
                      {row.units} {row.units === 1 ? "unit" : "units"} (
                      {row.sharePercent}%)
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-bone">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all",
                        isTop ? "bg-cyan" : "bg-storm",
                      )}
                      style={{
                        width: `${Math.max(row.units > 0 ? 4 : 0, row.sharePercent)}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="flex flex-col gap-5 rounded-lg border border-line/50 bg-paper p-5 sm:p-6 lg:col-span-5">
          <div>
            <h2 className="font-display text-xl uppercase tracking-tight text-ink">
              Payment Method Split
            </h2>
            {data.paymentMix.length === 0 ? (
              <p className="mt-2 text-xs text-muted">No order data in this range.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {data.paymentMix.map((pm) => (
                  <li
                    key={pm.method}
                    className="flex items-center justify-between rounded-md border border-line/35 bg-bone/50 px-3 py-2"
                  >
                    <span className="font-bold text-ink">{pm.method}</span>
                    <span className="tabular-nums text-muted">
                      {pm.orders} {pm.orders === 1 ? "order" : "orders"} ·{" "}
                      <strong className="text-ink">{formatBDT(pm.revenueBDT)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-line/35 pt-4">
            <h2 className="font-display text-xl uppercase tracking-tight text-ink">
              Category Mix
            </h2>
            {data.categoryMix.length === 0 ? (
              <p className="mt-2 text-xs text-muted">No jersey sales in this range.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {data.categoryMix.map((cat) => (
                  <li
                    key={cat.category}
                    className="flex items-center justify-between rounded-md border border-line/35 bg-bone/50 px-3 py-2"
                  >
                    <span className="font-bold uppercase text-ink">
                      {cat.category}
                    </span>
                    <span className="tabular-nums text-muted">
                      {cat.units} sold ·{" "}
                      <strong className="text-ink">{formatBDT(cat.revenueBDT)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Top Selling Jerseys Leaderboard */}
      <section className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6">
        <h2 className="font-display text-xl uppercase tracking-tight text-ink">
          Top Selling Jerseys Leaderboard
        </h2>
        {data.topJerseys.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            No completed jersey sales found in this time range.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-line/40 text-left text-sm">
              <thead className="bg-bone/70 text-2xs font-bold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-3 py-2.5">Rank</th>
                  <th className="px-3 py-2.5">Jersey</th>
                  <th className="px-3 py-2.5 text-right">Units Sold</th>
                  <th className="px-3 py-2.5 text-right">Revenue</th>
                  <th className="px-3 py-2.5 text-right">Est. Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/30 bg-white">
                {data.topJerseys.map((j, idx) => (
                  <tr key={j.productId} className="hover:bg-bone/30">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs font-bold text-storm">
                      #{idx + 1}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-ink">{j.productName}</p>
                      <p className="text-2xs text-muted uppercase">
                        {j.club} · {j.category}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-ink">
                      {j.unitsSold}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-ink">
                      {formatBDT(j.revenueBDT)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700">
                      {formatBDT(j.estimatedNetProfitBDT)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
