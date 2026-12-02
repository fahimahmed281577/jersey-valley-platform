"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useCart } from "@/components/cart/CartProvider";
import { JerseyMock } from "@/components/home/JerseyMock";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { Container } from "@/components/ui/Container";
import { Field } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";
import { imageBlurProps } from "@/lib/image-blur";
import { formatBDT } from "@/lib/money";
import {
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
} from "@/lib/payment-config";
import {
  findDemoOrderInLocalHistory,
  loadConfirmationReceipt,
} from "@/lib/order-receipt-storage";
import {
  isValidBangladeshPhone,
  isValidOrderNumberFormat,
  normalizeBangladeshPhone,
  normalizeOrderNumber,
} from "@/lib/validation";
import type { OrderReceipt, OrderStatus } from "@/types/order";

const LIFECYCLE_STEPS: readonly {
  status: OrderStatus;
  title: string;
  description: string;
}[] = [
  {
    status: "Order Placed",
    title: "01. Order Placed",
    description:
      "Guest order submitted. Awaiting Admin review and phone confirmation (stock not yet deducted).",
  },
  {
    status: "Confirmed",
    title: "02. Confirmed",
    description:
      "Order verified by Admin. Inventory stock deducted atomically in Supabase PostgreSQL.",
  },
  {
    status: "Processing",
    title: "03. Processing",
    description:
      "Preparing / Printing Your Jersey — custom name & number heat-pressing and quality check.",
  },
  {
    status: "Shipped",
    title: "04. Shipped",
    description: "Handed over to courier for delivery to your address.",
  },
  {
    status: "Delivered",
    title: "05. Delivered",
    description: "Parcel delivered and Cash on Delivery payment completed.",
  },
];

