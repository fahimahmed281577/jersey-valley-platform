import Image from "next/image";
import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { AdminOrderPaymentPanel } from "@/components/admin/AdminOrderPaymentPanel";
import { formatAdminTimestamp, orderStatusTone } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import { formatPaymentMethodLabel } from "@/lib/payment-config";
import type { AdminOrderDetail } from "@/types/admin";
import { AdminOrderConfirmButton } from "@/components/admin/AdminOrderConfirmButton";
import { AdminOrderCourierPanel } from "@/components/admin/AdminOrderCourierPanel";
import { AdminOrderLifecyclePanel } from "@/components/admin/AdminOrderLifecyclePanel";
import type { CustomerTrustSummary } from "@/types/operations";

export type AdminOrderDetailViewProps = {
  order: AdminOrderDetail;
  writesEnabled?: boolean;
  canManageOrders?: boolean;
  customerTrust?: CustomerTrustSummary;
  steadfastConfigured?: boolean;
};

export function AdminOrderDetailView({
  order,
  writesEnabled = false,
  canManageOrders = true,
  customerTrust,
  steadfastConfigured = false,
}: AdminOrderDetailViewProps) {
  return (
    <div className="flex flex-col gap-6">
      {/* Breadcrumb + Order Header */}
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Order Ledger</span>
          </Link>

          <AdminStatusBadge label="Read-Only Inspection" tone="storm" />
        </div>

        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Historical Order Record
            </p>
            <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink break-words [overflow-wrap:anywhere] sm:text-4xl">
              {order.orderNumber}
            </h1>
            <p className="mt-1.5 text-xs text-muted tabular-nums">
              Placed {formatAdminTimestamp(order.createdAt)}
            </p>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <Link
              href={`/admin/orders/${order.id}/label`}
              className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              Print Shipping Label
            </Link>
            <AdminStatusBadge
              label={order.status}
              tone={orderStatusTone(order.status)}
            />
            <AdminStatusBadge
              label={
                order.stockDeducted
                  ? "Stock Deducted"
                  : "Stock Not Yet Deducted"
              }
              tone={order.stockDeducted ? "storm" : "neutral"}
            />
            <AdminOrderConfirmButton
              orderId={order.id}
              status={order.status}
              stockDeducted={order.stockDeducted}
              writesEnabled={writesEnabled}
            />
          </div>
        </div>
      </header>

      <AdminOrderLifecyclePanel
        orderId={order.id}
        currentStatus={order.status}
        stockDeducted={order.stockDeducted}
        canManageOrders={canManageOrders}
        writesEnabled={writesEnabled}
      />

      {/* Customer & Order Metadata Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Customer & Delivery Information */}
        <section
          aria-labelledby="customer-info-heading"
          className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="customer-info-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Customer & Delivery Information
            </h2>
            {customerTrust ? (
              <span
                className={
                  customerTrust.level === "caution"
                    ? "rounded-sm border border-red-300 bg-red-50 px-2.5 py-1 text-2xs font-bold uppercase tracking-wider text-red-800"
                    : customerTrust.level === "trusted"
                      ? "rounded-sm border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-2xs font-bold uppercase tracking-wider text-emerald-800"
                      : "rounded-sm border border-line/60 bg-bone px-2.5 py-1 text-2xs font-bold uppercase tracking-wider text-storm"
                }
              >
                {customerTrust.label}
              </span>
            ) : null}
          </div>

          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Customer Name
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink break-words [overflow-wrap:anywhere]">
                {order.customer.customerName}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Phone Number
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                {order.customer.orderPhone}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Delivery Zone
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {order.customer.deliveryZoneLabel} (
                {formatBDT(order.totals.deliveryChargeBDT)})
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Payment Method
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {formatPaymentMethodLabel(order.paymentMethod)} ({order.paymentMethod})
              </dd>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Delivery Address
              </dt>
              <dd className="mt-1 rounded-md border border-line/35 bg-bone/50 p-3 text-sm leading-relaxed text-ink break-words [overflow-wrap:anywhere]">
                {order.customer.deliveryAddress}
              </dd>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Delivery Notes
              </dt>
              <dd className="mt-1 text-sm leading-relaxed text-muted break-words [overflow-wrap:anywhere]">
                {order.customer.deliveryNotes ?? "No delivery notes provided."}
              </dd>
            </div>
          </dl>
        </section>

        {/* Order Lifecycle & Financial Summary */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          <section
            aria-labelledby="financial-summary-heading"
            className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
          >
            <h2
              id="financial-summary-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Stored Financial Summary
            </h2>
            <p className="mt-1 text-xs text-muted">
              Authoritative amounts recorded when this order was placed.
            </p>

            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="min-w-0 text-muted break-words">
                  Items Subtotal ({order.totals.itemCount}{" "}
                  {order.totals.itemCount === 1 ? "unit" : "units"})
                </dt>
                <dd className="min-w-0 font-medium text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                  {formatBDT(order.totals.subtotalBDT)}
                </dd>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="min-w-0 text-muted break-words [overflow-wrap:anywhere]">
                  Delivery Charge ({order.customer.deliveryZoneLabel})
                </dt>
                <dd className="min-w-0 font-medium text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                  {formatBDT(order.totals.deliveryChargeBDT)}
                </dd>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line/40 pt-3">
                <dt className="min-w-0 font-semibold text-ink">
                  Order Total ({order.paymentMethod})
                </dt>
                <dd className="min-w-0 font-display text-2xl leading-none text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                  {formatBDT(order.totals.totalBDT)}
                </dd>
              </div>
            </dl>
          </section>

          <AdminOrderPaymentPanel
            orderId={order.id}
            paymentMethod={order.paymentMethod}
            paymentStatus={order.paymentStatus}
            paymentSenderNumber={order.paymentSenderNumber}
            paymentTrxId={order.paymentTrxId}
            paymentScreenshotUrl={order.paymentScreenshotUrl}
            writesEnabled={writesEnabled}
          />

          <AdminOrderCourierPanel
            orderId={order.id}
            paymentStatus={order.paymentStatus}
            totalBDT={order.totals.totalBDT}
            initialCourier={
              order.courier ?? {
                courierName: null,
                courierConsignmentId: null,
                courierTrackingCode: null,
                courierStatus: null,
                courierDispatchedAt: null,
              }
            }
            steadfastConfigured={steadfastConfigured}
            canManageOrders={canManageOrders}
            writesEnabled={writesEnabled}
          />

          <section
            aria-labelledby="order-timestamps-heading"
            className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
          >
            <h2
              id="order-timestamps-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Recorded Timestamps
            </h2>

            <dl className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="font-medium text-muted">Order Placed</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatAdminTimestamp(order.createdAt)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="font-medium text-muted">Confirmed At</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {order.confirmedAt
                    ? formatAdminTimestamp(order.confirmedAt)
                    : "Not confirmed"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="font-medium text-muted">Last Updated</dt>
                <dd className="font-medium text-ink tabular-nums">
                  {formatAdminTimestamp(order.updatedAt)}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      {/* Ordered Products — Historical Snapshots */}
      <section
        aria-labelledby="ordered-items-heading"
        className="min-w-0 rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="ordered-items-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Ordered Jerseys (Historical Snapshots)
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Product names, clubs, seasons, unit prices, and line totals come
              strictly from historical order-item snapshots.
            </p>
          </div>
          <AdminStatusBadge
            label={`${order.items.length} ${
              order.items.length === 1 ? "Line" : "Lines"
            }`}
            tone="neutral"
          />
        </div>

        <ul className="divide-y divide-line/35">
          {order.items.map((item) => {
            const hasCustomPrint =
              item.customName.length > 0 || item.customNumber.length > 0;

            return (
              <li
                key={item.id}
                className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="flex min-w-0 items-start gap-4">
                  {/* Verified Local Image or Neutral Kit Tile */}
                  <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-md border border-line/40 bg-storm">
                    {item.localImageUrl ? (
                      <Image
                        src={item.localImageUrl}
                        alt={item.productNameSnapshot}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex h-full w-full flex-col items-center justify-center bg-storm px-1 text-cyan"
                      >
                        <span className="font-display text-sm uppercase leading-none">
                          JV
                        </span>
                        <span className="mt-0.5 max-w-full truncate text-[11px] font-semibold text-white/80">
                          {item.size}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-ink break-words [overflow-wrap:anywhere]">
                      {item.productNameSnapshot}
                    </p>
                    <p className="mt-0.5 text-xs text-muted break-words [overflow-wrap:anywhere]">
                      {item.clubSnapshot} · {item.seasonSnapshot}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex max-w-full items-center rounded-sm border border-line-strong px-2 py-0.5 text-xs font-semibold text-ink break-words [overflow-wrap:anywhere]">
                        Size {item.size}
                      </span>
                      <span className="text-xs font-medium text-muted tabular-nums">
                        Qty: <strong className="text-ink">{item.quantity}</strong>
                      </span>
                      {item.currentVariantStock !== null ? (
                        <span className="text-2xs text-muted tabular-nums break-words">
                          (Live stock preview: {item.currentVariantStock}{" "}
                          {item.currentVariantAvailable === false
                            ? "· marked unavailable"
                            : "on hand now"}
                          )
                        </span>
                      ) : null}
                    </div>

                    {/* Highlighted Custom Back-Printing Specification */}
                    {hasCustomPrint ? (
                      <div className="mt-2.5 inline-flex max-w-full flex-wrap items-center gap-2 rounded-md border border-storm/30 bg-storm px-3 py-1.5 text-xs text-white">
                        <span className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-cyan">
                          Custom Print
                        </span>
                        {item.customName ? (
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                            Name: <strong>{item.customName}</strong>
                          </span>
                        ) : null}
                        {item.customNumber ? (
                          <span className="min-w-0 tabular-nums break-words [overflow-wrap:anywhere]">
                            Number: <strong>#{item.customNumber}</strong>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Historical Unit Price & Line Total */}
                <div className="flex min-w-0 shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line/25 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                  <div className="min-w-0 text-xs text-muted tabular-nums break-words [overflow-wrap:anywhere]">
                    {formatBDT(item.unitPriceBDT)} × {item.quantity}
                  </div>
                  <div className="min-w-0 font-display text-xl leading-none text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                    {formatBDT(item.lineTotalBDT)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Variant-Wide Pending Demand & Live Stock Preview */}
      <section
        aria-labelledby="pending-demand-heading"
        className="min-w-0 rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="pending-demand-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Variant Stock & Pending Demand Preview
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Informational live preview grouped strictly by{" "}
              <code className="rounded bg-bone px-1 py-0.5 text-2xs text-ink">
                variant_id
              </code>{" "}
              (plain + custom-printed combined).{" "}
              <strong className="text-ink">
                Preview only — never reserves inventory or represents stock at
                order placement.
              </strong>
            </p>
          </div>
          <AdminStatusBadge label="Preview · Not Reserved" tone="cyan" />
        </div>

        {order.pendingDemand.status === "unavailable" ? (
          <div className="px-5 py-8 sm:px-6">
            <p className="font-display text-lg uppercase tracking-tight text-ink">
              Pending Demand Preview Unavailable
            </p>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted">
              Current variant stock or competing undeducted demand could not be
              verified completely right now. No estimated or partial figures are
              shown.
            </p>
          </div>
        ) : order.pendingDemand.variants.length === 0 ? (
          <div className="px-5 py-8 sm:px-6">
            <p className="text-sm text-muted">
              No variant lines are attached to this order.
            </p>
          </div>
        ) : (
          <>
            {order.stockDeducted ? (
              <div className="border-b border-line/30 bg-bone/60 px-5 py-3 text-xs text-muted sm:px-6">
                This order already has{" "}
                <strong className="text-ink">stock_deducted = true</strong>, so
                its units were already deducted from live stock and are excluded
                from undeducted pending demand below.
              </div>
            ) : null}

            {/* Mobile Cards (< md) */}
            <ul className="divide-y divide-line/35 md:hidden">
              {order.pendingDemand.variants.map((v) => {
                const short =
                  v.indicativeRemainingAfterPending !== null &&
                  v.indicativeRemainingAfterPending < 0;

                return (
                  <li key={v.variantId} className="min-w-0 p-4 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink break-words [overflow-wrap:anywhere]">
                          {v.productName}
                        </p>
                        <p className="text-xs text-muted break-words [overflow-wrap:anywhere]">
                          {v.club} · Size {v.size}
                        </p>
                      </div>
                      <AdminStatusBadge
                        label={short ? "Contention" : "Preview"}
                        tone={short ? "danger" : "neutral"}
                      />
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-2 text-xs tabular-nums">
                      <div>
                        <dt className="text-muted">This Order</dt>
                        <dd className="font-semibold text-ink">
                          {v.thisOrderQuantity}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Other Undeducted</dt>
                        <dd className="font-medium text-ink">
                          {v.otherOrdersPendingDemand}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Total Pending Demand</dt>
                        <dd className="font-semibold text-ink">
                          {v.totalPendingDemand}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">Current Live Stock</dt>
                        <dd className="font-semibold text-ink">
                          {v.currentStockQuantity ?? "—"}
                        </dd>
                      </div>
                      <div className="col-span-2 border-t border-line/25 pt-2">
                        <dt className="text-muted">
                          Indicative Remaining After All Pending
                        </dt>
                        <dd
                          className={
                            short
                              ? "font-semibold text-danger"
                              : "font-semibold text-ink"
                          }
                        >
                          {v.indicativeRemainingAfterPending ?? "—"}
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>

            {/* Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/40 bg-bone text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th scope="col" className="px-5 py-3">
                      Jersey Variant
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      This Order
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Other Undeducted
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Total Pending
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Live Stock Now
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Indicative Remaining
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/30 tabular-nums">
                  {order.pendingDemand.variants.map((v) => {
                    const short =
                      v.indicativeRemainingAfterPending !== null &&
                      v.indicativeRemainingAfterPending < 0;

                    return (
                      <tr key={v.variantId}>
                        <td className="max-w-[280px] px-5 py-3.5 font-sans">
                          <div className="font-semibold text-ink break-words [overflow-wrap:anywhere]">
                            {v.productName}
                          </div>
                          <div className="text-xs text-muted break-words [overflow-wrap:anywhere]">
                            {v.club} · Size {v.size}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-medium text-ink">
                          {v.thisOrderQuantity}
                        </td>
                        <td className="px-4 py-3.5 text-right text-muted">
                          {v.otherOrdersPendingDemand}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-ink">
                          {v.totalPendingDemand}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-ink">
                          {v.currentStockQuantity ?? "—"}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <AdminStatusBadge
                            label={
                              v.indicativeRemainingAfterPending === null
                                ? "Unknown"
                                : `${v.indicativeRemainingAfterPending} units`
                            }
                            tone={short ? "danger" : "neutral"}
                          />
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
    </div>
  );
}

export default AdminOrderDetailView;
