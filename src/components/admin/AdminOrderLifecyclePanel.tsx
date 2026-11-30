"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import type { OrderStatus } from "@/types/order";

export type AdminOrderLifecyclePanelProps = {
  orderId: string;
  currentStatus: OrderStatus;
  stockDeducted: boolean;
  canManageOrders: boolean;
  writesEnabled: boolean;
};

const ACTIVE_STEPS: readonly {
  status: OrderStatus;
  shortLabel: string;
  caption: string;
}[] = [
  { status: "Order Placed", shortLabel: "Order Placed", caption: "Awaiting confirmation" },
  { status: "Confirmed", shortLabel: "Confirmed", caption: "Stock deducted" },
  { status: "Processing", shortLabel: "Processing", caption: "Printing & packing" },
  { status: "Shipped", shortLabel: "Shipped", caption: "With courier" },
  { status: "Delivered", shortLabel: "Delivered", caption: "Completed" },
];

const NEXT_STEP_MAP: Partial<
  Record<OrderStatus, { next: OrderStatus; label: string }>
> = {
  "Order Placed": { next: "Confirmed", label: "Confirm Order" },
  Confirmed: { next: "Processing", label: "Start Processing" },
  Processing: { next: "Shipped", label: "Mark as Shipped" },
  Shipped: { next: "Delivered", label: "Mark as Delivered" },
};

const DIRECT_TARGET_OPTIONS: readonly OrderStatus[] = [
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
];

function mapErrorMessage(code: string | undefined): string {
  switch (code) {
    case "INSUFFICIENT_STOCK":
      return "Insufficient variant stock to deduct for this order.";
    case "INVALID_ORDER_TRANSITION":
      return "This order status transition is not permitted.";
    case "ORDER_LIFECYCLE_MIGRATION_REQUIRED":
      return "Run supabase/migrations/20261130_order_lifecycle_statuses.sql in Supabase SQL Editor first.";
    case "ADMIN_PERMISSION_DENIED":
      return "You do not have orders:manage permission to update order status.";
    case "ADMIN_WRITES_DISABLED":
      return "Admin writes are disabled on this server.";
    case "ADMIN_RATE_LIMITED":
      return "Too many updates. Wait a moment and retry.";
    default:
      return code || "Failed to update order status.";
  }
}

