"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/money";
import type { PaymentStatus } from "@/lib/payment-config";
import type { OrderCourierInfo } from "@/types/operations";

const MANUAL_COURIERS = ["Steadfast", "Pathao", "RedX", "Sundarban"] as const;

type Props = {
  orderId: string;
  paymentStatus: PaymentStatus;
  totalBDT: number;
  initialCourier: OrderCourierInfo;
  steadfastConfigured: boolean;
  canManageOrders: boolean;
  writesEnabled: boolean;
};

export function AdminOrderCourierPanel({
  orderId,
  paymentStatus,
  totalBDT,
  initialCourier,
  steadfastConfigured,
  canManageOrders,
  writesEnabled,
}: Props) {
  const router = useRouter();
  const [courier, setCourier] = useState<OrderCourierInfo>(initialCourier);
  const [manualCourier, setManualCourier] = useState<string>(
    initialCourier.courierName || "Steadfast",
  );
  const [manualTracking, setManualTracking] = useState<string>(
    initialCourier.courierTrackingCode || "",
  );
  const [markShipped, setMarkShipped] = useState(true);
  const [busyMode, setBusyMode] = useState<"steadfast" | "manual" | "refresh" | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const isBooked = Boolean(courier.courierTrackingCode);
  const codAmount = paymentStatus === "verified" ? 0 : totalBDT;

  async function handleCopyTracking() {
    if (!courier.courierTrackingCode) return;
    try {
      await navigator.clipboard.writeText(courier.courierTrackingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  async function submitCourierAction(
    mode: "steadfast" | "manual" | "refresh",
    extra?: { courierName?: string; trackingCode?: string },
  ) {
    if (!canManageOrders || !writesEnabled || busyMode) return;
    setBusyMode(mode);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/courier`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          markShipped,
          ...extra,
        }),
      });
      const data = (await res.json()) as {
        courier?: OrderCourierInfo;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.courier) {
        setFeedback({
          tone: "error",
          text: data.message || data.error || "Courier action failed.",
        });
        return;
      }

      setCourier(data.courier);
      setManualCourier(data.courier.courierName || "Steadfast");
      setManualTracking(data.courier.courierTrackingCode || "");
      setFeedback({
        tone: "ok",
        text:
          mode === "refresh"
            ? `Status refreshed: ${data.courier.courierStatus ?? "updated"}`
            : `Saved ${data.courier.courierName} tracking: ${data.courier.courierTrackingCode}`,
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: "error",
        text: "Network error while contacting courier endpoint.",
      });
    } finally {
      setBusyMode(null);
    }
  }

  function handleManualSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitCourierAction("manual", {
      courierName: manualCourier,
      trackingCode: manualTracking.trim(),
    });
  }

  return (
    <section
      aria-labelledby="courier-dispatch-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="courier-dispatch-heading"
          className="font-display text-xl uppercase tracking-tight text-ink"
        >
          Courier Dispatch &amp; Tracking
        </h2>
        <span
          className={cn(
            "rounded-sm px-2 py-0.5 text-2xs font-bold uppercase tracking-wider",
            isBooked
              ? "bg-emerald-100 text-emerald-900"
              : "bg-bone text-muted border border-line/40",
          )}
        >
          {isBooked ? courier.courierStatus || "Dispatched" : "Not Booked"}
        </span>
      </div>

      {/* Existing Tracking Summary */}
      {isBooked ? (
        <div className="mt-4 rounded-md border border-line/45 bg-bone/50 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
                {courier.courierName || "Courier"} Tracking Code
              </p>
              <p className="mt-0.5 font-mono text-base font-black text-ink">
                {courier.courierTrackingCode}
              </p>
              {courier.courierConsignmentId ? (
                <p className="mt-0.5 text-2xs text-muted">
                  Consignment ID: <code>{courier.courierConsignmentId}</code>
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyTracking}
                className="inline-flex h-8 items-center rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink hover:border-storm"
              >
                {copied ? "Copied!" : "Copy Code"}
              </button>
              {canManageOrders &&
              steadfastConfigured &&
              courier.courierConsignmentId ? (
                <button
                  type="button"
                  disabled={!writesEnabled || busyMode !== null}
                  onClick={() => void submitCourierAction("refresh")}
                  className="inline-flex h-8 items-center rounded-md bg-storm px-3 text-xs font-semibold text-white hover:bg-ink-soft disabled:opacity-50"
                >
                  {busyMode === "refresh"
                    ? "Refreshing..."
                    : "Refresh Delivery Status"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {canManageOrders ? (
        <div className="mt-4 space-y-4">
          {/* 1-Click Steadfast Booking */}
          {steadfastConfigured && !isBooked ? (
            <div className="rounded-md border border-cyan/50 bg-storm p-4 text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-cyan">
                    Steadfast 1-Click Booking
                  </p>
                  <p className="mt-0.5 text-xs text-white/80">
                    COD Collection Amount:{" "}
                    <strong className="text-white">
                      {codAmount === 0 ? "৳0 (Prepaid Verified)" : formatBDT(codAmount)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!writesEnabled || busyMode !== null}
                  onClick={() => void submitCourierAction("steadfast")}
                  className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-xs font-black uppercase tracking-[0.06em] text-storm transition-all hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busyMode === "steadfast"
                    ? "Booking Steadfast..."
                    : "Send to Steadfast"}
                </button>
              </div>
            </div>
          ) : !steadfastConfigured ? (
            <p className="rounded-md border border-line/40 bg-bone/50 px-3 py-2 text-xs text-muted">
              Add <code>STEADFAST_API_KEY</code> &amp;{" "}
              <code>STEADFAST_SECRET_KEY</code> in env for 1-click booking, or
              save a manual courier tracking code below.
            </p>
          ) : null}

          {/* Manual Courier & Tracking Code Save Form */}
          <form onSubmit={handleManualSubmit} className="space-y-3 border-t border-line/35 pt-3">
            <p className="text-2xs font-bold uppercase tracking-wider text-muted">
              Manual Courier &amp; Tracking Code
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <select
                aria-label="Courier Service"
                value={manualCourier}
                onChange={(e) => setManualCourier(e.target.value)}
                className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
              >
                {MANUAL_COURIERS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="Courier Tracking Code"
                value={manualTracking}
                onChange={(e) => setManualTracking(e.target.value)}
                placeholder="e.g. SF-9283712"
                className="h-10 rounded-md border border-line-strong bg-white px-3 font-mono text-sm text-ink placeholder:text-muted focus:border-storm focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={markShipped}
                  onChange={(e) => setMarkShipped(e.target.checked)}
                  className="h-4 w-4 rounded border-line-strong accent-storm"
                />
                <span>Also mark order as Shipped</span>
              </label>

              <button
                type="submit"
                disabled={
                  !writesEnabled ||
                  busyMode !== null ||
                  manualTracking.trim().length < 3
                }
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyMode === "manual" ? "Saving..." : "Save Tracking"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {feedback ? (
        <p
          role="status"
          className={cn(
            "mt-3 rounded-md px-3 py-2 text-xs font-medium",
            feedback.tone === "ok"
              ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
              : "bg-red-50 text-red-800 border border-red-200",
          )}
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
