"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { JerseyMock } from "@/components/home/JerseyMock";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { buildWhatsAppLink } from "@/lib/contact";
import { imageBlurProps } from "@/lib/image-blur";
import { formatBDT } from "@/lib/money";
import {
  buildOrderTrackingHref,
  loadConfirmationReceipt,
} from "@/lib/order-receipt-storage";
import type { OrderReceipt, OrderStatus } from "@/types/order";

/** Warm bone canvas for the receipt experience (Option 5 dual-tone). */
const RECEIPT_CANVAS = "#FBF9F5";

const TICKET_STEPS = [
  { id: "confirmed", label: "Confirmed" },
  { id: "processing", label: "Processing" },
  { id: "shipped", label: "Shipped" },
] as const;

/**
 * Maps a confirmed order status onto the 3-step ticket stepper:
 * 0 = Confirmed · 1 = Processing · 2 = Shipped (final)
 * "Order Placed" is shown as Confirmed because the checkout receipt itself is
 * the confirmation; stock deduction happens when an operator confirms.
 */
export function ticketStepForStatus(status: OrderStatus): 0 | 1 | 2 {
  switch (status) {
    case "Processing":
      return 1;
    case "Shipped":
    case "Delivered":
      return 2;
    case "Order Placed":
    case "Confirmed":
    case "Cancelled":
    default:
      return 0;
  }
}

function CheckGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-6 w-6"}
    >
      <path d="m5 13 4.5 4.5L19 7" />
    </svg>
  );
}

function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className ?? "h-4 w-4"}
    >
      <path d="M12.04 2C6.6 2 2.2 6.4 2.2 11.83c0 1.9.53 3.68 1.46 5.2L2 22l5.1-1.62a9.85 9.85 0 0 0 4.94 1.33c5.43 0 9.83-4.4 9.83-9.83S17.47 2 12.04 2Zm0 17.9c-1.6 0-3.1-.44-4.38-1.2l-.32-.19-3.02.96.97-2.94-.2-.33a7.94 7.94 0 0 1-1.24-4.27c0-4.4 3.58-7.98 7.99-7.98 4.4 0 7.98 3.58 7.98 7.98s-3.58 7.97-7.78 7.97Zm4.5-5.86c-.24-.12-1.45-.72-1.68-.8-.22-.09-.39-.13-.55.12-.16.25-.63.8-.77.96-.14.17-.28.19-.52.07-.24-.12-1.03-.38-1.96-1.21-.72-.65-1.2-1.44-1.35-1.68-.14-.25-.01-.38.11-.5.11-.11.24-.28.36-.42.12-.14.16-.25.24-.41.08-.17.04-.31-.02-.43-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47c-.16 0-.42.06-.64.31-.22.25-.84.82-.84 2 0 1.18.86 2.32.98 2.48.12.17 1.7 2.6 4.12 3.65.58.25 1.03.4 1.38.51.58.19 1.11.16 1.53.1.46-.07 1.45-.6 1.66-1.17.2-.58.2-1.07.14-1.18-.06-.11-.22-.17-.46-.29Z" />
    </svg>
  );
}

/** Serrated ticket edge: dark teeth biting into the warm receipt body. */
function TicketSerration({ tone = "#070B0E" }: { tone?: string }) {
  return (
    <div aria-hidden="true" className="relative h-3 w-full" style={{ backgroundColor: RECEIPT_CANVAS }}>
      <svg
        className="absolute inset-x-0 top-0 block h-3 w-full"
        height="12"
        width="100%"
        focusable="false"
        aria-hidden="true"
      >
        <defs>
          <pattern id="jv-ticket-teeth" width="14" height="12" patternUnits="userSpaceOnUse">
            <path d="M0 0 L7 12 L14 0 Z" fill={tone} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#jv-ticket-teeth)" />
      </svg>
    </div>
  );
}

