"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { JerseyMock } from "@/components/home/JerseyMock";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { Skeleton } from "@/components/ui/Skeleton";
import { trackPurchase } from "@/lib/analytics";
import { formatBDT } from "@/lib/money";
import type { OrderReceipt } from "@/types/order";
import {
  loadConfirmationReceipt,
  buildOrderTrackingHref,
} from "@/lib/order-receipt-storage";

function CheckCircleIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-6 w-6"}
    >
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <path d="m9 11 3 3L22 4" />
    </svg>
  );
}

export function OrderConfirmationClient() {
  const searchParams = useSearchParams();
  const orderParam = searchParams.get("order");

  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      // Use JV-FIN-004 helper: loadConfirmationReceipt reads from sessionStorage with 30-min TTL
      // and falls back to localStorage demo history ONLY for explicit JV-DEMO-* orders
      const loadedReceipt = loadConfirmationReceipt({ orderParam });
      if (loadedReceipt) {
        setReceipt(loadedReceipt);
        trackPurchase({
          orderRef: loadedReceipt.orderNumber,
          value: loadedReceipt.totals.totalBDT,
          numItems: loadedReceipt.totals.itemCount,
          contentIds: loadedReceipt.items.map((item) => item.productId),
          isDemoMode: loadedReceipt.isDemonstrationPreview,
        });
      }
    } catch {
      // ignore storage errors
    }
    setLoaded(true);
  }, [orderParam]);

  return (
    <div className="bg-white pb-14">
      {/* Dark Storm Green Confirmation Header */}
      <section
        aria-labelledby="order-confirmation-heading"
        className="relative isolate overflow-hidden bg-ink-deep py-10 text-white sm:py-14"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(70% 80% at 75% 30%, rgba(2,239,240,0.22) 0%, rgba(15,40,47,0.85) 55%, rgba(8,32,38,1) 100%)",
          }}
        />
        <Container className="relative">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-cyan text-storm">
              <CheckCircleIcon className="h-6 w-6" />
            </span>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan">
                {receipt?.isDemonstrationPreview
                  ? "Conceptual Demo Order Summary"
                  : "Order Receipt"}
              </p>
              <h1
                id="order-confirmation-heading"
                className="mt-0.5 font-display text-[clamp(2.25rem,5vw,3.75rem)] uppercase leading-[0.92] tracking-tight text-white -skew-x-6"
              >
                {receipt?.isDemonstrationPreview
                  ? "ORDER PREPARATION PREVIEW"
                  : "ORDER PLACED SUCCESSFULLY"}
              </h1>
            </div>
          </div>
        </Container>
      </section>

      <Container className="pt-8 sm:pt-10">
        {!loaded ? (
          <Skeleton className="h-96 w-full rounded-2xl" />
        ) : !receipt ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-line/50 bg-bone/35 px-6 py-16 text-center">
            <h2 className="font-display text-3xl uppercase tracking-tight text-ink -skew-x-6">
              NO RECENT ORDER SUMMARY FOUND
            </h2>
            <p className="mt-2.5 max-w-md text-sm text-muted">
              You can look up an existing order using your Order ID and Phone Number (order_phone) on the Track Order page, or browse our jersey collection.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <ButtonLink
                href="/track-order"
                variant="primary"
                size="lg"
                className="font-bold uppercase tracking-[0.08em]"
              >
                TRACK AN ORDER
              </ButtonLink>
              <ButtonLink
                href="/shop"
                variant="secondary"
                size="lg"
                className="bg-white font-bold uppercase tracking-[0.08em]"
              >
                RETURN TO SHOP
              </ButtonLink>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-4xl">
            {/* Conceptual Demo Mode Disclosure Banner */}
            {receipt.isDemonstrationPreview ? (
              <div
                role="note"
                className="mb-6 rounded-2xl border border-storm/30 bg-ink-deep p-4 text-white sm:p-5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-cyan px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-storm">
                    Conceptual Demo Mode
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.06em] text-white/80">
                    No Real Commercial Order Created
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-white/85 sm:text-sm">
                  {receipt.stockPolicyNote}
                </p>
              </div>
            ) : null}

            {/* Primary Order Tracking Reference Box (Order ID + order_phone) */}
            <div className="grid grid-cols-1 gap-4 rounded-2xl border border-line/50 bg-bone/50 p-5 sm:grid-cols-3 sm:p-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                  Order Reference ID
                </p>
                <p className="mt-1 font-mono text-lg font-extrabold text-ink sm:text-xl">
                  {receipt.orderNumber}
                </p>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                  Tracking Identifier (order_phone)
                </p>
                <p className="mt-1 font-mono text-lg font-extrabold text-accent-text sm:text-xl">
                  {receipt.customer.orderPhone}
                </p>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                  Current Order Status
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="inline-flex items-center rounded-md bg-storm px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-cyan">
                    {receipt.status}
                  </span>
                  <span className="text-[11px] font-semibold text-muted">
                    Stock Deducted: No (Pending Admin Confirm)
                  </span>
                </div>
              </div>
            </div>

            {/* Customer & Delivery Details */}
            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="rounded-2xl border border-line/50 bg-white p-5">
                <h2 className="font-display text-lg uppercase tracking-tight text-ink -skew-x-6">
                  CUSTOMER & DELIVERY ADDRESS
                </h2>
                <dl className="mt-3 flex flex-col gap-2 text-sm">
                  <div>
                    <dt className="text-xs font-bold uppercase text-muted">Name</dt>
                    <dd className="font-semibold text-ink">
                      {receipt.customer.customerName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold uppercase text-muted">
                      Phone (order_phone)
                    </dt>
                    <dd className="font-semibold text-ink">
                      {receipt.customer.orderPhone}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold uppercase text-muted">
                      Delivery Zone
                    </dt>
                    <dd className="font-semibold text-ink">
                      {receipt.customer.deliveryZoneLabel} (
                      {formatBDT(receipt.totals.deliveryChargeBDT)})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold uppercase text-muted">
                      Address
                    </dt>
                    <dd className="font-medium text-ink">
                      {receipt.customer.deliveryAddress}
                    </dd>
                  </div>
                  {receipt.customer.deliveryNotes ? (
                    <div>
                      <dt className="text-xs font-bold uppercase text-muted">
                        Notes
                      </dt>
                      <dd className="text-muted">
                        {receipt.customer.deliveryNotes}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <div className="rounded-2xl border border-line/50 bg-white p-5">
                <h2 className="font-display text-lg uppercase tracking-tight text-ink -skew-x-6">
                  PAYMENT & TOTALS BREAKDOWN
                </h2>
                <dl className="mt-3 flex flex-col gap-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">Payment Method</dt>
                    <dd className="font-bold text-ink">
                      {receipt.paymentMethod}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">
                      Total Items ({receipt.totals.itemCount})
                    </dt>
                    <dd className="font-bold text-ink">
                      {receipt.totals.subtotalBDT !== null
                        ? formatBDT(receipt.totals.subtotalBDT)
                        : "Price TBA (Concept)"}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">
                      Delivery ({receipt.customer.deliveryZoneLabel})
                    </dt>
                    <dd className="font-bold text-ink">
                      {formatBDT(receipt.totals.deliveryChargeBDT)}
                    </dd>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between border-t border-line/40 pt-3">
                    <dt className="font-display text-base uppercase text-ink -skew-x-6">
                      Final Order Total
                    </dt>
                    <dd className="text-right font-sans text-lg font-extrabold tabular-nums text-ink">
                      {receipt.totals.totalBDT !== null
                        ? formatBDT(receipt.totals.totalBDT)
                        : `Price TBA + ${formatBDT(receipt.totals.deliveryChargeBDT)}`}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>

            {/* Itemized Jerseys & Selected Sizes */}
            <div className="mt-6 rounded-2xl border border-line/50 bg-white p-5 sm:p-6">
              <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
                ITEMIZED JERSEYS & SELECTED SIZES
              </h2>

              <ul className="mt-4 divide-y divide-line/35">
                {receipt.items.map((item) => {
                  const hasPrint = Boolean(
                    item.customPrint?.name || item.customPrint?.number,
                  );
                  return (
                    <li
                      key={item.lineKey}
                      className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-deep p-1.5">
                          <JerseyMock
                            uid={`confirm-item-${item.lineKey}`}
                            colourway={item.colourway}
                            view={hasPrint ? "back" : "front"}
                            customName={item.customPrint?.name}
                            customNumber={item.customPrint?.number}
                          />
                        </div>
                        <div>
                          <p className="font-sans text-sm font-bold text-ink sm:text-base">
                            {item.name}
                          </p>
                          <p className="text-xs text-muted">
                            {item.club} · {item.season}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-storm px-2 py-0.5 text-[11px] font-bold text-white">
                              Size: {item.size}
                            </span>
                            <span className="rounded border border-line/50 bg-bone px-2 py-0.5 text-[11px] font-bold text-ink">
                              Qty: {item.quantity}
                            </span>
                            {hasPrint ? (
                              <span className="rounded bg-cyan/25 px-2 py-0.5 text-[11px] font-bold text-ink">
                                Print: {item.customPrint?.name || "—"} #{item.customPrint?.number || "—"}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="font-sans text-sm font-extrabold text-ink">
                          {item.lineSubtotalBDT !== null
                            ? formatBDT(item.lineSubtotalBDT)
                            : "Price TBA (Concept)"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Bottom Actions */}
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <ButtonLink
                href={buildOrderTrackingHref(receipt.orderNumber)}
                variant="primary"
                size="lg"
                className="w-full font-bold uppercase tracking-[0.08em] sm:w-auto"
              >
                TRACK THIS ORDER ({receipt.orderNumber})
              </ButtonLink>

              <ButtonLink
                href="/shop"
                variant="secondary"
                size="lg"
                className="w-full bg-white font-bold uppercase tracking-[0.08em] sm:w-auto"
              >
                CONTINUE SHOPPING
              </ButtonLink>
            </div>
          </div>
        )}
      </Container>
    </div>
  );
}

export default OrderConfirmationClient;