export function TrackOrderClient() {
  const searchParams = useSearchParams();
  const initialOrderParam = searchParams.get("order") ?? "";
  const hasLegacyPhoneParam = searchParams.has("phone");

  const { items: cartItems, isHydrated: cartHydrated } = useCart();

  // Privacy rule (JV-FIN-004): Order ID may be prefilled from `?order=`,
  // but `orderPhone` is NEVER prefilled from URL query params or storage.
  const [orderNumber, setOrderNumber] = useState(initialOrderParam);
  const [orderPhone, setOrderPhone] = useState("");

  /**
   * Keep the Order ID field in sync with `?order=`.
   * The initial state covers a cold load; this covers client-side navigations
   * (e.g. "TRACK YOUR ORDER" on the receipt) and back/forward where the same
   * component instance is reused. It never overwrites an ID the customer typed
   * themselves — only an empty field or a value that came from a previous URL.
   */
  const appliedOrderParamRef = useRef(initialOrderParam.trim());
  useEffect(() => {
    const next = initialOrderParam.trim();
    if (next.length === 0) return;
    const previousParam = appliedOrderParamRef.current;
    if (next === previousParam) return;
    appliedOrderParamRef.current = next;
    setOrderNumber((previous) => {
      const currentValue = previous.trim().toUpperCase();
      return currentValue.length === 0 ||
        currentValue === previousParam.toUpperCase()
        ? next
        : previous;
    });
  }, [initialOrderParam]);

  const [orderError, setOrderError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<OrderReceipt | null>(null);
  const [resolvedMode, setResolvedMode] = useState<
    "live_supabase" | "conceptual_demo" | null
  >(null);

  // Strip any legacy `?phone=` parameter from the browser address bar without navigation
  useEffect(() => {
    if (!hasLegacyPhoneParam || typeof window === "undefined") return;
    try {
      const cleanUrl = new URL(window.location.href);
      if (cleanUrl.searchParams.has("phone")) {
        cleanUrl.searchParams.delete("phone");
        window.history.replaceState(
          null,
          "",
          `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`,
        );
      }
    } catch {
      // ignore URL rewrite errors
    }
  }, [hasLegacyPhoneParam]);

  // Same-tab auto-lookup when arriving from /order-confirmation?order=JV-...:
  // Privacy rule (JV-FIN-004): phone is never read from URL params or localStorage;
  // it is only matched against this tab's short-lived sessionStorage receipt.
  const autoLookedUpOrderRef = useRef<string>("");
  useEffect(() => {
    const cleanParam = initialOrderParam.trim();
    if (!cleanParam || !isValidOrderNumberFormat(cleanParam)) return;
    const normalizedId = normalizeOrderNumber(cleanParam);
    if (autoLookedUpOrderRef.current === normalizedId) return;

    const sessionReceipt = loadConfirmationReceipt({ orderParam: normalizedId });
    const sessionPhone = sessionReceipt?.customer.orderPhone?.trim() ?? "";
    if (!sessionReceipt || !isValidBangladeshPhone(sessionPhone)) return;

    autoLookedUpOrderRef.current = normalizedId;
    setOrderNumber(normalizedId);
    setOrderPhone(sessionPhone);
    void executeLookup(normalizedId, sessionPhone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOrderParam]);

  // Reuse existing authoritative mode signals (JV-FIN-002):
  // - Authoritative `mode` returned by `/api/orders/track` (`isSupabaseConfigured()` on server)
  // - `trackedOrder.isDemonstrationPreview`
  // Show banner ONLY when in Conceptual Demo Mode OR order is a genuine demonstration preview
  // Do NOT show based on JV-DEMO- prefix or conceptual cart items alone in live mode
  const showConceptualDemoNotice =
    resolvedMode === "conceptual_demo" ||
    trackedOrder?.isDemonstrationPreview === true;

  async function executeLookup(rawOrderId: string, rawPhone: string) {
    setOrderError("");
    setPhoneError("");
    setLookupError("");

    const trimmedId = rawOrderId.trim();
    const trimmedPhone = rawPhone.trim();

    let hasClientError = false;
    if (!trimmedId) {
      setOrderError("Order ID is required.");
      hasClientError = true;
    } else if (!isValidOrderNumberFormat(trimmedId)) {
      setOrderError("Enter a valid Order ID (e.g. JV-261124-1234).");
      hasClientError = true;
    }

    if (!trimmedPhone) {
      setPhoneError("Phone number is required.");
      hasClientError = true;
    } else if (!isValidBangladeshPhone(trimmedPhone)) {
      setPhoneError("Enter a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).");
      hasClientError = true;
    }

    if (hasClientError) {
      setTrackedOrder(null);
      const firstInvalidId =
        !trimmedId || !isValidOrderNumberFormat(trimmedId)
          ? "track-order-id"
          : "track-order-phone";
      document.getElementById(firstInvalidId)?.focus();
      return;
    }

    const cleanId = normalizeOrderNumber(trimmedId);
    const cleanPhone = normalizeBangladeshPhone(trimmedPhone);

    setIsLoading(true);
    try {
      const response = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderNumber: cleanId,
          orderPhone: cleanPhone,
        }),
      });

      const data = (await response.json()) as {
        found?: boolean;
        mode?: "conceptual_demo" | "live_supabase";
        order?: OrderReceipt;
        error?: string;
      };

      if (data.mode === "live_supabase" || data.mode === "conceptual_demo") {
        setResolvedMode(data.mode);
      }

      if (response.ok && data.found && data.order) {
        setTrackedOrder(data.order);
        setIsLoading(false);
        return;
      }

      // If the server restarted during a local Conceptual Demo session, check sanitized
      // demo history ONLY when `cleanId` is `JV-DEMO-...` AND both Order ID and phone match.
      if (cleanId.startsWith("JV-DEMO-")) {
        const localMatch = findDemoOrderInLocalHistory({
          orderNumber: cleanId,
          normalizedPhone: cleanPhone,
        });
        if (localMatch) {
          setResolvedMode("conceptual_demo");
          setTrackedOrder(localMatch);
          setIsLoading(false);
          return;
        }
      }

      setTrackedOrder(null);
      setLookupError(
        data.error ??
          "No matching order was found for that Order ID and Phone Number combination.",
      );
    } catch {
      setTrackedOrder(null);
      setLookupError(
        "Unable to reach the order tracking service. Please try again.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) return;
    executeLookup(orderNumber, orderPhone);
  }

  const prefersReducedMotion = useReducedMotion();
  const currentStepIndex = trackedOrder
    ? LIFECYCLE_STEPS.findIndex((s) => s.status === trackedOrder.status)
    : -1;
  const isCancelled = trackedOrder?.status === "Cancelled";
  const progressPercent =
    currentStepIndex <= 0
      ? 0
      : Math.min(100, Math.round((currentStepIndex / (LIFECYCLE_STEPS.length - 1)) * 100));

  return (
    <div className="bg-white pb-14">
      {/* Dark Storm Green Editorial Header */}
      <section
        aria-labelledby="track-order-heading"
        className="relative isolate overflow-hidden bg-ink-deep pb-10 pt-24 text-white scroll-mt-24 sm:pb-14 sm:pt-28 sm:scroll-mt-28"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(70% 80% at 78% 30%, rgba(2,239,240,0.2) 0%, rgba(15,40,47,0.85) 55%, rgba(8,32,38,1) 100%)",
          }}
        />
        <Container className="relative">
          <div className="max-w-3xl">
            <span
              aria-hidden="true"
              className="mb-3 block h-1.5 w-14 rounded-full bg-cyan"
            />
            <h1
              id="track-order-heading"
              className="font-display text-[clamp(2.5rem,5.5vw,4.25rem)] uppercase leading-[0.9] tracking-[-0.02em] text-white -skew-x-6"
            >
              TRACK YOUR <span className="text-cyan">ORDER</span>
            </h1>
            <p className="mt-2.5 text-sm text-white/85 sm:text-base">
              Enter your Order Reference ID and the Customer Phone Number used at checkout. No account or OTP required.
            </p>
          </div>
        </Container>
      </section>

      <Container className="pt-8 sm:pt-10">
        <div className="mx-auto max-w-4xl">
          {/* Conceptual Demo Mode Banner — shown strictly in Conceptual Demo Mode (JV-FIN-002) */}
          {showConceptualDemoNotice ? (
            <div
              role="note"
              aria-label="Conceptual Demo Mode Notice"
              className="mb-6 rounded-2xl border border-storm/30 bg-ink-deep p-4 text-white sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-cyan px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-storm">
                  Conceptual Demo Mode
                </span>
                <span className="text-xs font-bold uppercase tracking-[0.06em] text-white/80">
                  Order ID &amp; Phone Verification Active
                </span>
              </div>
                <p className="mt-2 text-xs leading-relaxed text-white/85 sm:text-sm">
                  Order ID + Phone Verification Active — During Conceptual Demo Mode, you can verify any demonstration reference (<code className="text-cyan">JV-DEMO-...</code>) generated from the Guest Checkout preview using both its Order ID and your 11-digit phone number.
                </p>
            </div>
          ) : null}

          {/* Lookup Form Card */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-2xl border border-line/50 bg-bone/40 p-5 shadow-xs sm:p-6"
          >
            <h2 className="jv-heading-card text-lg text-ink">
              ORDER VERIFICATION DETAILS
            </h2>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              Both fields must match the same order record to protect your delivery information.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field
                id="track-order-id"
                name="orderNumber"
                label="Order ID *"
                placeholder="e.g. JV-261124-1234"
                value={orderNumber}
                onChange={(e) => {
                  setOrderNumber(e.target.value);
                  if (orderError) setOrderError("");
                }}
                error={orderError}
                hint="Found on your Order Confirmation receipt."
                required
              />

              <Field
                id="track-order-phone"
                name="orderPhone"
                type="tel"
                inputMode="tel"
                label="Customer Phone Number *"
                placeholder="017XXXXXXXX"
                value={orderPhone}
                onChange={(e) => {
                  setOrderPhone(e.target.value);
                  if (phoneError) setPhoneError("");
                }}
                error={phoneError}
                hint="11-digit Bangladesh mobile number used at checkout."
                required
              />
            </div>

            {lookupError ? (
              <div
                key={lookupError}
                role="alert"
                className="jv-feedback-enter mt-4 rounded-xl border border-danger bg-danger/10 p-3.5 text-sm font-semibold text-danger"
              >
                {lookupError}
              </div>
            ) : null}

            <div className="mt-5 flex justify-end">
              <button
                type="submit"
                disabled={isLoading}
                aria-busy={isLoading}
                className="jv-press inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-cyan px-8 text-sm font-bold uppercase tracking-[0.08em] text-storm shadow-xs hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65 sm:w-auto"
              >
                {isLoading ? (
                  <span className="jv-spinner" aria-hidden="true" />
                ) : null}
                <span>{isLoading ? "VERIFYING ORDER..." : "TRACK ORDER"}</span>
              </button>
            </div>
          </form>

          {/* Loading Skeleton while verifying order */}
          {isLoading ? (
            <div
              role="status"
              aria-label="Verifying order status"
              data-testid="track-order-skeleton"
              className="mt-8 rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/40 pb-4">
                <div className="space-y-2">
                  <Skeleton className="h-6 w-44" />
                  <Skeleton className="h-3.5 w-52" />
                </div>
                <Skeleton className="h-8 w-36 rounded-md" />
              </div>
              <div className="mt-6 space-y-4">
                <Skeleton className="h-2 w-full rounded-full" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Skeleton className="h-24 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                  <Skeleton className="h-24 rounded-xl" />
                </div>
              </div>
              <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-line/40 bg-bone/35 p-4 sm:grid-cols-3">
                <Skeleton className="h-14 rounded-lg" />
                <Skeleton className="h-14 rounded-lg" />
                <Skeleton className="h-14 rounded-lg" />
              </div>
            </div>
          ) : null}

          {/* Tracked Order Result View */}
          {!isLoading && trackedOrder ? (
            <motion.div
              key={trackedOrder.orderNumber}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: JV_DURATION.base, ease: JV_EASE }}
              className="mt-8 rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/40 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lg font-extrabold text-ink sm:text-xl">
                      {trackedOrder.orderNumber}
                    </span>
                    {trackedOrder.isDemonstrationPreview ? (
                      <span className="rounded bg-bone px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-soft">
                        Conceptual Demo Preview
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    Verified Phone Number:{" "}
                    {trackedOrder.customer.orderPhone}
                  </p>
                </div>

                <span
                  className={cn(
                    "inline-flex items-center rounded-md px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.08em]",
                    isCancelled
                      ? "bg-danger text-white"
                      : "bg-storm text-cyan",
                  )}
                >
                  Status: {trackedOrder.status}
                </span>
              </div>

              {/* Order Status Lifecycle Stepper */}
              <div className="mt-6" data-testid="order-status-stepper">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                    Order Lifecycle &amp; Stock Deduction Progress
                  </h3>
                  {!isCancelled && currentStepIndex >= 0 ? (
                    <span className="text-xs font-bold text-accent-text">
                      Step {currentStepIndex + 1} of {LIFECYCLE_STEPS.length}
                    </span>
                  ) : null}
                </div>

                {isCancelled ? (
                  <div
                    role="status"
                    className="mt-3 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger"
                  >
                    <p className="jv-heading-card text-sm">
                      ORDER CANCELLED
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-ink">
                      This order has been cancelled and will not be dispatched. No Cash on Delivery payment is due.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Animated Progress Track */}
                    <div
                      aria-hidden="true"
                      className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-bone"
                    >
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-storm via-accent-text to-cyan"
                        initial={
                          prefersReducedMotion
                            ? { width: `${progressPercent}%` }
                            : { width: "0%" }
                        }
                        animate={{ width: `${progressPercent}%` }}
                        transition={{
                          duration: JV_DURATION.slow,
                          ease: JV_EASE,
                        }}
                      />
                    </div>

                    <ol className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      {LIFECYCLE_STEPS.map((step, idx) => {
                        const isCompleted =
                          currentStepIndex !== -1 && idx < currentStepIndex;
                        const isCurrent = step.status === trackedOrder.status;

                        return (
                          <motion.li
                            key={step.status}
                            initial={
                              prefersReducedMotion
                                ? false
                                : { opacity: 0, y: 8 }
                            }
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: JV_DURATION.fast,
                              delay: prefersReducedMotion ? 0 : idx * 0.06,
                              ease: JV_EASE,
                            }}
                            aria-current={isCurrent ? "step" : undefined}
                            className={cn(
                              "flex flex-col justify-between rounded-xl border p-3.5",
                              isCurrent
                                ? "border-storm bg-ink-deep text-white shadow-xs"
                                : isCompleted
                                  ? "border-storm/45 bg-bone/70 text-ink"
                                  : "border-line/40 bg-white text-muted",
                            )}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={cn(
                                    "font-display text-sm uppercase tracking-wide",
                                    isCurrent ? "text-cyan" : "text-ink",
                                  )}
                                >
                                  {step.title}
                                </span>
                                {isCurrent ? (
                                  <span className="rounded bg-cyan px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-storm">
                                    Current
                                  </span>
                                ) : isCompleted ? (
                                  <span
                                    aria-label="Completed"
                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-cyan"
                                  >
                                    <svg
                                      aria-hidden="true"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2.8"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="h-3 w-3"
                                    >
                                      <path d="M5 13l4 4L19 7" />
                                    </svg>
                                  </span>
                                ) : null}
                              </div>
                              <p
                                className={cn(
                                  "mt-1.5 text-xs leading-normal",
                                  isCurrent ? "text-white/85" : "text-muted",
                                )}
                              >
                                {step.description}
                              </p>
                            </div>
                          </motion.li>
                        );
                      })}
                    </ol>
                  </>
                )}
              </div>

              {/* Delivery & Payment Summary */}
              {trackedOrder.courier?.trackingCode ? (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-storm/40 bg-storm px-4 py-3.5 text-white">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-cyan">
                      Courier Dispatched · {trackedOrder.courier.name}
                    </p>
                    <p className="mt-0.5 font-mono text-base font-black tracking-wide text-white">
                      Tracking Code: {trackedOrder.courier.trackingCode}
                    </p>
                  </div>
                  {trackedOrder.courier.status ? (
                    <span className="rounded-md bg-white/15 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider text-white">
                      {trackedOrder.courier.status.replace(/_/g, " ")}
                    </span>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-line/40 bg-bone/35 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                    Recipient &amp; Zone
                  </p>
                  <p className="mt-1 text-sm font-bold text-ink">
                    {trackedOrder.customer.customerName}
                  </p>
                  <p className="text-xs text-muted">
                    {trackedOrder.customer.deliveryZoneLabel} (
                    {formatBDT(trackedOrder.totals.deliveryChargeBDT)})
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                    Delivery Address
                  </p>
                  <p className="mt-1 text-xs font-medium leading-relaxed text-ink">
                    {trackedOrder.customer.deliveryAddress}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                    {formatPaymentMethodLabel(trackedOrder.paymentMethod)} Total
                  </p>
                  <p className="mt-1 font-sans text-base font-extrabold tabular-nums text-ink">
                    {trackedOrder.totals.totalBDT !== null
                      ? formatBDT(trackedOrder.totals.totalBDT)
                      : `Price TBA + ${formatBDT(trackedOrder.totals.deliveryChargeBDT)}`}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span
                      data-testid="track-payment-status"
                      className={cn(
                        "inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em]",
                        trackedOrder.paymentStatus === "verified"
                          ? "bg-storm text-cyan"
                          : trackedOrder.paymentStatus === "rejected"
                            ? "bg-danger/15 text-danger"
                            : "bg-bone text-ink-soft",
                      )}
                    >
                      {formatPaymentStatusLabel(
                        trackedOrder.paymentStatus,
                        trackedOrder.paymentMethodCode ?? trackedOrder.paymentMethod,
                      )}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    Stock Deducted: {trackedOrder.stockDeducted ? "Yes (Confirmed)" : "No (Awaiting Admin Confirmation)"}
                  </p>
                </div>
              </div>

              {/* Itemized Jerseys */}
              <div className="mt-6">
                <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-muted">
                  Ordered Jerseys ({trackedOrder.totals.itemCount})
                </h3>
                <ul className="mt-3 divide-y divide-line/35">
                  {trackedOrder.items.map((item) => {
                    const hasPrint = Boolean(
                      item.customPrint?.name || item.customPrint?.number,
                    );
                    return (
                      <li
                        key={item.lineKey}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex items-center gap-3">
                          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-deep">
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
                                  uid={`track-item-${item.lineKey}`}
                                  colourway={item.colourway}
                                  view={hasPrint ? "back" : "front"}
                                  customName={item.customPrint?.name}
                                  customNumber={item.customPrint?.number}
                                />
                              </div>
                            )}
                          </div>
                          <div>
                            <p className="font-sans text-sm font-bold text-ink">
                              {item.name}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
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
                        <p className="font-sans text-xs font-extrabold text-ink sm:text-sm">
                          {item.lineSubtotalBDT !== null
                            ? formatBDT(item.lineSubtotalBDT)
                            : "Price TBA (Concept)"}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </motion.div>
          ) : null}
        </div>
      </Container>
    </div>
  );
}

export default TrackOrderClient;
