import Link from "next/link";
import { AdminStatusBadge, type AdminBadgeTone } from "@/components/admin/AdminStatusBadge";
import { AdminOrderQuickStatusControl } from "@/components/admin/AdminOrderQuickStatusControl";
import { formatAdminTimestamp, orderStatusTone } from "@/lib/admin-format";
import {
  buildAdminOrdersHref,
  hasActiveOrderFilters,
} from "@/lib/admin-orders-url";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/money";
import type { AdminOrdersListData } from "@/types/admin";
import type { OrderStatus } from "@/types/order";

export type AdminOrdersLedgerProps = {
  data: AdminOrdersListData;
  canManageOrders?: boolean;
  writesEnabled?: boolean;
};

const countFormatter = new Intl.NumberFormat("en-US");

const FILTER_PILLS: ReadonlyArray<{ label: string; value: OrderStatus | "all" }> = [
  { label: "All", value: "all" },
  { label: "Order Placed", value: "Order Placed" },
  { label: "Confirmed", value: "Confirmed" },
  { label: "Processing", value: "Processing" },
  { label: "Shipped", value: "Shipped" },
  { label: "Delivered", value: "Delivered" },
  { label: "Cancelled", value: "Cancelled" },
];

export function AdminOrdersLedger({
  data,
  canManageOrders = false,
  writesEnabled = false,
}: AdminOrdersLedgerProps) {
  const { summary, filters, orders, pageSize, currentPage, totalFiltered, totalPages } =
    data;

  const summaryCards: ReadonlyArray<{
    label: string;
    count: number;
    statusFilter: OrderStatus | "all";
    tone: AdminBadgeTone;
  }> = [
    {
      label: "Total Orders",
      count: summary.total,
      statusFilter: "all",
      tone: "storm",
    },
    {
      label: "Order Placed",
      count: summary.orderPlaced,
      statusFilter: "Order Placed",
      tone: "warning",
    },
    {
      label: "Confirmed",
      count: summary.confirmed,
      statusFilter: "Confirmed",
      tone: "cyan",
    },
    {
      label: "Shipped",
      count: summary.shipped,
      statusFilter: "Shipped",
      tone: "storm",
    },
    {
      label: "Delivered",
      count: summary.delivered,
      statusFilter: "Delivered",
      tone: "success",
    },
    {
      label: "Cancelled",
      count: summary.cancelled,
      statusFilter: "Cancelled",
      tone: "danger",
    },
  ];

  const rangeStart =
    totalFiltered === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd =
    totalFiltered === 0
      ? 0
      : Math.min(totalFiltered, rangeStart + orders.length - 1);

  const filtersActive = hasActiveOrderFilters(filters);

  return (
    <div className="flex flex-col gap-6">
      {/* Exact Summary Counts Strip */}
      <section aria-label="Order lifecycle summary counts">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {summaryCards.map((card) => {
            const isSelected = filters.status === card.statusFilter;
            const targetHref = buildAdminOrdersHref(filters, {
              status: card.statusFilter,
              page: 1,
            });

            return (
              <Link
                key={card.label}
                href={targetHref}
                className={cn(
                  "flex min-w-0 flex-col justify-between rounded-lg border bg-paper p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                  isSelected
                    ? "border-2 border-storm shadow-xs"
                    : "border-line/50 hover:border-storm/60",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted break-words">
                    {card.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      isSelected ? "bg-cyan ring-2 ring-storm" : "bg-line/50",
                    )}
                  />
                </div>
                <p className="mt-3 min-w-0 font-display text-2xl leading-none tracking-tight text-ink tabular-nums break-words [overflow-wrap:anywhere] sm:text-3xl">
                  {countFormatter.format(card.count)}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Quick Status Filter Pills (All 6 Lifecycle Statuses) */}
      <nav
        aria-label="Quick order status filters"
        className="flex flex-wrap items-center gap-2"
      >
        {FILTER_PILLS.map((pill) => {
          const active = filters.status === pill.value;
          return (
            <Link
              key={pill.value}
              href={buildAdminOrdersHref(filters, {
                status: pill.value,
                page: 1,
              })}
              className={cn(
                "inline-flex h-8 items-center rounded-full px-3.5 text-xs font-semibold transition-colors",
                active
                  ? "bg-storm text-cyan"
                  : "border border-line/60 bg-paper text-ink-soft hover:border-storm hover:text-ink",
              )}
            >
              {pill.label}
            </Link>
          );
        })}
      </nav>

      {/* Server-Side Search, Filter & Sort Form */}
      <section
        aria-label="Search and filter orders"
        className="rounded-lg border border-line/50 bg-paper p-4 sm:p-5"
      >
        <form method="get" action="/admin/orders" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
            {/* Search */}
            <div className="sm:col-span-2 lg:col-span-4">
              <label
                htmlFor="orders-q"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                Search (Order #, Name, or Phone)
              </label>
              <input
                id="orders-q"
                name="q"
                type="search"
                defaultValue={filters.q}
                maxLength={80}
                placeholder="e.g. JV-260115-1001, Rahim, 017..."
                className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink placeholder:text-placeholder focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              />
            </div>

            {/* Status */}
            <div className="lg:col-span-2">
              <label
                htmlFor="orders-status"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                Status
              </label>
              <select
                id="orders-status"
                name="status"
                defaultValue={filters.status}
                className="h-10 w-full rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              >
                <option value="all">All Statuses</option>
                <option value="Order Placed">Order Placed</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Processing">Processing</option>
                <option value="Shipped">Shipped</option>
                <option value="Delivered">Delivered</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            {/* Delivery Zone */}
            <div className="lg:col-span-2">
              <label
                htmlFor="orders-zone"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                Delivery Zone
              </label>
              <select
                id="orders-zone"
                name="zone"
                defaultValue={filters.zone}
                className="h-10 w-full rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              >
                <option value="all">All Zones</option>
                <option value="inside_sylhet">Inside Sylhet</option>
                <option value="outside_sylhet">Outside Sylhet</option>
              </select>
            </div>

            {/* Stock Deducted */}
            <div className="lg:col-span-2">
              <label
                htmlFor="orders-stock"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                Stock Deduction
              </label>
              <select
                id="orders-stock"
                name="stock"
                defaultValue={filters.stock}
                className="h-10 w-full rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              >
                <option value="all">All Orders</option>
                <option value="pending">Not Yet Deducted</option>
                <option value="deducted">Stock Deducted</option>
              </select>
            </div>

            {/* Sort */}
            <div className="lg:col-span-2">
              <label
                htmlFor="orders-sort"
                className="mb-1 block text-xs font-semibold text-ink"
              >
                Sort Order
              </label>
              <select
                id="orders-sort"
                name="sort"
                defaultValue={filters.sort}
                className="h-10 w-full rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </div>
          </div>

          {/* Date Range + Submit Actions */}
          <div className="flex flex-col justify-between gap-3 border-t border-line/30 pt-3 sm:flex-row sm:items-end">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="orders-from"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Placed From (BST)
                </label>
                <input
                  id="orders-from"
                  name="from"
                  type="date"
                  defaultValue={filters.from}
                  className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
                />
              </div>

              <div>
                <label
                  htmlFor="orders-to"
                  className="mb-1 block text-xs font-semibold text-ink"
                >
                  Placed Through (BST)
                </label>
                <input
                  id="orders-to"
                  name="to"
                  type="date"
                  defaultValue={filters.to}
                  className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {filtersActive ? (
                <Link
                  href="/admin/orders"
                  className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong bg-transparent px-4 text-sm font-medium text-ink transition-colors hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear Filters
                </Link>
              ) : null}
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Apply Filters
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Order Ledger Table & Mobile Cards */}
      <section
        aria-labelledby="orders-ledger-heading"
        className="flex min-w-0 flex-col rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="orders-ledger-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Order Ledger
            </h2>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {totalFiltered === 0
                ? "0 matching orders"
                : `Showing ${rangeStart}–${rangeEnd} of ${countFormatter.format(totalFiltered)} matching ${
                    totalFiltered === 1 ? "order" : "orders"
                  }`}
            </p>
          </div>
          <AdminStatusBadge
            label={`Page ${currentPage} of ${totalPages}`}
            tone="neutral"
          />
        </div>

        {orders.length === 0 ? (
          <div className="flex flex-col items-start justify-center gap-2.5 px-5 py-12 sm:px-6">
            <p className="font-display text-lg uppercase tracking-tight text-ink">
              {filtersActive
                ? "No Orders Match Current Filters"
                : "No Orders Recorded Yet"}
            </p>
            <p className="max-w-lg text-sm leading-relaxed text-muted">
              {filtersActive
                ? "Adjust or clear your search query, status, zone, or date range to inspect other orders."
                : "Zero guest orders exist in the live database right now."}
            </p>
            {filtersActive ? (
              <Link
                href="/admin/orders"
                className="mt-1 inline-flex h-9 items-center justify-center rounded-md border border-line-strong px-4 text-xs font-semibold uppercase tracking-wider text-ink transition-colors hover:bg-bone"
              >
                Reset All Filters
              </Link>
            ) : null}
          </div>
        ) : (
          <>
            {/* Mobile Structured Order Cards (< md) */}
            <ul className="divide-y divide-line/35 md:hidden">
              {orders.map((order) => (
                <li key={order.id} className="min-w-0 p-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <Link
                      href={`/admin/orders/${encodeURIComponent(order.id)}`}
                      className="min-w-0 max-w-full font-display text-lg uppercase tracking-tight text-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                    >
                      {order.orderNumber}
                    </Link>
                    <AdminStatusBadge
                      label={order.status}
                      tone={orderStatusTone(order.status)}
                    />
                  </div>

                  <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div className="min-w-0">
                      <dt className="text-muted">Customer</dt>
                      <dd className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                        {order.customerName}
                      </dd>
                    </div>
                    <div className="min-w-0 tabular-nums">
                      <dt className="text-muted">Phone</dt>
                      <dd className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                        {order.orderPhone}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted">Zone</dt>
                      <dd className="text-ink break-words [overflow-wrap:anywhere]">
                        {order.deliveryZoneLabel}
                      </dd>
                    </div>
                    <div className="min-w-0 tabular-nums">
                      <dt className="text-muted">Items / Total</dt>
                      <dd className="font-semibold text-ink break-words [overflow-wrap:anywhere]">
                        {order.itemCount} {order.itemCount === 1 ? "item" : "items"} ·{" "}
                        {formatBDT(order.totalBDT)}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/25 pt-2.5 text-2xs text-muted">
                    <span className="tabular-nums">
                      {formatAdminTimestamp(order.createdAt)}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <AdminStatusBadge
                        label={
                          order.stockDeducted ? "Stock Deducted" : "Stock Pending"
                        }
                        tone={order.stockDeducted ? "storm" : "neutral"}
                      />
                      <AdminOrderQuickStatusControl
                        orderId={order.id}
                        currentStatus={order.status}
                        canManageOrders={canManageOrders}
                        writesEnabled={writesEnabled}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablet / Desktop Data Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/40 bg-bone text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th scope="col" className="px-5 py-3">
                      Order #
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Customer & Phone
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Placed
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Items
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Total
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Zone
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Stock
                    </th>
                    {canManageOrders && writesEnabled ? (
                      <th scope="col" className="px-4 py-3 text-right">
                        Quick Update
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/30">
                  {orders.map((order) => (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-bone/60"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <Link
                          href={`/admin/orders/${encodeURIComponent(order.id)}`}
                          className="font-semibold text-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                        >
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="max-w-[240px] px-4 py-3.5">
                        <div className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                          {order.customerName}
                        </div>
                        <div className="text-xs text-muted tabular-nums break-words [overflow-wrap:anywhere]">
                          {order.orderPhone}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-xs text-muted tabular-nums">
                        {formatAdminTimestamp(order.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-medium text-ink tabular-nums">
                        {order.itemCount}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-ink tabular-nums">
                        {formatBDT(order.totalBDT)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-xs text-ink">
                        {order.deliveryZoneLabel}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <AdminStatusBadge
                          label={order.status}
                          tone={orderStatusTone(order.status)}
                        />
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <AdminStatusBadge
                          label={order.stockDeducted ? "Deducted" : "Pending"}
                          tone={order.stockDeducted ? "storm" : "neutral"}
                        />
                      </td>
                      {canManageOrders && writesEnabled ? (
                        <td className="px-4 py-3.5 whitespace-nowrap text-right">
                          <AdminOrderQuickStatusControl
                            orderId={order.id}
                            currentStatus={order.status}
                            canManageOrders={canManageOrders}
                            writesEnabled={writesEnabled}
                          />
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Server-Side Pagination Controls */}
        {totalPages > 1 ? (
          <nav
            aria-label="Order pagination"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line/40 bg-bone/40 px-5 py-3.5 sm:px-6"
          >
            <p className="text-xs text-muted tabular-nums">
              Page <span className="font-semibold text-ink">{currentPage}</span> of{" "}
              <span className="font-semibold text-ink">{totalPages}</span>
            </p>

            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Link
                  href={buildAdminOrdersHref(filters, { page: currentPage - 1 })}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-paper px-3.5 text-xs font-semibold uppercase tracking-wider text-ink transition-colors hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Previous
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="inline-flex h-9 cursor-not-allowed items-center justify-center rounded-md border border-line/40 bg-bone px-3.5 text-xs font-semibold uppercase tracking-wider text-muted opacity-60"
                >
                  Previous
                </span>
              )}

              {currentPage < totalPages ? (
                <Link
                  href={buildAdminOrdersHref(filters, { page: currentPage + 1 })}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-paper px-3.5 text-xs font-semibold uppercase tracking-wider text-ink transition-colors hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Next
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="inline-flex h-9 cursor-not-allowed items-center justify-center rounded-md border border-line/40 bg-bone px-3.5 text-xs font-semibold uppercase tracking-wider text-muted opacity-60"
                >
                  Next
                </span>
              )}
            </div>
          </nav>
        ) : null}
      </section>
    </div>
  );
}

export default AdminOrdersLedger;
