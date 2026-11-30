"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type { PrintQueueItem } from "@/types/operations";

type Props = {
  allActiveItems: PrintQueueItem[];
};

export function AdminPrintQueueClient({ allActiveItems }: Props) {
  const [showAllActive, setShowAllActive] = useState(false);

  const customOnlyItems = useMemo(
    () => allActiveItems.filter((item) => item.hasCustomPrint),
    [allActiveItems],
  );

  const displayedItems = showAllActive ? allActiveItems : customOnlyItems;
  const exportHref = showAllActive
    ? "/api/admin/print-queue/export?scope=all"
    : "/api/admin/print-queue/export";

  return (
    <div className="flex flex-col gap-6">
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 10mm;
          }
          aside, header, nav, .jv-no-print {
            display: none !important;
          }
          body, main {
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .jv-print-table {
            border-collapse: collapse !important;
            width: 100% !important;
            font-size: 11px !important;
          }
          .jv-print-table th, .jv-print-table td {
            border: 1px solid #000 !important;
            padding: 6px 8px !important;
            color: #000 !important;
          }
        }
      `}</style>

      <header className="jv-no-print rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Daily Workshop · Heat-Press &amp; Packing
            </p>
            <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
              Custom Print Queue
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted">
              Confirmed and Processing order items requiring custom back name or
              number heat-pressing. Print this sheet for your workshop or export
              CSV.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-4 text-xs font-bold uppercase tracking-[0.06em] text-white transition-colors hover:bg-ink-soft"
            >
              Print Sheet
            </button>
            <a
              href={exportHref}
              className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60"
            >
              Export CSV
            </a>
          </div>
        </div>

        {/* Mode Toggle */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line/35 pt-4">
          <button
            type="button"
            onClick={() => setShowAllActive(false)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
              !showAllActive
                ? "bg-storm text-white"
                : "border border-line/50 bg-white text-ink hover:border-storm",
            )}
          >
            <span>Custom Print Only</span>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-2xs tabular-nums",
                !showAllActive ? "bg-cyan text-storm" : "bg-bone text-muted",
              )}
            >
              {customOnlyItems.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAllActive(true)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
              showAllActive
                ? "bg-storm text-white"
                : "border border-line/50 bg-white text-ink hover:border-storm",
            )}
          >
            <span>All Active Packing Items</span>
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-2xs tabular-nums",
                showAllActive ? "bg-cyan text-storm" : "bg-bone text-muted",
              )}
            >
              {allActiveItems.length}
            </span>
          </button>
        </div>
      </header>

      {/* Print Sheet Header (visible when printing) */}
      <div className="hidden print:block">
        <h2 className="text-lg font-black uppercase">
          Jersey Valley —{" "}
          {showAllActive ? "Active Packing Sheet" : "Custom Heat-Press Print Queue"}
        </h2>
        <p className="text-xs">
          Total line items: {displayedItems.length} · Total jerseys:{" "}
          {displayedItems.reduce((sum, i) => sum + i.quantity, 0)}
        </p>
      </div>

      {displayedItems.length === 0 ? (
        <div className="rounded-lg border border-line/50 bg-paper p-8 text-center">
          <p className="font-display text-xl uppercase text-ink">
            {showAllActive
              ? "No Confirmed or Processing items right now"
              : "No custom back-print items pending"}
          </p>
          <p className="mt-1 text-sm text-muted">
            {showAllActive
              ? "Orders appear here once moved to Confirmed or Processing."
              : "Toggle 'All Active Packing Items' above to view plain jerseys ready to pack."}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line/50 bg-paper">
          <table className="jv-print-table min-w-full divide-y divide-line/40 text-left text-sm">
            <thead className="bg-bone/70 text-2xs font-bold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Order Ref</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Jersey Name</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Back Name</th>
                <th className="px-4 py-3">Back #</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3">Customer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/30 bg-white">
              {displayedItems.map((item) => (
                <tr key={item.itemId} className="hover:bg-bone/30">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-bold">
                    <Link
                      href={`/admin/orders/${item.orderId}`}
                      className="text-accent-text hover:underline print:text-black print:no-underline"
                    >
                      {item.orderNumber}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={cn(
                        "rounded-sm px-2 py-0.5 text-2xs font-bold uppercase tracking-wider",
                        item.orderStatus === "Processing"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-sky-100 text-sky-900",
                      )}
                    >
                      {item.orderStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-ink">
                    {item.productName}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono font-bold text-storm">
                    {item.size}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-sm font-black uppercase tracking-wide text-ink">
                    {item.customName || "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-sm font-black text-ink">
                    {item.customNumber ? `#${item.customNumber}` : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-ink">
                    {item.quantity}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">
                    {item.customerName}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
