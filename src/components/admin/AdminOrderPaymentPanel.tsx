"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  isManualMfsMethod,
  type PaymentMethodCode,
  type PaymentStatus,
} from "@/lib/payment-config";

export type AdminOrderPaymentPanelProps = {
  orderId: string;
  paymentMethod: PaymentMethodCode;
  paymentStatus: PaymentStatus;
  paymentSenderNumber: string | null;
  paymentTrxId: string | null;
  paymentScreenshotUrl: string | null;
  writesEnabled: boolean;
};

function paymentStatusTone(
  status: PaymentStatus,
  method: PaymentMethodCode,
): "neutral" | "storm" | "warning" | "danger" | "cyan" {
  if (method === "COD") return "neutral";
  switch (status) {
    case "verified":
      return "cyan";
    case "rejected":
      return "danger";
    case "pending_verification":
    default:
      return "warning";
  }
}

export function AdminOrderPaymentPanel({
  orderId,
  paymentMethod,
  paymentStatus,
  paymentSenderNumber,
  paymentTrxId,
  paymentScreenshotUrl,
  writesEnabled,
}: AdminOrderPaymentPanelProps) {
  const router = useRouter();
  const [currentStatus, setCurrentStatus] = useState<PaymentStatus>(paymentStatus);
  const [updating, setUpdating] = useState<"verified" | "rejected" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proofModalOpen, setProofModalOpen] = useState(false);

  const isManual = isManualMfsMethod(paymentMethod);
  const proofHref =
    paymentScreenshotUrl && paymentScreenshotUrl.startsWith("payment-proofs/")
      ? `/api/admin/orders/${orderId}/payment-proof`
      : null;

  async function handleUpdate(nextStatus: "verified" | "rejected") {
    setUpdating(nextStatus);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/payment-status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Payment status update failed.",
        );
        return;
      }
      setCurrentStatus(nextStatus);
      router.refresh();
    } catch {
      setError("Network error while updating payment status.");
    } finally {
      setUpdating(null);
    }
  }

  return (
    <section
      aria-labelledby="admin-payment-verification-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="admin-payment-verification-heading"
          className="font-display text-xl uppercase tracking-tight text-ink"
        >
          Payment &amp; Verification
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <AdminStatusBadge
            label={formatPaymentMethodLabel(paymentMethod)}
            tone={isManual ? "storm" : "neutral"}
          />
          <AdminStatusBadge
            label={formatPaymentStatusLabel(currentStatus, paymentMethod)}
            tone={paymentStatusTone(currentStatus, paymentMethod)}
          />
        </div>
      </div>

      {!isManual ? (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Cash on Delivery order — payment is collected by courier upon delivery.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-line/40 bg-bone/40 p-3">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Sender Number
              </dt>
              <dd className="mt-1 font-mono text-sm font-bold text-ink">
                {paymentSenderNumber ?? "Not recorded"}
              </dd>
            </div>
            <div className="rounded-md border border-line/40 bg-bone/40 p-3">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Transaction ID (TrxID)
              </dt>
              <dd className="mt-1 font-mono text-sm font-bold text-ink">
                {paymentTrxId ?? "Not recorded"}
              </dd>
            </div>
          </dl>

          {proofHref ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-line/40 bg-bone/30 p-3">
              <button
                type="button"
                onClick={() => setProofModalOpen(true)}
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-wide text-cyan hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Preview Screenshot
              </button>
              <a
                href={proofHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-accent-text hover:underline"
              >
                Open Original in New Tab
              </a>
            </div>
          ) : (
            <p className="text-xs text-muted">
              Screenshot reference:{" "}
              <code className="text-ink">{paymentScreenshotUrl ?? "None"}</code>
            </p>
          )}

          {writesEnabled ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-line/35 pt-3">
              <button
                type="button"
                disabled={updating !== null || currentStatus === "verified"}
                onClick={() => handleUpdate("verified")}
                className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-wide text-cyan transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updating === "verified" ? "Saving..." : "Mark Verified"}
              </button>
              <button
                type="button"
                disabled={updating !== null || currentStatus === "rejected"}
                onClick={() => handleUpdate("rejected")}
                className="inline-flex h-9 items-center justify-center rounded-md border border-danger px-4 text-xs font-semibold uppercase tracking-wide text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updating === "rejected" ? "Saving..." : "Mark Rejected"}
              </button>
            </div>
          ) : (
            <p className="text-xs text-muted">
              Admin writes are disabled. Payment verification actions are read-only.
            </p>
          )}

          {error ? (
            <p role="alert" className="text-xs font-semibold text-danger">
              {error}
            </p>
          ) : null}
        </div>
      )}

      {proofModalOpen && proofHref ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment screenshot preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setProofModalOpen(false)}
        >
          <div
            className="max-h-[90vh] max-w-2xl overflow-auto rounded-xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-4">
              <p className="font-mono text-xs font-bold text-ink">
                {formatPaymentMethodLabel(paymentMethod)} · TrxID:{" "}
                {paymentTrxId ?? "—"}
              </p>
              <button
                type="button"
                onClick={() => setProofModalOpen(false)}
                className="rounded-md bg-storm px-3 py-1 text-xs font-bold text-white"
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={proofHref}
              alt={`Payment screenshot for TrxID ${paymentTrxId ?? ""}`}
              className="max-h-[75vh] w-auto rounded-lg object-contain"
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default AdminOrderPaymentPanel;
