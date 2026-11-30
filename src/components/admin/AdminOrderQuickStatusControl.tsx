"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OrderStatus } from "@/types/order";

export type AdminOrderQuickStatusControlProps = {
  orderId: string;
  currentStatus: OrderStatus;
  canManageOrders: boolean;
  writesEnabled: boolean;
};

const QUICK_OPTIONS: readonly OrderStatus[] = [
  "Order Placed",
  "Confirmed",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
];

export function AdminOrderQuickStatusControl({
  orderId,
  currentStatus,
  canManageOrders,
  writesEnabled,
}: AdminOrderQuickStatusControlProps) {
  const router = useRouter();
  const [status, setStatus] = useState<OrderStatus>(currentStatus);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!canManageOrders || !writesEnabled || status === "Cancelled") {
    return null;
  }

  async function applyStatus(next: OrderStatus) {
    if (busy || next === status) return;
    setBusy(true);
    setErrorText(null);
    try {
      const res = await fetch("/api/admin/order-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, status: next }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: OrderStatus;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setErrorText(json.error ?? "Update failed");
        return;
      }
      setStatus(json.status ?? next);
      setConfirmCancel(false);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setErrorText("Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {confirmCancel ? (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy || isPending}
            onClick={() => void applyStatus("Cancelled")}
            className="rounded bg-danger px-2 py-1 text-[11px] font-bold text-white hover:brightness-95 disabled:opacity-50"
          >
            Confirm Cancel
          </button>
          <button
            type="button"
            onClick={() => setConfirmCancel(false)}
            className="rounded border border-line-strong bg-white px-2 py-1 text-[11px] font-semibold text-ink"
          >
            Back
          </button>
        </div>
      ) : (
        <select
          aria-label={`Quick update status for order ${orderId}`}
          value={status}
          disabled={busy || isPending}
          onChange={(e) => {
            const next = e.target.value as OrderStatus;
            if (next === "Cancelled") {
              setConfirmCancel(true);
            } else {
              void applyStatus(next);
            }
          }}
          className="h-8 rounded border border-line-strong bg-white px-2 text-xs font-semibold text-ink focus:border-storm focus:outline-none disabled:opacity-50"
        >
          {QUICK_OPTIONS.map((opt) => (
            <option
              key={opt}
              value={opt}
              disabled={status === "Delivered" && opt === "Cancelled"}
            >
              {opt}
            </option>
          ))}
        </select>
      )}
      {errorText ? (
        <span className="text-[10px] font-semibold text-danger">{errorText}</span>
      ) : null}
    </div>
  );
}
