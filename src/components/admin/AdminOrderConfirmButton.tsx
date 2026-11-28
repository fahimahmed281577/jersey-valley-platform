"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export type AdminOrderConfirmButtonProps = {
  orderId: string;
  status: string;
  stockDeducted: boolean;
  writesEnabled: boolean;
};

export function AdminOrderConfirmButton({
  orderId,
  status,
  stockDeducted,
  writesEnabled,
}: AdminOrderConfirmButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const eligible = status === "Order Placed" && !stockDeducted;

  if (!eligible) {
    return null;
  }

  if (!writesEnabled) {
    return (
      <p className="text-xs text-muted">
        Admin writes are disabled. Confirmation is unavailable.
      </p>
    );
  }

  if (confirmed) {
    return (
      <p className="text-xs font-semibold text-ink">Order confirmed.</p>
    );
  }

  async function handleConfirm() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string" ? data.error : "Confirmation failed",
        );
        setConfirming(false);
        return;
      }
      setConfirmed(true);
      router.refresh();
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {!confirming ? (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          disabled={loading}
          className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
        >
          Confirm Order
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            {loading ? "Confirming…" : "Confirm & Deduct Stock"}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={loading}
            className="inline-flex h-10 items-center justify-center rounded-md border border-line px-5 text-sm font-semibold text-ink transition-colors hover:bg-bone disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            Cancel
          </button>
        </div>
      )}
      <p className="text-xs text-muted">
        Confirmation deducts required stock atomically. Not a reservation.
      </p>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