export function AdminOrderLifecyclePanel({
  orderId,
  currentStatus,
  stockDeducted,
  canManageOrders,
  writesEnabled,
}: AdminOrderLifecyclePanelProps) {
  const router = useRouter();
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [deducted, setDeducted] = useState<boolean>(stockDeducted);
  const [selectedTarget, setSelectedTarget] = useState<OrderStatus>(
    currentStatus === "Order Placed"
      ? "Confirmed"
      : currentStatus === "Cancelled"
        ? "Confirmed"
        : currentStatus,
  );
  const [trackingNumber, setTrackingNumber] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isCancelled = status === "Cancelled";
  const isDelivered = status === "Delivered";
  const activeStepIdx = ACTIVE_STEPS.findIndex((s) => s.status === status);
  const nextStep = NEXT_STEP_MAP[status];
  const controlsEnabled = canManageOrders && writesEnabled;

  async function submitTransition(
    targetStatus: OrderStatus,
    options?: { reason?: string; tracking?: string },
  ) {
    if (!controlsEnabled || submitting) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/admin/order-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          status: targetStatus,
          ...(options?.reason ? { cancelReason: options.reason } : {}),
          ...(options?.tracking ? { trackingNumber: options.tracking } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: OrderStatus;
        stockDeducted?: boolean;
        stockAction?: string;
        error?: string;
      };

      if (!res.ok || !json.ok) {
        setError(mapErrorMessage(json.error));
        return;
      }

      const nextStatus = json.status ?? targetStatus;
      setStatus(nextStatus);
      if (typeof json.stockDeducted === "boolean") {
        setDeducted(json.stockDeducted);
      }
      setCancelOpen(false);
      setCancelReason("");

      const stockNote =
        json.stockAction === "deducted"
          ? " Variant stock deducted."
          : json.stockAction === "restored"
            ? " Deducted variant stock restored."
            : "";
      setSuccess(`Order moved to ${nextStatus}.${stockNote}`);

      startTransition(() => {
        router.refresh();
      });
    } catch {
      setError("Network error while updating order status.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Order lifecycle progress and controls"
      className="flex flex-col gap-5 rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      {/* Progress Stepper OR Cancelled Banner */}
      {isCancelled ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3.5"
        >
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-danger">
              Order Cancelled
            </p>
            <p className="mt-0.5 text-sm text-ink">
              This order has been cancelled.{" "}
              {deducted
                ? "Stock deduction flag is still active."
                : "Any previously deducted variant stock has been restored."}
            </p>
          </div>
        </div>
      ) : (
        <ol
          aria-label="Order fulfillment progress"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-5"
        >
          {ACTIVE_STEPS.map((step, idx) => {
            const completed = activeStepIdx > idx || isDelivered;
            const current = activeStepIdx === idx && !isDelivered;
            return (
              <li
                key={step.status}
                className={cn(
                  "flex flex-col rounded-md border px-3 py-2.5 transition-colors",
                  current
                    ? "border-storm bg-storm text-white"
                    : completed
                      ? "border-success/40 bg-success/10 text-ink"
                      : "border-line/50 bg-bone/40 text-muted",
                )}
              >
                <span
                  className={cn(
                    "text-2xs font-bold uppercase tracking-wider",
                    current
                      ? "text-cyan"
                      : completed
                        ? "text-success"
                        : "text-muted",
                  )}
                >
                  0{idx + 1} · {completed ? "Done" : current ? "Current" : "Pending"}
                </span>
                <span className="mt-1 text-xs font-semibold">
                  {step.shortLabel}
                </span>
                <span
                  className={cn(
                    "mt-0.5 text-[11px]",
                    current ? "text-white/75" : "text-muted",
                  )}
                >
                  {step.caption}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {/* Feedback */}
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-danger/40 bg-danger/10 px-4 py-2.5 text-xs font-semibold text-danger"
        >
          {error}
        </div>
      ) : null}
      {success ? (
        <div
          role="status"
          className="rounded-md border border-success/40 bg-success/10 px-4 py-2.5 text-xs font-semibold text-success"
        >
          {success}
        </div>
      ) : null}

      {/* Status Control Panel (only for authorized orders:manage + writesEnabled) */}
      {controlsEnabled && !isCancelled ? (
        <div className="flex flex-col gap-4 border-t border-line/40 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            {nextStep ? (
              <button
                type="button"
                disabled={submitting || isPending}
                onClick={() =>
                  void submitTransition(nextStep.next, {
                    tracking:
                      nextStep.next === "Shipped" ? trackingNumber : undefined,
                  })
                }
                className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-xs font-bold uppercase tracking-[0.06em] text-storm transition-all hover:brightness-95 disabled:opacity-50"
              >
                {submitting ? "Updating..." : nextStep.label}
              </button>
            ) : null}

            {/* Direct Change Status Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="direct-order-status" className="sr-only">
                Change status directly
              </label>
              <select
                id="direct-order-status"
                value={selectedTarget}
                onChange={(e) => setSelectedTarget(e.target.value as OrderStatus)}
                disabled={submitting || isPending}
                className="h-10 rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink focus:border-storm focus:outline-none"
              >
                {DIRECT_TARGET_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={submitting || isPending || selectedTarget === status}
                onClick={() =>
                  void submitTransition(selectedTarget, {
                    tracking:
                      selectedTarget === "Shipped" ? trackingNumber : undefined,
                  })
                }
                className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-3.5 text-xs font-semibold uppercase tracking-wide text-white hover:bg-ink-soft disabled:opacity-45"
              >
                Apply Status
              </button>
            </div>

            {/* Optional Courier / Tracking Input */}
            <input
              type="text"
              maxLength={100}
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
              placeholder="Optional courier / tracking ID"
              aria-label="Optional courier or tracking ID"
              className="h-10 min-w-[200px] flex-1 rounded-md border border-line-strong bg-white px-3 text-xs text-ink focus:border-storm focus:outline-none"
            />

            {/* Cancel Order Trigger (not allowed once Delivered) */}
            {!isDelivered ? (
              <button
                type="button"
                disabled={submitting || isPending}
                onClick={() => setCancelOpen((prev) => !prev)}
                className="inline-flex h-10 items-center justify-center rounded-md border border-danger/60 bg-white px-3.5 text-xs font-bold uppercase tracking-wide text-danger transition-colors hover:bg-danger/10 disabled:opacity-50 sm:ml-auto"
              >
                Cancel Order
              </button>
            ) : null}
          </div>

          {/* Inline Cancel Confirmation Step */}
          {cancelOpen ? (
            <div className="flex flex-col gap-3 rounded-md border border-danger/40 bg-danger/5 p-4">
              <p className="text-xs font-semibold text-danger">
                Confirm cancellation for this order.{" "}
                {deducted
                  ? "Deducted variant stock will be automatically restored."
                  : "No stock was deducted yet."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={300}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Optional cancellation reason (e.g. Customer requested cancel)"
                  className="h-9 min-w-[220px] flex-1 rounded-md border border-danger/40 bg-white px-3 text-xs text-ink focus:border-danger focus:outline-none"
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    void submitTransition("Cancelled", { reason: cancelReason })
                  }
                  className="inline-flex h-9 items-center justify-center rounded-md bg-danger px-4 text-xs font-bold uppercase tracking-wide text-white hover:brightness-95 disabled:opacity-50"
                >
                  {submitting ? "Cancelling..." : "Confirm Cancellation"}
                </button>
                <button
                  type="button"
                  onClick={() => setCancelOpen(false)}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink"
                >
                  Keep Order
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
