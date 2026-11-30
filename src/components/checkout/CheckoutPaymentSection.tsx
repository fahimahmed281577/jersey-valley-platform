"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { Field } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import {
  compressPaymentScreenshot,
  formatFileSize,
} from "@/lib/compress-image";
import { getDeliveryZoneLabel, type DeliveryZone } from "@/lib/delivery";
import { formatBDT } from "@/lib/money";
import {
  getAvailablePaymentMethods,
  type PaymentMethodCode,
} from "@/lib/payment-config";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";

export type UploadedPaymentProofState = {
  previewUrl: string;
  screenshotUrl: string;
  originalBytes: number;
  compressedBytes: number;
  fileName: string;
};

export type CheckoutPaymentSectionProps = {
  isDemoMode: boolean;
  paymentMethod: PaymentMethodCode;
  onPaymentMethodChange: (method: PaymentMethodCode) => void;
  senderNumber: string;
  onSenderNumberChange: (val: string) => void;
  trxId: string;
  onTrxIdChange: (val: string) => void;
  uploadedProof: UploadedPaymentProofState | null;
  onProofChange: (proof: UploadedPaymentProofState | null) => void;
  fieldErrors: Partial<
    Record<"paymentSenderNumber" | "paymentTrxId" | "paymentScreenshot", string>
  >;
  itemCount: number;
  deliveryZone: DeliveryZone;
  displayDeliveryChargeBDT: number;
  displayTotalBDT: number | null;
};