function Stepper({ currentStep }: { currentStep: 0 | 1 | 2 }) {
  return (
    <div className="mt-5">
      <div className="relative flex items-start justify-between">
        {/* Base track */}
        <span
          aria-hidden="true"
          className="absolute left-[16.6%] right-[16.6%] top-[7px] h-[2px] rounded-full bg-ink/10"
        />
        {/* Cyan progress */}
        <span
          aria-hidden="true"
          className="absolute left-[16.6%] top-[7px] h-[2px] rounded-full bg-cyan shadow-[0_0_10px_rgba(6,182,212,0.55)] transition-[width] duration-500 ease-out"
          style={{ width: `${(currentStep / (TICKET_STEPS.length - 1)) * 66.8}%` }}
        />
        {TICKET_STEPS.map((step, index) => {
          const reached = index <= currentStep;
          const current = index === currentStep;
          return (
            <div key={step.id} className="relative z-10 flex w-1/3 flex-col items-center gap-1.5">
              <span
                className={[
                  "flex h-[16px] w-[16px] items-center justify-center rounded-full border-2 transition-colors duration-300",
                  reached
                    ? "border-cyan bg-cyan shadow-[0_0_12px_rgba(6,182,212,0.45)]"
                    : "border-ink/20 bg-white",
                ].join(" ")}
                aria-hidden="true"
              >
                {reached ? (
                  <span className="h-[5px] w-[5px] rounded-full bg-ink-deep" />
                ) : null}
              </span>
              <span
                className={[
                  "text-[10px] font-bold uppercase tracking-[0.14em]",
                  current ? "text-ink" : reached ? "text-ink/70" : "text-muted/70",
                ].join(" ")}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">
        Order progress: {TICKET_STEPS[currentStep].label}
      </p>
    </div>
  );
}

function ReceiptSkeleton() {
  return (
    <div className="jv-skeleton h-[560px] w-full rounded-[28px]" aria-hidden="true" />
  );
}

export function OrderTicketReceipt() {
  const searchParams = useSearchParams();
  const orderParam = searchParams.get("order");
  const siteSettings = useSiteSettings();

  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      // sessionStorage receipt with a 30-minute TTL, plus JV-DEMO-* history
      // fallback. Live commercial orders are never read from localStorage.
      setReceipt(loadConfirmationReceipt({ orderParam }));
    } catch {
      setReceipt(null);
    }
    setLoaded(true);
  }, [orderParam]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const orderRef = (receipt?.orderNumber ?? orderParam ?? "").trim();

  const handleCopy = useCallback(async () => {
    if (!orderRef) return;
    try {
      await navigator.clipboard.writeText(orderRef);
    } catch {
      // Clipboard API unavailable (insecure context / denied): fall back to a
      // temporary selection so the customer can still copy manually.
      try {
        const field = document.createElement("textarea");
        field.value = orderRef;
        field.setAttribute("readonly", "");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        document.execCommand("copy");
        document.body.removeChild(field);
      } catch {
        // ignore
      }
    }
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
  }, [orderRef]);

  const whatsappHref = buildWhatsAppLink(
    orderRef
      ? `Hi Jersey Valley! I need help with my order ${orderRef}.`
      : "Hi Jersey Valley! I need help with a recent order.",
    siteSettings.operations.whatsappNumber,
  );

  const totals = receipt?.totals;
  const bundleDiscount = totals?.bundleDiscountBDT ?? 0;
  const couponDiscount = totals?.couponDiscountBDT ?? 0;
  const deliveryCharge = totals?.deliveryChargeBDT ?? 0;
  const hasPrice = totals?.totalBDT !== null && totals?.totalBDT !== undefined;
  const currentStep = receipt ? ticketStepForStatus(receipt.status) : 0;
  const trackingHref = orderRef ? buildOrderTrackingHref(orderRef) : "/track-order";

  return (
    <div
      className="pb-16 pt-24 sm:pt-28"
      style={{ backgroundColor: RECEIPT_CANVAS }}
    >
      <div className="mx-auto w-full max-w-[460px] px-4 sm:px-0">
        {!loaded ? (
          <ReceiptSkeleton />
        ) : !receipt ? (
          /* Safe read-only fallback: a receipt exists only in the tab that
             placed the order (30-min sessionStorage TTL). Never expose an
             unauthenticated server lookup by Order ID. */
          <div className="overflow-hidden rounded-[28px] bg-white shadow-[0_30px_70px_-30px_rgba(8,32,38,0.45)] ring-1 ring-ink/[0.06]">
            <div
              className="bg-gradient-to-b from-[#0F282F] to-[#070B0E] px-6 pb-8 pt-9 text-center text-white"
              style={{ borderTopLeftRadius: 28, borderTopRightRadius: 28 }}
            >
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-cyan/40 bg-cyan/10 text-cyan">
                <CheckGlyph className="h-6 w-6" />
              </span>
              <h1 className="mt-4 font-display text-[1.75rem] uppercase leading-[1.05] tracking-[0.01em]">
                Receipt Not Available
              </h1>
              <p className="mt-2 text-sm text-white/75">
                This browser session has no confirmed receipt for
                {orderRef ? ` ${orderRef}` : " this order"}.
              </p>
            </div>
            <TicketSerration />
            <div className="bg-white px-6 py-7">
              <p className="text-sm leading-relaxed text-muted">
                For your privacy, live order receipts stay only in the tab where
                the order was placed (for 30 minutes). You can still look up the
                live status with your Order ID and phone number.
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                <Link
                  href={trackingHref}
                  className="jv-press inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-cyan px-5 text-sm font-bold uppercase tracking-[0.08em] text-ink shadow-[0_8px_20px_-8px_rgba(6,182,212,0.8)] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
                >
                  TRACK YOUR ORDER
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/shop"
                  className="jv-press inline-flex min-h-[46px] w-full items-center justify-center rounded-xl border border-ink/25 bg-white px-5 text-sm font-bold uppercase tracking-[0.08em] text-ink hover:border-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
                >
                  CONTINUE SHOPPING
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[28px] bg-white shadow-[0_30px_70px_-30px_rgba(8,32,38,0.45)] ring-1 ring-ink/[0.06]">
            {/* ─── Dark ticket cap ─────────────────────────────────────── */}
            <div className="relative isolate overflow-hidden bg-gradient-to-b from-[#0F282F] to-[#070B0E] px-5 pb-7 pt-8 text-center text-white sm:px-7">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(65% 70% at 50% 0%, rgba(6,182,212,0.26) 0%, rgba(15,40,47,0) 70%)",
                }}
              />
              <div className="relative">
                <span className="relative mx-auto flex h-16 w-16 items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-cyan/35 blur-[14px]"
                  />
                  <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#06B6D4] text-[#062F38] shadow-[0_0_26px_rgba(6,182,212,0.65)] ring-4 ring-cyan/15">
                    <CheckGlyph className="h-7 w-7" />
                  </span>
                </span>

                <h1 className="mt-4 font-display text-[1.9rem] uppercase leading-[1.02] tracking-[0.01em] sm:text-[2.1rem]">
                  ORDER CONFIRMED
                </h1>

                <div className="mt-3 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/65">
                    Order ID:
                  </span>
                  <span className="font-mono text-[12px] font-bold tracking-[0.02em] text-white sm:text-[13px]">
                    {receipt.orderNumber}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    aria-label="Copy order ID"
                    className="jv-press inline-flex h-8 items-center rounded-full bg-cyan px-3 text-[11px] font-extrabold uppercase tracking-[0.1em] text-[#062F38] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1D22]"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>
                <span className="sr-only" aria-live="polite">
                  {copied ? "Order ID copied to clipboard" : ""}
                </span>

                <p className="mt-3 text-[13px] leading-relaxed text-white/70">
                  Thank you for shopping with Jersey Valley
                </p>
              </div>
            </div>

            {/* ─── Serrated ticket edge ────────────────────────────────── */}
            <TicketSerration tone="#070B0E" />

            {/* ─── Warm receipt body ───────────────────────────────────── */}
            <div className="px-5 pb-7 pt-4 sm:px-7">
              <Stepper currentStep={currentStep} />

              <div className="my-5 border-t border-dashed border-ink/15" />

              {/* Customer & delivery summary */}
              <dl className="flex flex-col gap-2.5 text-[13px]">
                <div className="flex items-start justify-between gap-4">
                  <dt className="text-muted">Customer</dt>
                  <dd className="max-w-[62%] break-words text-right font-semibold text-ink">
                    {receipt.customer.customerName}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <dt className="text-muted">Phone</dt>
                  <dd className="text-right font-semibold tabular-nums text-ink">
                    {receipt.customer.orderPhone}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-muted">Deliver to</dt>
                  <dd className="max-w-[62%] break-words text-right font-medium text-ink">
                    {receipt.customer.deliveryAddress}
                    <span className="mt-0.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                      {receipt.customer.deliveryZoneLabel}
                    </span>
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4">
                  <dt className="text-muted">Payment</dt>
                  <dd className="text-right font-semibold text-ink">
                    {receipt.paymentMethod}
                  </dd>
                </div>
              </dl>

              <div className="my-5 border-t border-dashed border-ink/15" />

              {/* Ordered jerseys */}
              <ul className="flex flex-col gap-3.5">
                {receipt.items.map((item) => {
                  const hasPrint = Boolean(
                    item.customPrint?.name || item.customPrint?.number,
                  );
                  return (
                    <li key={item.lineKey} className="flex items-start gap-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#0F282F]">
                        {item.imageUrl ? (
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            fill
                            sizes="56px"
                            className="object-cover"
                            {...imageBlurProps(item.imageUrl, "dark")}
                          />
                        ) : (
                          <div className="h-full w-full p-1">
                            <JerseyMock
                              uid={`ticket-${item.lineKey}`}
                              colourway={item.colourway}
                              view={hasPrint ? "back" : "front"}
                              customName={item.customPrint?.name}
                              customNumber={item.customPrint?.number}
                            />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold leading-snug text-ink">
                          {item.name}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium text-muted">
                          Size {item.size} · Qty {item.quantity}
                          {hasPrint
                            ? ` · ${item.customPrint?.name || "—"} #${item.customPrint?.number || "—"}`
                            : ""}
                        </p>
                      </div>
                      <p className="shrink-0 text-right text-[13px] font-bold tabular-nums text-ink">
                        {item.lineSubtotalBDT !== null
                          ? formatBDT(item.lineSubtotalBDT)
                          : "TBA"}
                      </p>
                    </li>
                  );
                })}
              </ul>

              <div className="my-5 border-t border-dashed border-ink/15" />

              {/* Pricing totals */}
              <dl className="flex flex-col gap-2 text-[13px]">
                <div className="flex items-center justify-between">
                  <dt className="text-muted">
                    Subtotal ({totals?.itemCount ?? receipt.items.length}{" "}
                    {(totals?.itemCount ?? receipt.items.length) === 1
                      ? "jersey"
                      : "jerseys"})
                  </dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {totals?.subtotalBDT !== null && totals?.subtotalBDT !== undefined
                      ? formatBDT(totals.subtotalBDT)
                      : "Price TBA"}
                  </dd>
                </div>

                {bundleDiscount > 0 ? (
                  <div className="flex items-center justify-between">
                    <dt className="font-semibold text-ink/80">
                      Bundle Savings
                    </dt>
                    <dd className="font-bold tabular-nums text-[#0A6E73]">
                      −{formatBDT(bundleDiscount)}
                    </dd>
                  </div>
                ) : null}

                {couponDiscount > 0 ? (
                  <div className="flex items-center justify-between">
                    <dt className="text-muted">
                      Coupon{totals?.couponCode ? ` (${totals.couponCode})` : ""}
                    </dt>
                    <dd className="font-bold tabular-nums text-[#0A6E73]">
                      −{formatBDT(couponDiscount)}
                    </dd>
                  </div>
                ) : null}

                <div className="flex items-center justify-between">
                  <dt className="text-muted">Delivery</dt>
                  <dd className="font-semibold tabular-nums text-ink">
                    {deliveryCharge > 0 ? (
                      formatBDT(deliveryCharge)
                    ) : (
                      <span className="font-bold text-[#0A6E73]">FREE Delivery</span>
                    )}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex items-baseline justify-between gap-3 rounded-2xl bg-[#FBF9F5] px-4 py-3 ring-1 ring-ink/[0.06]">
                <span className="jv-heading-card text-[13px] text-ink">
                  Total Payable
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="font-sans text-xl font-extrabold tabular-nums tracking-tight text-[#0A6E73] drop-shadow-[0_0_10px_rgba(6,182,212,0.35)]">
                    {hasPrice ? formatBDT(totals?.totalBDT as number) : "Price TBA"}
                  </span>
                </span>
              </div>

              {/* Actions */}
              <div className="mt-5 flex flex-col gap-2.5">
                <Link
                  href={trackingHref}
                  className="jv-press inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-cyan px-5 text-sm font-bold uppercase tracking-[0.08em] text-ink shadow-[0_10px_24px_-10px_rgba(6,182,212,0.85)] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
                >
                  TRACK YOUR ORDER
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/shop"
                  className="jv-press inline-flex min-h-[46px] w-full items-center justify-center rounded-xl border border-ink/25 bg-white px-5 text-sm font-bold uppercase tracking-[0.08em] text-ink hover:border-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
                >
                  CONTINUE SHOPPING
                </Link>
              </div>

              {whatsappHref ? (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg py-2 text-[12px] font-semibold text-[#0A6E73] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  <WhatsAppGlyph className="h-4 w-4 text-[#1F7A4D]" />
                  Need help? Chat on WhatsApp
                </a>
              ) : null}

              <p className="mt-4 text-center text-[10.5px] leading-relaxed text-muted/80">
                Receipt shown from this browser session only. Keep your Order ID
                safe for tracking.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default OrderTicketReceipt;
