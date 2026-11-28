import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { formatAdminTimestamp, orderStatusTone } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import type { AdminRecentOrderRow } from "@/types/admin";

export type AdminRecentOrdersTableProps = {
  orders: readonly AdminRecentOrderRow[];
};

export function AdminRecentOrdersTable({
  orders,
}: AdminRecentOrdersTableProps) {
  return (
    <section
      aria-labelledby="recent-orders-heading"
      className="flex min-w-0 flex-col rounded-lg border border-line/50 bg-paper"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/40 px-5 py-4 sm:px-6">
        <div>
          <h2
            id="recent-orders-heading"
            className="font-display text-xl uppercase tracking-tight text-ink"
          >
            Recent Orders
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Latest {orders.length > 0 ? orders.length : 10} customer submissions ordered by newest first.
          </p>
        </div>
        <AdminStatusBadge label="Read-Only" tone="neutral" />
      </div>

      {orders.length === 0 ? (
        <div className="flex flex-col items-start justify-center gap-2 px-5 py-10 sm:px-6">
          <p className="font-display text-lg uppercase tracking-tight text-ink">
            No Orders Recorded Yet
          </p>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Zero guest orders exist in the live database. Submitted Cash on
            Delivery orders will appear here automatically in chronological
            order.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile / Narrow Viewport Card List (< md) */}
          <ul className="divide-y divide-line/35 md:hidden">
            {orders.map((order) => (
              <li key={order.id} className="min-w-0 p-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Link
                    href={`/admin/orders/${encodeURIComponent(order.id)}`}
                    prefetch={false}
                    className="min-w-0 max-w-full font-display text-lg uppercase tracking-tight text-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                  >
                    {order.orderNumber}
                  </Link>
                  <AdminStatusBadge
                    label={order.status}
                    tone={orderStatusTone(order.status)}
                  />
                </div>

                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div className="min-w-0">
                    <span className="text-muted">Customer: </span>
                    <span className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                      {order.customerName}
                    </span>
                  </div>
                  <div className="min-w-0 tabular-nums">
                    <span className="text-muted">Phone: </span>
                    <span className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                      {order.orderPhone}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-muted">Zone: </span>
                    <span className="text-ink break-words [overflow-wrap:anywhere]">
                      {order.deliveryZoneLabel}
                    </span>
                  </div>
                  <div className="min-w-0 tabular-nums">
                    <span className="text-muted">Total: </span>
                    <span className="font-semibold text-ink break-words [overflow-wrap:anywhere]">
                      {formatBDT(order.totalBDT)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/25 pt-2.5 text-2xs text-muted">
                  <span>{formatAdminTimestamp(order.createdAt)}</span>
                  <AdminStatusBadge
                    label={
                      order.stockDeducted ? "Stock Deducted" : "Stock Not Deducted"
                    }
                    tone={order.stockDeducted ? "storm" : "neutral"}
                  />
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
                    Customer
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Zone
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Stock
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Placed
                  </th>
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
                        prefetch={false}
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
                    <td className="px-4 py-3.5 whitespace-nowrap text-xs text-ink">
                      {order.deliveryZoneLabel}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-ink tabular-nums">
                      {formatBDT(order.totalBDT)}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <AdminStatusBadge
                        label={order.status}
                        tone={orderStatusTone(order.status)}
                      />
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <AdminStatusBadge
                        label={order.stockDeducted ? "Deducted" : "Pending"}
                        tone={order.stockDeducted ? "storm" : "neutral"}
                      />
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-right text-xs text-muted tabular-nums">
                      {formatAdminTimestamp(order.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export default AdminRecentOrdersTable;
