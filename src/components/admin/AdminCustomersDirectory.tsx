"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { formatAdminTimestamp } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import type { CustomerDirectoryRecord } from "@/lib/admin-permissions";

export type AdminCustomersDirectoryProps = {
  initialCustomers: CustomerDirectoryRecord[];
  summary: {
    totalCustomers: number;
    repeatBuyers: number;
    newThisMonth: number;
  };
  usingOrdersFallback: boolean;
};

export function AdminCustomersDirectory({
  initialCustomers,
  summary,
  usingOrdersFallback,
}: AdminCustomersDirectoryProps) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"newest" | "most_orders" | "highest_spend">(
    "newest",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? initialCustomers.filter((c) => {
          const hay =
            `${c.fullName} ${c.phone} ${c.phoneNormalized} ${c.address} ${c.city}`.toLowerCase();
          return hay.includes(q);
        })
      : [...initialCustomers];

    list.sort((a, b) => {
      if (sort === "most_orders") {
        return b.totalOrders - a.totalOrders || b.lastOrderAt.localeCompare(a.lastOrderAt);
      }
      if (sort === "highest_spend") {
        return b.totalSpentBDT - a.totalSpentBDT || b.lastOrderAt.localeCompare(a.lastOrderAt);
      }
      return b.lastOrderAt.localeCompare(a.lastOrderAt);
    });
    return list;
  }, [initialCustomers, search, sort]);

  const selectedCustomer =
    filtered.find((c) => c.id === selectedId) ??
    initialCustomers.find((c) => c.id === selectedId) ??
    null;

  function copyValue(key: string, text: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }

  const exportHref = search.trim()
    ? `/api/admin/customers/export?q=${encodeURIComponent(search.trim())}`
    : "/api/admin/customers/export";

  return (
    <div className="flex flex-col gap-6">
      {/* Header + Export CSV */}
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Customer Operations · Private PII Directory
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Customers
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Automatically captures every customer&apos;s name, phone number,
            delivery address, and order history whenever an order is placed on
            the storefront.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a
            href={exportHref}
            download="jersey-valley-customers.csv"
            className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-4 text-xs font-bold uppercase tracking-[0.06em] text-cyan transition-colors hover:bg-ink-soft"
          >
            Export CSV
          </a>
        </div>
      </header>

      {/* Non-blocking Migration Note when using public.orders fallback */}
      {usingOrdersFallback ? (
        <div
          role="note"
          className="break-words [overflow-wrap:anywhere] rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-ink"
        >
          <strong className="font-semibold">Migration Note:</strong> Showing
          live customers aggregated from{" "}
          <code className="font-mono text-xs">public.orders</code>. Apply{" "}
          <code className="font-mono text-xs">
            supabase/migrations/20261130_customers_directory.sql
          </code>{" "}
          in Supabase SQL Editor to enable the dedicated{" "}
          <code className="font-mono text-xs">public.customers</code> table and
          auto-sync trigger.
        </div>
      ) : null}

      {/* KPI Summary Cards */}
      <section
        aria-label="Customer directory KPIs"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <div className="rounded-lg border border-line/50 bg-paper p-5">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            Total Unique Customers
          </p>
          <p className="mt-2 font-display text-3xl text-ink tabular-nums">
            {summary.totalCustomers}
          </p>
        </div>
        <div className="rounded-lg border border-line/50 bg-paper p-5">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            Repeat Buyers
          </p>
          <p className="mt-2 font-display text-3xl text-ink tabular-nums">
            {summary.repeatBuyers}
          </p>
        </div>
        <div className="rounded-lg border border-line/50 bg-paper p-5">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            New This Month
          </p>
          <p className="mt-2 font-display text-3xl text-ink tabular-nums">
            {summary.newThisMonth}
          </p>
        </div>
      </section>

      {/* Search & Sort Controls */}
      <div className="flex flex-col gap-3 rounded-lg border border-line/50 bg-paper p-4 sm:flex-row sm:items-center">
        <div className="flex-1">
          <label htmlFor="customer-search" className="sr-only">
            Search customers by name, phone, or address
          </label>
          <input
            id="customer-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Name, Phone (017...), or Address..."
            className="h-10 w-full rounded-md border border-line-strong bg-white px-3.5 text-sm text-ink placeholder:text-placeholder focus:border-storm focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="customer-sort" className="text-xs font-semibold text-muted">
            Sort:
          </label>
          <select
            id="customer-sort"
            value={sort}
            onChange={(e) =>
              setSort(
                e.target.value as "newest" | "most_orders" | "highest_spend",
              )
            }
            className="h-10 rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink focus:border-storm focus:outline-none"
          >
            <option value="newest">Latest Order</option>
            <option value="most_orders">Most Orders</option>
            <option value="highest_spend">Highest Spend</option>
          </select>
        </div>
      </div>

      {/* Results List */}
      <section className="overflow-hidden rounded-lg border border-line/50 bg-paper">
        {filtered.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-ink">
              No matching customers found.
            </p>
            <p className="mt-1 text-xs text-muted">
              Customers appear automatically as soon as an order is placed on
              the storefront.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <ul className="divide-y divide-line/35 md:hidden">
              {filtered.map((customer) => (
                <li key={customer.id} className="flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(customer.id)}
                      className="text-left font-semibold text-accent-text hover:underline"
                    >
                      {customer.fullName}
                    </button>
                    {customer.totalOrders > 1 ? (
                      <AdminStatusBadge label="Repeat" tone="cyan" />
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-ink">
                      {customer.phone}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyValue(`ph-${customer.id}`, customer.phone)
                      }
                      className="rounded border border-line-strong bg-white px-2 py-0.5 text-[11px] font-semibold text-ink"
                    >
                      {copiedKey === `ph-${customer.id}` ? "Copied" : "Copy"}
                    </button>
                    <a
                      href={`https://wa.me/${customer.phoneNormalized}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded bg-[#1faa53] px-2 py-0.5 text-[11px] font-bold text-white"
                    >
                      WhatsApp
                    </a>
                  </div>

                  <div className="text-xs text-ink-soft">
                    <p className="break-words">{customer.address}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <AdminStatusBadge label={customer.city} tone="neutral" />
                      <button
                        type="button"
                        onClick={() =>
                          copyValue(`addr-${customer.id}`, customer.address)
                        }
                        className="rounded border border-line-strong bg-white px-2 py-0.5 text-[11px] font-semibold text-ink"
                      >
                        {copiedKey === `addr-${customer.id}`
                          ? "Address Copied"
                          : "Copy Address"}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/25 pt-2 text-xs text-muted">
                    <span>
                      <strong className="text-ink">{customer.totalOrders}</strong>{" "}
                      {customer.totalOrders === 1 ? "order" : "orders"} ·{" "}
                      <strong className="text-ink">
                        {formatBDT(customer.totalSpentBDT)}
                      </strong>
                    </span>
                    <span>{formatAdminTimestamp(customer.lastOrderAt)}</span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/40 bg-bone text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-4 py-3">Phone &amp; WhatsApp</th>
                    <th className="px-4 py-3">Full Address</th>
                    <th className="px-4 py-3 text-right">Orders &amp; Spend</th>
                    <th className="px-5 py-3">Last Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/30">
                  {filtered.map((customer) => (
                    <tr
                      key={customer.id}
                      className="transition-colors hover:bg-bone/60"
                    >
                      <td className="px-5 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedId(customer.id)}
                            className="font-semibold text-accent-text hover:underline"
                          >
                            {customer.fullName}
                          </button>
                          {customer.totalOrders > 1 ? (
                            <AdminStatusBadge label="Repeat" tone="cyan" />
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedId(customer.id)}
                          className="mt-1 text-2xs font-semibold text-muted hover:text-ink"
                        >
                          View order history ({customer.orders.length}) →
                        </button>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-ink">
                          {customer.phone}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              copyValue(`ph-${customer.id}`, customer.phone)
                            }
                            className="rounded border border-line-strong bg-white px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-storm"
                          >
                            {copiedKey === `ph-${customer.id}` ? "Copied" : "Copy"}
                          </button>
                          <a
                            href={`https://wa.me/${customer.phoneNormalized}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded bg-[#1faa53] px-2 py-0.5 text-[11px] font-bold text-white hover:brightness-95"
                          >
                            WhatsApp
                          </a>
                        </div>
                      </td>

                      <td className="max-w-[300px] px-4 py-3.5 align-top">
                        <p className="text-xs leading-relaxed text-ink break-words">
                          {customer.address}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <AdminStatusBadge label={customer.city} tone="neutral" />
                          <button
                            type="button"
                            onClick={() =>
                              copyValue(`addr-${customer.id}`, customer.address)
                            }
                            className="rounded border border-line-strong bg-white px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-storm"
                          >
                            {copiedKey === `addr-${customer.id}`
                              ? "Copied"
                              : "Copy Address"}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top text-right whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-ink">
                          {formatBDT(customer.totalSpentBDT)}
                        </div>
                        <div className="text-xs text-muted">
                          {customer.totalOrders}{" "}
                          {customer.totalOrders === 1 ? "order" : "orders"}
                        </div>
                      </td>

                      <td className="px-5 py-3.5 align-top whitespace-nowrap text-xs text-muted tabular-nums">
                        {formatAdminTimestamp(customer.lastOrderAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Customer Order History Slide-Over Drawer */}
      {selectedCustomer ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Order history for ${selectedCustomer.fullName}`}
          className="fixed inset-0 z-50 flex justify-end bg-ink-deep/60 backdrop-blur-xs"
          onClick={() => setSelectedId(null)}
        >
          <div
            className="flex h-full w-full max-w-md flex-col bg-paper shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line/40 bg-storm px-5 py-4 text-white">
              <div>
                <p className="text-2xs font-bold uppercase tracking-wider text-cyan">
                  Customer Profile
                </p>
                <h2 className="mt-0.5 font-display text-2xl uppercase tracking-tight">
                  {selectedCustomer.fullName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close customer drawer"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/20 text-white hover:bg-white/10"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              <div className="rounded-md border border-line/50 bg-bone/40 p-4 text-xs">
                <p className="font-semibold text-ink">
                  Phone: <span className="font-mono">{selectedCustomer.phone}</span>
                </p>
                <p className="mt-1.5 text-ink-soft">
                  Address: {selectedCustomer.address} ({selectedCustomer.city})
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={`https://wa.me/${selectedCustomer.phoneNormalized}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded bg-[#1faa53] px-3 py-1.5 font-bold text-white"
                  >
                    Chat on WhatsApp ↗
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      copyValue("drawer-addr", selectedCustomer.address)
                    }
                    className="rounded border border-line-strong bg-white px-3 py-1.5 font-semibold text-ink"
                  >
                    {copiedKey === "drawer-addr" ? "Copied!" : "Copy Address"}
                  </button>
                </div>
              </div>

              <h3 className="mt-6 text-xs font-bold uppercase tracking-wider text-muted">
                Order History ({selectedCustomer.orders.length})
              </h3>

              {selectedCustomer.orders.length === 0 ? (
                <p className="mt-2 text-xs text-muted">
                  No linked orders found in recent history.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-line/35 rounded-md border border-line/50 bg-white">
                  {selectedCustomer.orders.map((o) => (
                    <li
                      key={o.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/admin/orders/${encodeURIComponent(o.id)}`}
                          className="text-sm font-semibold text-accent-text hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                        <p className="text-2xs text-muted">
                          {formatAdminTimestamp(o.createdAt)}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className="text-xs font-bold text-ink tabular-nums">
                          {formatBDT(o.totalBDT)}
                        </span>
                        <AdminStatusBadge
                          label={o.status}
                          tone={
                            o.status === "Delivered"
                              ? "success"
                              : o.status === "Cancelled"
                                ? "danger"
                                : o.status === "Order Placed"
                                  ? "warning"
                                  : "cyan"
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