export function CheckoutPaymentSection({
  isDemoMode,
  paymentMethod,
  onPaymentMethodChange,
  senderNumber,
  onSenderNumberChange,
  trxId,
  onTrxIdChange,
  uploadedProof,
  onProofChange,
  fieldErrors,
  itemCount,
  deliveryZone,
  displayDeliveryChargeBDT,
  displayTotalBDT,
}: CheckoutPaymentSectionProps) {
  const prefersReducedMotion = useReducedMotion();
  const siteSettings = useSiteSettings();
  const availableMethods = getAvailablePaymentMethods(isDemoMode, {
    bkashNumber: siteSettings.operations.bkashNumber,
    bkashAccountType: siteSettings.operations.bkashAccountType,
    nagadNumber: siteSettings.operations.nagadNumber,
    nagadAccountType: siteSettings.operations.nagadAccountType,
  });
  const activeMethodConfig =
    availableMethods.find((m) => m.code === paymentMethod) ??
    availableMethods[0];

  const [copiedKey, setCopiedKey] = useState<"cod" | "mfs" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const copyTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const payableText =
    displayTotalBDT !== null
      ? formatBDT(displayTotalBDT)
      : `Price TBA + ${formatBDT(displayDeliveryChargeBDT)}`;

  function triggerCopy(text: string, key: "cod" | "mfs") {
    const markCopied = () => {
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 2200);
    };

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(markCopied);
    } else {
      markCopied();
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;

    setUploadError("");
    setUploading(true);
    try {
      const compressed = await compressPaymentScreenshot(selected);
      const formData = new FormData();
      formData.append("file", compressed.file);
      if (isDemoMode) {
        formData.append("demoMode", "true");
      }

      const res = await fetch("/api/orders/payment-proof", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        screenshotUrl?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.screenshotUrl) {
        setUploadError(
          data.error ?? "Failed to upload payment screenshot. Please try again.",
        );
        return;
      }

      onProofChange({
        previewUrl: compressed.previewUrl,
        screenshotUrl: data.screenshotUrl,
        originalBytes: compressed.originalBytes,
        compressedBytes: compressed.compressedBytes,
        fileName: compressed.file.name,
      });
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Could not process the selected screenshot image.",
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleRemoveProof() {
    setUploadError("");
    onProofChange(null);
  }

  return (
    <div className="rounded-2xl border border-line/50 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-storm font-display text-xs text-cyan">
            03
          </span>
          <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
            PAYMENT METHOD &amp; CONFIRMATION WORKFLOW
          </h2>
        </div>
        <span className="rounded-md bg-storm px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
          {activeMethodConfig.label}
        </span>
      </div>

      {/* Payment Method Selector */}
      <div
        role="radiogroup"
        aria-label="Select payment method"
        className={cn(
          "mt-4 grid grid-cols-1 gap-2.5",
          availableMethods.length === 2
            ? "sm:grid-cols-2"
            : availableMethods.length >= 3
              ? "sm:grid-cols-3"
              : "",
        )}
      >
        {availableMethods.map((method) => {
          const isSelected = paymentMethod === method.code;
          return (
            <button
              key={method.code}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`payment-option-${method.code.toLowerCase()}`}
              onClick={() => onPaymentMethodChange(method.code)}
              className={cn(
                "jv-press flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                isSelected
                  ? "border-storm bg-ink-deep text-white shadow-xs"
                  : "border-line/60 bg-bone/35 text-ink hover:border-storm/60 hover:bg-bone/65",
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-display text-base uppercase tracking-tight -skew-x-6">
                  {method.label}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                    isSelected
                      ? "border-cyan bg-cyan"
                      : "border-line-strong bg-white",
                  )}
                >
                  {isSelected ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-storm" />
                  ) : null}
                </span>
              </div>
              <span
                className={cn(
                  "mt-1 text-[11px] leading-snug",
                  isSelected ? "text-white/80" : "text-muted",
                )}
              >
                {method.tagline}
              </span>
            </button>
          );
        })}
      </div>

      {/* Dynamic Method Panel */}
      <AnimatePresence mode="wait" initial={false}>
        {paymentMethod === "COD" ? (
          <motion.div
            key="panel-cod"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
            className="mt-4"
          >
            {/* Highlighted COD Payable Card + One-Tap Copy Helper */}
            <div className="flex flex-col gap-3 rounded-xl border border-storm bg-ink-deep p-4 text-white sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
                  Payable Upon Delivery (COD)
                </p>
                <p className="mt-1 font-sans text-lg font-extrabold tabular-nums text-white sm:text-xl">
                  {payableText}
                </p>
                <p className="mt-0.5 text-xs text-white/75">
                  No advance online payment required. Pay in cash when your jersey arrives.
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
                <button
                  type="button"
                  data-testid="copy-payment-summary"
                  onClick={() => {
                    const summaryText = [
                      "Jersey Valley — Cash on Delivery Summary",
                      `Items: ${itemCount} ${itemCount === 1 ? "Jersey" : "Jerseys"}`,
                      `Zone: ${getDeliveryZoneLabel(deliveryZone)} (${displayDeliveryChargeBDT === 0 ? "FREE" : formatBDT(displayDeliveryChargeBDT)})`,
                      `Payable on Delivery: ${payableText}`,
                      "Payment Method: Cash on Delivery (COD)",
                    ].join("\n");
                    triggerCopy(summaryText, "cod");
                  }}
                  className={cn(
                    "jv-press inline-flex h-10 items-center justify-center gap-2 rounded-lg border px-3.5 text-xs font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                    copiedKey === "cod"
                      ? "border-cyan bg-cyan text-storm"
                      : "border-white/25 bg-white/10 text-white hover:border-cyan hover:text-cyan",
                  )}
                >
                  <span>{copiedKey === "cod" ? "Copied" : "Copy COD Summary"}</span>
                </button>
                <span role="status" aria-live="polite" className="sr-only">
                  {copiedKey === "cod"
                    ? "Cash on Delivery order summary copied to clipboard."
                    : ""}
                </span>
              </div>
            </div>

            {/* Visual 3-Step COD Micro-Guide */}
            <ol
              aria-label="Cash on Delivery order steps"
              className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3"
            >
              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    1
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Place Guest Order
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Submit your delivery details. Status starts as{" "}
                  <strong className="font-semibold text-ink">Order Placed</strong>.
                </p>
              </li>

              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    2
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Phone Verification
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Our team verifies your order by phone and confirms stock before dispatch.
                </p>
              </li>

              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    3
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Pay Cash on Delivery
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Inspect your parcel on arrival and pay the COD total directly to the courier.
                </p>
              </li>
            </ol>
          </motion.div>
        ) : (
          <motion.div
            key={`panel-${paymentMethod}`}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
            className="mt-4 space-y-4"
          >
            {/* Configured MFS Number + One-Tap Copy */}
            <div className="flex flex-col gap-3 rounded-xl border border-storm bg-ink-deep p-4 text-white sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
                    {activeMethodConfig.label} {activeMethodConfig.accountType ?? "Personal"} Number
                  </p>
                  {activeMethodConfig.isDemoPlaceholder ? (
                    <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-cyan">
                      Demo Placeholder
                    </span>
                  ) : null}
                </div>
                <p
                  data-testid="mfs-payment-number"
                  className="mt-1 font-mono text-lg font-extrabold tracking-wide text-white sm:text-xl"
                >
                  {activeMethodConfig.number}
                </p>
                <p className="mt-0.5 text-xs text-white/75">
                  Send exact total <strong className="text-cyan">{payableText}</strong> via{" "}
                  {activeMethodConfig.label} Send Money.
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
                <button
                  type="button"
                  data-testid="copy-mfs-number"
                  onClick={() => {
                    const copyable = (activeMethodConfig.number ?? "")
                      .replace(/\s*\(Demo\)/i, "")
                      .replace(/-/g, "");
                    triggerCopy(copyable, "mfs");
                  }}
                  className={cn(
                    "jv-press inline-flex h-10 items-center justify-center gap-2 rounded-lg border px-3.5 text-xs font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                    copiedKey === "mfs"
                      ? "border-cyan bg-cyan text-storm"
                      : "border-white/25 bg-white/10 text-white hover:border-cyan hover:text-cyan",
                  )}
                >
                  <span>{copiedKey === "mfs" ? "Copied" : "Copy Number"}</span>
                </button>
                <span role="status" aria-live="polite" className="sr-only">
                  {copiedKey === "mfs"
                    ? `${activeMethodConfig.label} payment number copied to clipboard.`
                    : ""}
                </span>
              </div>
            </div>

            {/* 3-Step Manual MFS Micro-Guide */}
            <ol
              aria-label={`${activeMethodConfig.label} payment instructions`}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
            >
              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    1
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Send Money
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Send <strong className="font-semibold text-ink">{payableText}</strong> to the{" "}
                  {activeMethodConfig.label} number above.
                </p>
              </li>

              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    2
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Copy TrxID
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Enter your sender mobile number and the Transaction ID from your SMS/app.
                </p>
              </li>

              <li className="rounded-xl border border-line/45 bg-bone/35 p-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-storm text-[10px] font-extrabold text-cyan">
                    3
                  </span>
                  <span className="text-xs font-bold uppercase tracking-[0.05em] text-ink">
                    Upload Screenshot
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  Attach your payment confirmation screenshot for Admin verification.
                </p>
              </li>
            </ol>

            {/* Sender Number + TrxID Inputs */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                id="checkout-payment-sender"
                name="paymentSenderNumber"
                type="tel"
                inputMode="tel"
                label={`${activeMethodConfig.label} Sender Number *`}
                placeholder="017XXXXXXXX"
                value={senderNumber}
                onChange={(e) => onSenderNumberChange(e.target.value)}
                error={fieldErrors.paymentSenderNumber}
                hint="11-digit mobile number you sent from."
                required
              />

              <Field
                id="checkout-payment-trxid"
                name="paymentTrxId"
                type="text"
                label="Transaction ID (TrxID) *"
                placeholder="e.g. BKA89X72PQ"
                value={trxId}
                onChange={(e) => onTrxIdChange(e.target.value.toUpperCase())}
                error={fieldErrors.paymentTrxId}
                hint="6–24 alphanumeric characters."
                required
              />
            </div>

            {/* Screenshot Dropzone / Preview */}
            <div>
              <label
                htmlFor="checkout-payment-screenshot"
                className="block text-xs font-bold uppercase tracking-[0.06em] text-ink"
              >
                Payment Confirmation Screenshot *
              </label>

              {!uploadedProof ? (
                <div className="mt-1.5 rounded-xl border-2 border-dashed border-line-strong bg-bone/30 p-4 text-center">
                  <input
                    ref={fileInputRef}
                    id="checkout-payment-screenshot"
                    name="paymentScreenshot"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleFileSelect}
                    disabled={uploading}
                    className="sr-only"
                  />
                  <label
                    htmlFor="checkout-payment-screenshot"
                    className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg bg-storm px-4 text-xs font-bold uppercase tracking-[0.06em] text-cyan hover:bg-ink-soft"
                  >
                    {uploading ? "Compressing & Uploading..." : "Choose Screenshot"}
                  </label>
                  <p className="mt-2 text-[11px] text-muted">
                    JPG, PNG, or WebP · Automatically compressed under 300 KB before upload.
                  </p>
                </div>
              ) : (
                <div
                  data-testid="payment-proof-preview"
                  className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-storm/40 bg-bone/35 p-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={uploadedProof.previewUrl}
                      alt="Uploaded payment confirmation preview"
                      className="h-14 w-14 shrink-0 rounded-lg border border-line/50 object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-ink">
                        {uploadedProof.fileName}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Compressed: {formatFileSize(uploadedProof.originalBytes)} →{" "}
                        <strong className="text-ink">
                          {formatFileSize(uploadedProof.compressedBytes)}
                        </strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemoveProof}
                    className="rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-[0.05em] text-danger hover:bg-danger/10"
                  >
                    Change / Remove
                  </button>
                </div>
              )}

              {uploadError || fieldErrors.paymentScreenshot ? (
                <p role="alert" className="mt-1.5 text-xs font-semibold text-danger">
                  {uploadError || fieldErrors.paymentScreenshot}
                </p>
              ) : null}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default CheckoutPaymentSection;
