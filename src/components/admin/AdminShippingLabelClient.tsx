"use client";

import Link from "next/link";
import { formatAdminTimestamp } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import type { AdminOrderDetail } from "@/types/admin";

type Props = {
  order: AdminOrderDetail;
  whatsappDisplay: string;
};

export function AdminShippingLabelClient({ order, whatsappDisplay }: Props) {
  const isPrepaidVerified = order.paymentStatus === "verified";
  const codCollectAmount = isPrepaidVerified ? 0 : order.totals.totalBDT;

  return (
    <div className="flex flex-col gap-5">
      <style>{`
        @media print {
          @page {
            size: auto;
            margin: 6mm;
          }
          aside, header, nav, .jv-no-print {
            display: none !important;
          }
          body, main {
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .jv-shipping-label {
            box-shadow: none !important;
            border: 2px solid #000000 !important;
            max-width: 100% !important;
            margin: 0 auto !important;
            page-break-inside: avoid;
          }
        }
      `}</style>

      {/* Top Controls (hidden when printing) */}
      <div className="jv-no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line/50 bg-paper p-4">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
            4×6 Thermal &amp; A4 Ready
          </p>
          <h1 className="font-display text-2xl uppercase tracking-tight text-ink">
            Shipping Label — {order.orderNumber}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/admin/orders/${order.id}`}
            className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm"
          >
            ← Back to Order
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-storm px-5 text-xs font-bold uppercase tracking-[0.06em] text-white transition-colors hover:bg-ink-soft"
          >
            <span>Print Shipping Label</span>
          </button>
        </div>
      </div>

      {/* Print-Ready Label Card */}
      <article className="jv-shipping-label mx-auto w-full max-w-[440px] rounded-md border-2 border-black bg-white p-5 text-black shadow-sm">
        {/* Brand Header */}
        <div className="flex items-start justify-between gap-3 border-b-2 border-black pb-3">
          <div>
            <p className="font-display text-2xl font-black uppercase leading-none tracking-tight text-black">
              JERSEY VALLEY
            </p>
            <p className="mt-1 text-xs font-semibold text-black/80">
              WhatsApp Support: {whatsappDisplay}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-black/70">
              Order Ref
            </p>
            <p className="font-mono text-sm font-black text-black">
              {order.orderNumber}
            </p>
            <p className="mt-0.5 text-[10px] text-black/75">
              {formatAdminTimestamp(order.createdAt)}
            </p>
          </div>
        </div>

        {/* Courier Tracking Strip (if booked) */}
        {order.courier?.courierTrackingCode ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded border border-black bg-black/5 px-3 py-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-black/70">
                Courier
              </p>
              <p className="text-xs font-black uppercase text-black">
                {order.courier.courierName ?? "Courier"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-black/70">
                Tracking Code
              </p>
              <p className="font-mono text-sm font-black tracking-wide text-black">
                {order.courier.courierTrackingCode}
              </p>
            </div>
          </div>
        ) : null}

        {/* Recipient Block */}
        <div className="mt-3 border-b-2 border-black pb-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-black/70">
            Deliver To
          </p>
          <p className="mt-0.5 text-lg font-black leading-snug text-black">
            {order.customer.customerName}
          </p>
          <p className="mt-0.5 font-mono text-base font-bold text-black">
            {order.customer.orderPhone}
          </p>
          <p className="mt-1.5 text-sm leading-snug text-black">
            {order.customer.deliveryAddress}
          </p>
          <p className="mt-1 text-xs font-semibold uppercase text-black/80">
            Zone: {order.customer.deliveryZoneLabel}
          </p>
          {order.customer.deliveryNotes ? (
            <p className="mt-1 text-xs italic text-black/80">
              Note: {order.customer.deliveryNotes}
            </p>
          ) : null}
        </div>

        {/* Itemized Packing List */}
        <div className="mt-3 border-b-2 border-black pb-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-black/70">
            Items ({order.totals.itemCount} {order.totals.itemCount === 1 ? "pc" : "pcs"})
          </p>
          <ul className="space-y-2">
            {order.items.map((item) => {
              const hasCustom = Boolean(item.customName || item.customNumber);
              return (
                <li
                  key={item.id}
                  className="border-b border-dashed border-black/30 pb-1.5 last:border-b-0 last:pb-0"
                >
                  <div className="flex items-start justify-between gap-2 text-xs font-bold text-black">
                    <span>
                      {item.quantity}× {item.productNameSnapshot}
                    </span>
                    <span className="shrink-0 rounded border border-black px-1.5 py-0.5 font-mono text-[11px]">
                      SIZE {item.size}
                    </span>
                  </div>
                  {hasCustom ? (
                    <div className="mt-1 rounded bg-black px-2 py-1 text-[11px] font-black uppercase tracking-wider text-white">
                      CUSTOM PRINT:{" "}
                      {[
                        item.customName ? item.customName.toUpperCase() : null,
                        item.customNumber ? `#${item.customNumber}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Bold Payment Box */}
        <div className="mt-3 rounded border-2 border-black p-3 text-center">
          {isPrepaidVerified ? (
            <>
              <p className="text-[11px] font-bold uppercase tracking-widest text-black/70">
                Payment Verified ({order.paymentMethod})
              </p>
              <p className="mt-0.5 font-display text-2xl font-black uppercase tracking-tight text-black">
                PREPAID — ৳0 DUE
              </p>
            </>
          ) : (
            <>
              <p className="text-[11px] font-bold uppercase tracking-widest text-black/70">
                Cash On Delivery ({order.paymentMethod})
              </p>
              <p className="mt-0.5 font-display text-2xl font-black uppercase tracking-tight text-black tabular-nums">
                COD COLLECT: {formatBDT(codCollectAmount)}
              </p>
            </>
          )}
        </div>
      </article>
    </div>
  );
}
