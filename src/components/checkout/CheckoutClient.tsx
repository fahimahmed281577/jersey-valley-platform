"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/cart/CartProvider";
import { CartBundleProgressBar } from "@/components/cart/CartBundleProgressBar";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { computeCartPromotions } from "@/lib/promotions";
import type { CouponValidationPreview } from "@/types/sales-pack";
import {
  CheckoutPaymentSection,
  type UploadedPaymentProofState,
} from "@/components/checkout/CheckoutPaymentSection";
import { JerseyMock } from "@/components/home/JerseyMock";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { Field } from "@/components/ui/Field";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/cn";
import { trackInitiateCheckout, trackPurchase } from "@/lib/analytics";
import {
  DELIVERY_ZONES,
  getDeliveryZoneLabel,
  type DeliveryZone,
} from "@/lib/delivery";
import { formatBDT } from "@/lib/money";
import {
  formatPaymentMethodLabel,
  isManualMfsMethod,
  isValidTrxId,
  normalizeTrxId,
  type PaymentMethodCode,
} from "@/lib/payment-config";
import {
  isValidBangladeshPhone,
  normalizeBangladeshPhone,
  validateGuestCheckoutCustomer,
} from "@/lib/validation";
import type { OrderReceipt } from "@/types/order";
import {
  useAuthoritativeCartValidation,
} from "@/lib/cart-validation-client";
import {
  saveSubmittedOrderReceipt,
  buildOrderTrackingHref,
} from "@/lib/order-receipt-storage";

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `jv-idem-${crypto.randomUUID()}`;
  }
  return `jv-idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CheckoutClient() {
  const router = useRouter();
  const {
    cartId,
    createdAt,
    expiresAt,
    items,
    itemCount,
    deliveryZone,
    deliveryChargeBDT,
    subtotalBDT,
    totalBDT,
    isConceptualMode,
    isHydrated,
    setDeliveryZone,
    clearCart,
  } = useCart();

  const [customerName, setCustomerName] = useState("");
  const [orderPhone, setOrderPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");

  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        | "customerName"
        | "orderPhone"
        | "deliveryZone"
        | "deliveryAddress"
        | "deliveryNotes"
        | "paymentSenderNumber"
        | "paymentTrxId"
        | "paymentScreenshot",
        string
      >
    >
  >({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodCode>("COD");
  const [paymentSenderNumber, setPaymentSenderNumber] = useState("");
  const [paymentTrxId, setPaymentTrxId] = useState("");
  const [uploadedProof, setUploadedProof] =
    useState<UploadedPaymentProofState | null>(null);
  const [serverError, setServerError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef(false);

  // Promo code state (server-verified via POST /api/coupons/validate)
  const siteSettings = useSiteSettings();
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] =
    useState<CouponValidationPreview | null>(null);
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);

  // Deterministic idempotency key per cart state to prevent duplicate submissions
  const idempotencyKey = useMemo(
    () => generateIdempotencyKey(),
    // Regenerate only if cartId or item lineKeys/quantities change
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cartId, items.length, itemCount, deliveryZone],
  );

  // Persistent per-tab checkout draft session token for abandoned checkout recovery
  const draftSessionTokenRef = useRef<string>("");
  useEffect(() => {
    if (typeof window === "undefined") return;
    const storageKey = "jv_checkout_draft_token";
    try {
      let existing = window.sessionStorage.getItem(storageKey)?.trim() ?? "";
      if (existing.length < 8) {
        existing =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? `jv-draft-${crypto.randomUUID()}`
            : `jv-draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem(storageKey, existing);
      }
      draftSessionTokenRef.current = existing;
    } catch {
      draftSessionTokenRef.current = `jv-draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
  }, []);

  // Silent debounced (~1.5s) abandoned checkout draft capture once a valid 11-digit BD phone is entered
  useEffect(() => {
    if (!isHydrated || isSubmitting || items.length === 0) return;
    if (!isValidBangladeshPhone(orderPhone)) return;
    const token = draftSessionTokenRef.current;
    if (!token || token.length < 8) return;

    const timer = window.setTimeout(() => {
      if (submitLockRef.current) return;
      void fetch("/api/checkout/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify({
          sessionToken: token,
          fullName: customerName.trim(),
          phone: normalizeBangladeshPhone(orderPhone),
          address: deliveryAddress.trim(),
          city: getDeliveryZoneLabel(deliveryZone),
          subtotalBDT: subtotalBDT ?? 0,
          cartItems: items.map((item) => ({
            productId: item.productId,
            name: item.name,
            size: item.size,
            quantity: item.quantity,
            unitPriceBDT: item.unitPriceBDT ?? 0,
            customName: item.customPrint?.name || undefined,
            customNumber: item.customPrint?.number || undefined,
          })),
        }),
      }).catch(() => {
        // Silent: never interrupt checkout
      });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    isHydrated,
    isSubmitting,
    customerName,
    orderPhone,
    deliveryAddress,
    deliveryZone,
    items,
    subtotalBDT,
  ]);

  // Use authoritative cart validation (JV-FIN-003)
  const {
    status,
    mode,
    priceChanges,
    warnings,
    unavailableMessage,
    authoritativeSubtotalBDT,
    authoritativeDeliveryChargeBDT,
    authoritativeTotalBDT,
    revalidateNow,
    getValidationForItem,
  } = useAuthoritativeCartValidation({
    isHydrated,
    expiresAt,
    deliveryZone,
    items,
    onExpired: clearCart,
  });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    setServerError("");

    // Client-side validation first
    const check = validateGuestCheckoutCustomer({
      customerName,
      orderPhone,
      deliveryZone,
      deliveryAddress,
      deliveryNotes,
    });

    if (!check.valid) {
      setFieldErrors(check.errors);
      const firstInvalidId = check.errors.customerName
        ? "checkout-customer-name"
        : check.errors.orderPhone
          ? "checkout-order-phone"
          : check.errors.deliveryAddress
            ? "checkout-delivery-address"
            : check.errors.deliveryNotes
              ? "checkout-delivery-notes"
              : null;
      if (firstInvalidId) {
        document.getElementById(firstInvalidId)?.focus();
      }
      return;
    }

    // Manual bKash / Nagad client-side validation
    if (isManualMfsMethod(paymentMethod)) {
      const mfsErrors: Partial<
        Record<
          "paymentSenderNumber" | "paymentTrxId" | "paymentScreenshot",
          string
        >
      > = {};
      if (!paymentSenderNumber.trim() || !isValidBangladeshPhone(paymentSenderNumber)) {
        mfsErrors.paymentSenderNumber =
          "Enter the 11-digit Bangladesh mobile number used to send the payment.";
      }
      if (!paymentTrxId.trim() || !isValidTrxId(paymentTrxId)) {
        mfsErrors.paymentTrxId =
          "Enter a valid alphanumeric Transaction ID (6–24 characters).";
      }
      if (!uploadedProof?.screenshotUrl) {
        mfsErrors.paymentScreenshot =
          "Upload your payment confirmation screenshot before placing your order.";
      }
      if (Object.keys(mfsErrors).length > 0) {
        setFieldErrors(mfsErrors);
        const firstMfsId = mfsErrors.paymentSenderNumber
          ? "checkout-payment-sender"
          : mfsErrors.paymentTrxId
            ? "checkout-payment-trxid"
            : "checkout-payment-screenshot";
        document.getElementById(firstMfsId)?.focus();
        return;
      }
    }

    setFieldErrors({});
    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey,
          draftSessionToken: draftSessionTokenRef.current || undefined,
          couponCode: appliedCoupon?.code || undefined,
          cartId,
          cartCreatedAt: createdAt,
          cartExpiresAt: expiresAt,
          customer: {
            customerName,
            orderPhone,
            deliveryZone,
            deliveryAddress,
            deliveryNotes,
          },
          paymentMethod,
          ...(isManualMfsMethod(paymentMethod) && uploadedProof
            ? {
                paymentProof: {
                  senderNumber: normalizeBangladeshPhone(paymentSenderNumber),
                  trxId: normalizeTrxId(paymentTrxId),
                  screenshotUrl: uploadedProof.screenshotUrl,
                },
              }
            : {}),
          items: items.map((item) => ({
            productId: item.productId,
            slug: item.slug,
            size: item.size,
            quantity: item.quantity,
            customPrint: item.customPrint,
          })),
        }),
      });

      const data = (await response.json()) as {
        receipt?: OrderReceipt;
        error?: string;
        fieldErrors?: Record<string, string>;
      };

      if (!response.ok || !data.receipt) {
        if (data.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        }
        setServerError(
          data.error ?? "Unable to process your request. Please check your details.",
        );
        submitLockRef.current = false;
        setIsSubmitting(false);
        return;
      }

      // Store receipt using JV-FIN-004 helpers: sessionStorage only for live orders,
      // localStorage only for genuine demo previews (JV-DEMO-*)
      saveSubmittedOrderReceipt(data.receipt);

      trackPurchase({
        orderRef: data.receipt.orderNumber,
        value: data.receipt.totals.totalBDT,
        numItems: data.receipt.totals.itemCount,
        contentIds: data.receipt.items.map((item) => item.productId),
        isDemoMode: data.receipt.isDemonstrationPreview,
      });

      clearCart();
      router.push(buildOrderTrackingHref(data.receipt.orderNumber));
    } catch {
      setServerError(
        "A network error occurred while submitting your order. Please try again.",
      );
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  }

  // Use authoritative totals from validation when available
  const displaySubtotalBDT = authoritativeSubtotalBDT ?? subtotalBDT;
  const displayDeliveryChargeBDT = authoritativeDeliveryChargeBDT ?? deliveryChargeBDT;
  const displayTotalBDT = authoritativeTotalBDT ?? totalBDT;

  const initiateCheckoutFiredRef = useRef(false);
  useEffect(() => {
    if (
      initiateCheckoutFiredRef.current ||
      !isHydrated ||
      items.length === 0
    ) {
      return;
    }
    initiateCheckoutFiredRef.current = true;
    trackInitiateCheckout({
      value: displaySubtotalBDT,
      numItems: itemCount,
      contentIds: items.map((item) => item.productId),
      isDemoMode: isConceptualMode || mode === "conceptual_demo",
    });
  }, [
    isHydrated,
    items,
    itemCount,
    displaySubtotalBDT,
    isConceptualMode,
    mode,
  ]);

  return (
    <div className="bg-white pb-14">
      {/* Dark Storm Green Editorial Header */}
      <section
        aria-labelledby="checkout-page-heading"
        className="relative isolate overflow-hidden bg-ink-deep py-10 text-white sm:py-14"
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span
                aria-hidden="true"
                className="mb-3 block h-1.5 w-14 rounded-full bg-cyan"
              />
              <h1
                id="checkout-page-heading"
                className="font-display text-[clamp(2.5rem,5.5vw,4.25rem)] uppercase leading-[0.9] tracking-[-0.02em] text-white -skew-x-6"
              >
                GUEST <span className="text-cyan">CHECKOUT</span>
              </h1>
              <p className="mt-2.5 text-sm text-white/85 sm:text-base">
                No account or login required · Cash on Delivery across Sylhet & Bangladesh.
              </p>
            </div>

            <Link
              href="/cart"
              className="text-xs font-bold uppercase tracking-[0.08em] text-cyan underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
            >
              ← Back to Cart
            </Link>
          </div>
        </Container>
      </section>

      <Container className="pt-8 sm:pt-10">
        {/* Conceptual Demo Mode Banner */}
        {isConceptualMode ? (
          <div
            role="note"
            aria-label="Conceptual Demo Mode Notice"
            className="mb-8 rounded-2xl border border-storm/30 bg-ink-deep p-4 text-white sm:p-5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-cyan px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-storm">
                Conceptual Demo Mode
              </span>
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-white/80">
                UI Demonstration Only — No Real Financial Order Created
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-white/85 sm:text-sm">
              Real product catalogue prices and stock quantities have not yet been seeded in Supabase PostgreSQL. Submitting this form demonstrates the complete Guest Checkout, Server Validation, Sylhet Delivery Charge calculation (
              <strong className="text-cyan">
                {formatBDT(70)} Inside Sylhet / {formatBDT(120)} Outside Sylhet
              </strong>
              ), and Order Confirmation & Tracking preview without creating a real commercial order or inventing product prices.
            </p>
          </div>
        ) : null}

        {/* Authoritative Cart Validation Alerts (JV-FIN-003) */}
        {status === "expired" && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-danger bg-danger/10 p-4 text-sm font-semibold text-danger"
          >
            <p className="font-bold">Cart Expired</p>
            <p className="mt-1">{warnings[0] || "Your guest cart expired after 7 days and has been cleared."}</p>
          </div>
        )}

        {status === "unavailable" && unavailableMessage && (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm text-ink"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p>{unavailableMessage}</p>
              <button
                type="button"
                onClick={revalidateNow}
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-3 text-xs font-bold uppercase tracking-[0.08em] text-cyan transition-colors hover:bg-storm/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Retry Validation
              </button>
            </div>
          </div>
        )}

        {priceChanges.length > 0 && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-cyan/50 bg-cyan/10 p-4 text-sm text-ink"
          >
            <p className="font-bold text-cyan">Price Updates Detected</p>
            <ul className="mt-2 list-disc list-inside space-y-1">
              {priceChanges.map((change) => (
                <li key={change.lineKey}>
                  <span className="font-medium">{change.name}</span> ({change.size}):{" "}
                  {formatBDT(change.previousUnitPriceBDT)} →{" "}
                  <span className="font-bold text-cyan">{formatBDT(change.currentUnitPriceBDT)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              Server-authoritative prices have been applied to your cart.
            </p>
          </div>
        )}

        {warnings.length > 0 && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm text-ink"
          >
            <p className="font-bold text-warning">Stock & Availability Notices</p>
            <ul className="mt-2 list-disc list-inside space-y-1">
              {warnings.map((warning, idx) => (
                <li key={idx}>{warning}</li>
              ))}
            </ul>
          </div>
        )}

        {!isHydrated ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Skeleton className="h-96 w-full rounded-2xl" />
            </div>
            <div className="lg:col-span-5">
              <Skeleton className="h-96 w-full rounded-2xl" />
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="jv-state-enter flex flex-col items-center justify-center rounded-2xl border border-line/50 bg-bone/35 px-6 py-16 text-center">
            <h2 className="font-display text-3xl uppercase tracking-tight text-ink -skew-x-6">
              YOUR CART IS EMPTY
            </h2>
            <p className="mt-2.5 max-w-md text-sm leading-relaxed text-muted sm:text-base">
              Add at least one jersey to your cart before proceeding to Guest Checkout.
            </p>
            <ButtonLink
              href="/shop"
              variant="primary"
              size="lg"
              className="jv-press mt-6 font-bold uppercase tracking-[0.08em]"
            >
              EXPLORE JERSEYS
            </ButtonLink>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start"
          >
            {/* LEFT COLUMN: Guest Contact, Delivery Location & Address */}
            <div className="flex flex-col gap-6 lg:col-span-7">
              {serverError ? (
                <div
                  key={serverError}
                  role="alert"
                  className="jv-feedback-enter rounded-xl border border-danger bg-danger/10 p-4 text-sm font-semibold text-danger"
                >
                  {serverError}
                </div>
              ) : null}

              {/* Step 1: Guest Contact Details */}
              <div className="rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6">
                <div className="flex items-center gap-2.5 border-b border-line/40 pb-3.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-storm font-display text-xs text-cyan">
                    01
                  </span>
                  <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
                    CUSTOMER CONTACT DETAILS
                  </h2>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Field
                    id="checkout-customer-name"
                    name="customerName"
                    label="Full Name *"
                    placeholder="Enter your full name"
                    value={customerName}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (fieldErrors.customerName) {
                        setFieldErrors((prev) => ({ ...prev, customerName: undefined }));
                      }
                    }}
                    error={fieldErrors.customerName}
                    required
                  />

                  <Field
                    id="checkout-order-phone"
                    name="orderPhone"
                    type="tel"
                    inputMode="tel"
                    label="Phone Number (order_phone) *"
                    placeholder="017XXXXXXXX"
                    value={orderPhone}
                    onChange={(e) => {
                      setOrderPhone(e.target.value);
                      if (fieldErrors.orderPhone) {
                        setFieldErrors((prev) => ({ ...prev, orderPhone: undefined }));
                      }
                    }}
                    error={fieldErrors.orderPhone}
                    hint="Used for delivery coordination and tracking your order on /track-order."
                    required
                  />
                </div>
              </div>

              {/* Step 2: Delivery Zone & Address */}
              <div className="rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6">
                <div className="flex items-center gap-2.5 border-b border-line/40 pb-3.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-storm font-display text-xs text-cyan">
                    02
                  </span>
                  <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
                    DELIVERY LOCATION & ADDRESS
                  </h2>
                </div>

                {/* Confirmed Sylhet Delivery Zone Radio Cards */}
                <fieldset className="mt-5">
                  <legend className="text-sm font-medium text-ink">
                    Select Delivery Zone *
                  </legend>
                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {DELIVERY_ZONES.map((zone) => {
                      const selected = deliveryZone === zone.id;
                      const radioId = `checkout-zone-${zone.id}`;
                      return (
                        <label
                          key={zone.id}
                          htmlFor={radioId}
                          className={cn(
                            "jv-press flex cursor-pointer flex-col justify-between rounded-xl border p-4 focus-within:ring-2 focus-within:ring-accent-text",
                            selected
                              ? "border-storm bg-storm text-white shadow-xs ring-2 ring-cyan/40"
                              : "border-line-strong/60 bg-bone/30 text-ink hover:border-storm",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <input
                                id={radioId}
                                type="radio"
                                name="deliveryZone"
                                value={zone.id}
                                checked={selected}
                                onChange={() =>
                                  setDeliveryZone(zone.id as DeliveryZone)
                                }
                                className="h-4 w-4 accent-cyan"
                              />
                              <span className="font-sans text-sm font-bold">
                                {zone.label}
                              </span>
                            </div>
                            <span
                              className={cn(
                                "rounded px-2 py-0.5 text-sm font-extrabold",
                                selected
                                  ? "bg-cyan text-storm"
                                  : "bg-bone text-ink",
                              )}
                            >
                              {formatBDT(zone.chargeBDT)}
                            </span>
                          </div>
                          <p
                            className={cn(
                              "mt-2 text-xs leading-normal",
                              selected ? "text-white/80" : "text-muted",
                            )}
                          >
                            {zone.description}
                          </p>
                        </label>
                      );
                    })}
                  </div>
                  {fieldErrors.deliveryZone ? (
                    <p role="alert" className="mt-1.5 text-sm text-danger">
                      {fieldErrors.deliveryZone}
                    </p>
                  ) : null}
                </fieldset>

                {/* Full Delivery Address Textarea */}
                <div className="mt-5 flex flex-col gap-1.5">
                  <label
                    htmlFor="checkout-delivery-address"
                    className="text-sm font-medium text-ink"
                  >
                    Full Delivery Address *
                  </label>
                  <textarea
                    id="checkout-delivery-address"
                    name="deliveryAddress"
                    rows={3}
                    value={deliveryAddress}
                    onChange={(e) => {
                      setDeliveryAddress(e.target.value);
                      if (fieldErrors.deliveryAddress) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          deliveryAddress: undefined,
                        }));
                      }
                    }}
                    placeholder="House / Road / Area / Upazila / District (e.g. Zindabazar, Sylhet)"
                    aria-invalid={fieldErrors.deliveryAddress ? true : undefined}
                    aria-describedby={
                      fieldErrors.deliveryAddress
                        ? "checkout-delivery-address-error"
                        : "checkout-delivery-address-hint"
                    }
                    required
                    className={cn(
                      "jv-input rounded-md border bg-white p-3 text-base text-ink placeholder:text-placeholder focus:outline-none focus:ring-2",
                      fieldErrors.deliveryAddress
                        ? "border-danger focus:border-danger focus:ring-danger/40"
                        : "border-line-strong focus:border-accent-text focus:ring-accent-text",
                    )}
                  />
                  {fieldErrors.deliveryAddress ? (
                    <p
                      id="checkout-delivery-address-error"
                      role="alert"
                      className="jv-feedback-enter text-sm font-medium text-danger"
                    >
                      {fieldErrors.deliveryAddress}
                    </p>
                  ) : (
                    <p
                      id="checkout-delivery-address-hint"
                      className="text-xs text-muted"
                    >
                      Include house/building, street, locality, and district for accurate courier dispatch.
                    </p>
                  )}
                </div>

                {/* Optional Delivery Notes */}
                <div className="mt-4">
                  <Field
                    id="checkout-delivery-notes"
                    name="deliveryNotes"
                    label="Delivery Notes (Optional)"
                    placeholder="Landmark or preferred delivery time"
                    value={deliveryNotes}
                    onChange={(e) => setDeliveryNotes(e.target.value)}
                    error={fieldErrors.deliveryNotes}
                  />
                </div>
              </div>

              {/* Step 3: Payment Method & Order Lifecycle Info */}
              <CheckoutPaymentSection
                isDemoMode={isConceptualMode || mode === "conceptual_demo"}
                paymentMethod={paymentMethod}
                onPaymentMethodChange={(nextMethod) => {
                  setPaymentMethod(nextMethod);
                  setFieldErrors((prev) => ({
                    ...prev,
                    paymentSenderNumber: undefined,
                    paymentTrxId: undefined,
                    paymentScreenshot: undefined,
                  }));
                }}
                senderNumber={paymentSenderNumber}
                onSenderNumberChange={(val) => {
                  setPaymentSenderNumber(val);
                  if (fieldErrors.paymentSenderNumber) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      paymentSenderNumber: undefined,
                    }));
                  }
                }}
                trxId={paymentTrxId}
                onTrxIdChange={(val) => {
                  setPaymentTrxId(val);
                  if (fieldErrors.paymentTrxId) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      paymentTrxId: undefined,
                    }));
                  }
                }}
                uploadedProof={uploadedProof}
                onProofChange={(nextProof) => {
                  setUploadedProof(nextProof);
                  if (fieldErrors.paymentScreenshot) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      paymentScreenshot: undefined,
                    }));
                  }
                }}
                fieldErrors={fieldErrors}
                itemCount={itemCount}
                deliveryZone={deliveryZone}
                displayDeliveryChargeBDT={displayDeliveryChargeBDT}
                displayTotalBDT={displayTotalBDT}
              />
            </div>

            {/* RIGHT COLUMN: Order Summary & Submit Button */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-line/50 bg-bone/45 p-5 shadow-xs sm:p-6">
                <div className="flex items-center justify-between border-b border-line/40 pb-3.5">
                  <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
                    YOUR ORDER SUMMARY
                  </h2>
                  <span className="rounded-md bg-storm px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-cyan">
                    {itemCount} {itemCount === 1 ? "Jersey" : "Jerseys"}
                  </span>
                </div>

                {/* Itemized List */}
                <ul className="mt-4 flex max-h-96 flex-col gap-3 overflow-y-auto pr-1">
                  {items.map((item) => {
                    const hasPrint = Boolean(
                      item.customPrint?.name || item.customPrint?.number,
                    );
                    const validation = getValidationForItem(item.lineKey);
                    const displayUnitPrice = validation?.currentUnitPriceBDT ?? item.unitPriceBDT;
                    const lineTotal =
                      displayUnitPrice !== null
                        ? displayUnitPrice * item.quantity
                        : null;
                    return (
                      <li
                        key={item.lineKey}
                        className="flex items-start gap-3 rounded-xl border border-line/40 bg-white p-3"
                      >
                        <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-deep p-1.5">
                          <JerseyMock
                            uid={`checkout-item-${item.lineKey}`}
                            colourway={item.colourway}
                            view={hasPrint ? "back" : "front"}
                            customName={item.customPrint?.name}
                            customNumber={item.customPrint?.number}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-sans text-sm font-bold leading-snug text-ink">
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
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
                                {item.customPrint?.name || "—"} #{item.customPrint?.number || "—"}
                              </span>
                            ) : null}
                            {validation?.stockStatus === "oos" && (
                              <span className="rounded bg-danger/10 px-2 py-0.5 text-[11px] font-bold text-danger">
                                OUT OF STOCK
                              </span>
                            )}
                            {validation?.stockStatus === "low" && (
                              <span className="rounded bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
                                LOW STOCK
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-sans text-xs font-extrabold text-ink sm:text-sm">
                            {lineTotal !== null ? formatBDT(lineTotal) : "Price TBA"}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Dynamic Bundle & Free Delivery Progress Bar */}
                {!isConceptualMode && itemCount > 0 ? (
                  <div className="mt-4">
                    <CartBundleProgressBar
                      itemCount={itemCount}
                      subtotalBDT={displaySubtotalBDT ?? 0}
                      baseDeliveryChargeBDT={displayDeliveryChargeBDT}
                    />
                  </div>
                ) : null}

                {/* Promo / Coupon Code Input */}
                {!isConceptualMode && displaySubtotalBDT !== null ? (
                  <div className="mt-4 rounded-xl border border-line/40 bg-white p-3.5">
                    <label
                      htmlFor="checkout-coupon-code"
                      className="block text-[11px] font-bold uppercase tracking-[0.06em] text-muted"
                    >
                      Have a Promo Code?
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="checkout-coupon-code"
                        type="text"
                        value={couponInput}
                        onChange={(e) => {
                          setCouponInput(e.target.value.toUpperCase());
                          setCouponError("");
                        }}
                        placeholder="e.g. WELCOME10"
                        className="h-9 min-w-0 flex-1 rounded-md border border-line-strong bg-white px-3 font-mono text-xs font-bold uppercase text-ink placeholder:text-muted focus:border-storm focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={couponLoading || couponInput.trim().length < 3}
                        onClick={async () => {
                          const code = couponInput.trim().toUpperCase();
                          if (code.length < 3) return;
                          setCouponLoading(true);
                          setCouponError("");
                          try {
                            const bundleCalc = computeCartPromotions({
                              itemCount,
                              subtotalBDT: displaySubtotalBDT ?? 0,
                              baseDeliveryChargeBDT: displayDeliveryChargeBDT,
                              config: {
                                freeDeliveryMinQty:
                                  siteSettings.operations.freeDeliveryMinQty,
                                bundle2DiscountBdt:
                                  siteSettings.operations.bundle2DiscountBdt,
                                bundle3DiscountBdt:
                                  siteSettings.operations.bundle3DiscountBdt,
                              },
                            });
                            const res = await fetch("/api/coupons/validate", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                code,
                                subtotalAfterBundleBDT: Math.max(
                                  0,
                                  (displaySubtotalBDT ?? 0) -
                                    bundleCalc.bundleDiscountBDT,
                                ),
                                deliveryChargeBDT:
                                  bundleCalc.effectiveDeliveryChargeBDT,
                              }),
                            });
                            const data = (await res.json()) as {
                              ok?: boolean;
                              preview?: CouponValidationPreview;
                              error?: string;
                            };
                            if (!res.ok || !data.ok || !data.preview) {
                              setAppliedCoupon(null);
                              setCouponError(data.error || "Invalid promo code.");
                            } else {
                              setAppliedCoupon(data.preview);
                              setCouponError("");
                            }
                          } catch {
                            setCouponError("Could not validate promo code.");
                          } finally {
                            setCouponLoading(false);
                          }
                        }}
                        className="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-storm px-3.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {couponLoading ? "..." : "Apply"}
                      </button>
                    </div>
                    {appliedCoupon ? (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900">
                        <span>
                          <code>{appliedCoupon.code}</code> — {appliedCoupon.summary}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCoupon(null);
                            setCouponInput("");
                          }}
                          className="text-[11px] font-bold text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    ) : null}
                    {couponError ? (
                      <p className="mt-1.5 text-xs font-medium text-danger">
                        {couponError}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Totals Breakdown */}
                {(() => {
                  const promo =
                    !isConceptualMode && displaySubtotalBDT !== null
                      ? computeCartPromotions({
                          itemCount,
                          subtotalBDT: displaySubtotalBDT,
                          baseDeliveryChargeBDT: displayDeliveryChargeBDT,
                          config: {
                            freeDeliveryMinQty:
                              siteSettings.operations.freeDeliveryMinQty,
                            bundle2DiscountBdt:
                              siteSettings.operations.bundle2DiscountBdt,
                            bundle3DiscountBdt:
                              siteSettings.operations.bundle3DiscountBdt,
                          },
                        })
                      : null;
                  const bundleOff = promo?.bundleDiscountBDT ?? 0;
                  const couponOff = appliedCoupon?.couponDiscountBDT ?? 0;
                  const finalDelivery =
                    promo?.freeDeliveryUnlocked ||
                    appliedCoupon?.freeShippingApplied
                      ? 0
                      : displayDeliveryChargeBDT;
                  const finalComputedTotal =
                    displaySubtotalBDT !== null
                      ? Math.max(0, displaySubtotalBDT - bundleOff - couponOff) +
                        finalDelivery
                      : null;

                  return (
                    <dl className="mt-5 flex flex-col gap-2.5 border-t border-line/40 pt-4 text-sm">
                      <div className="flex items-center justify-between">
                        <dt className="font-medium text-muted">
                          Merchandise Subtotal
                        </dt>
                        <dd
                          key={`co-sub-${displaySubtotalBDT ?? "tba"}`}
                          className="jv-value-bump font-bold tabular-nums text-ink"
                        >
                          {displaySubtotalBDT !== null
                            ? formatBDT(displaySubtotalBDT)
                            : "Price TBA (Concept)"}
                        </dd>
                      </div>

                      {bundleOff > 0 ? (
                        <div className="flex items-center justify-between text-emerald-700">
                          <dt className="font-medium">Bundle Savings</dt>
                          <dd className="font-bold tabular-nums">
                            -{formatBDT(bundleOff)}
                          </dd>
                        </div>
                      ) : null}

                      {couponOff > 0 && appliedCoupon ? (
                        <div className="flex items-center justify-between text-emerald-700">
                          <dt className="font-medium">
                            Promo ({appliedCoupon.code})
                          </dt>
                          <dd className="font-bold tabular-nums">
                            -{formatBDT(couponOff)}
                          </dd>
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between">
                        <dt className="font-medium text-muted">
                          Delivery Charge ({getDeliveryZoneLabel(deliveryZone)})
                        </dt>
                        <dd
                          key={`co-del-${finalDelivery}`}
                          className="jv-value-bump font-bold tabular-nums text-ink"
                        >
                          {finalDelivery === 0 ? (
                            <span className="text-emerald-700">FREE</span>
                          ) : (
                            formatBDT(finalDelivery)
                          )}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between">
                        <dt className="font-medium text-muted">Payment Method</dt>
                        <dd className="font-bold text-ink">
                          {formatPaymentMethodLabel(paymentMethod)}
                        </dd>
                      </div>

                      <div className="mt-2 flex items-baseline justify-between border-t border-line/40 pt-3">
                        <dt className="font-display text-lg uppercase tracking-tight text-ink -skew-x-6">
                          Final Order Total
                        </dt>
                        <dd
                          key={`co-tot-${finalComputedTotal ?? "tba"}-${finalDelivery}`}
                          className="jv-value-bump text-right font-sans text-lg font-extrabold tabular-nums text-ink"
                        >
                          {finalComputedTotal !== null ? (
                            formatBDT(finalComputedTotal)
                          ) : (
                            <span>
                              Price TBA + {formatBDT(displayDeliveryChargeBDT)}
                              <span className="block text-[11px] font-medium text-muted">
                                Conceptual Demo Mode
                              </span>
                            </span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  );
                })()}

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  aria-busy={isSubmitting}
                  className="jv-press mt-6 inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-lg bg-cyan px-6 text-sm font-bold uppercase tracking-[0.08em] text-storm shadow-xs hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {isSubmitting ? (
                    <span className="jv-spinner" aria-hidden="true" />
                  ) : null}
                  <span>
                    {isSubmitting
                      ? "PREPARING ORDER..."
                      : isConceptualMode
                        ? "PREVIEW ORDER CONFIRMATION (DEMO MODE)"
                        : `PLACE ORDER (${formatPaymentMethodLabel(paymentMethod).toUpperCase()})`}
                  </span>
                </button>

                <p className="mt-3 text-center text-[11px] leading-normal text-muted">
                  {isConceptualMode
                    ? "Conceptual Demo Mode: Generates a complete Order Summary & order_phone tracking preview without creating a real commercial charge."
                    : "Your order will be placed with status 'Order Placed' and confirmed via phone."}
                </p>
              </div>
            </div>
          </form>
        )}
      </Container>
    </div>
  );
}

export default CheckoutClient;