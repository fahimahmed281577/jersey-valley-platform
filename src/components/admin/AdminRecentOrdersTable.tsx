import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { formatAdminTimestamp, orderStatusTone } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import {
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  isManualMfsMethod,
} from "@/lib/payment-config";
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
        <Link
          href="/admin/orders"
          className="inline-flex items-center gap-1 rounded-md border border-line/60 bg-bone/50 px-3 py-1.5 text-xs font-semibold text-accent-text transition-colors hover:border-storm hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
        >
          <span>View All Orders</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>

      {orders.length === 0 ? (
        <div className="flex flex-col items-start justify-center gap-2 px-5 py-10 sm:px-6">
          <p className="font-display text-lg uppercase tracking-tight text-ink">
            No Orders Recorded Yet
          </p>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            Zero guest orders exist in the live database. Submitted COD, bKash,
            and Nagad orders will appear here automatically in chronological
            order.
          </p>
        </div>
      ) : (
        <>
          {/* Mobile / Narrow Viewport Card List (< md) */}
          <ul className="divide-y divide-line/35 md:hidden">
            {orders.map((order) => {
              const method = order.paymentMethod ?? "COD";
              const isMfs = isManualMfsMethod(method);
              const detailHref = `/admin/orders/${encodeURIComponent(order.id)}`;
              return (
                <li key={order.id} className="min-w-0">
                  <Link
                    href={detailHref}
                    prefetch={false}
                    className="block p-4 transition-colors hover:bg-bone/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-text sm:px-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="min-w-0 max-w-full font-display text-lg uppercase tracking-tight text-accent-text break-words [overflow-wrap:anywhere]">
                        {order.orderNumber}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <AdminStatusBadge
                          label={formatPaymentMethodLabel(method)}
                          tone={isMfs ? "cyan" : "neutral"}
                        />
                        <AdminStatusBadge
                          label={order.status}
                          tone={orderStatusTone(order.status)}
                        />
                      </div>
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
                        label={formatPaymentStatusLabel(order.paymentStatus, method)}
                        tone={
                          order.paymentStatus === "pending_verification"
                            ? "warning"
                            : order.paymentStatus === "verified"
                              ? "success"
                              : "neutral"
                        }
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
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
                    Payment
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Placed
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/30">
                {orders.map((order) => {
                  const method = order.paymentMethod ?? "COD";
                  const isMfs = isManualMfsMethod(method);
                  const detailHref = `/admin/orders/${encodeURIComponent(order.id)}`;
                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-bone/60"
                    >
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <Link
                          href={detailHref}
                          prefetch={false}
                          className="font-semibold text-accent-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                        >
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="max-w-[220px] px-4 py-3.5">
                        <Link
                          href={detailHref}
                          prefetch={false}
                          className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                        >
                          <div className="font-medium text-ink break-words [overflow-wrap:anywhere]">
                            {order.customerName}
                          </div>
                          <div className="text-xs text-muted tabular-nums break-words [overflow-wrap:anywhere]">
                            {order.orderPhone}
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <AdminStatusBadge
                            label={formatPaymentMethodLabel(method)}
                            tone={isMfs ? "cyan" : "neutral"}
                          />
                          {order.paymentStatus === "pending_verification" ? (
                            <AdminStatusBadge label="Verify" tone="warning" />
                          ) : null}
                        </div>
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
                      <td className="px-5 py-3.5 whitespace-nowrap text-right text-xs text-muted tabular-nums">
                        {formatAdminTimestamp(order.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export default AdminRecentOrdersTable;
