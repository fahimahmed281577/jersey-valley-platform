"use client";

import { useState, type FormEvent } from "react";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/money";
import type { CouponDiscountType, CouponRecord } from "@/types/sales-pack";

type Props = {
  initialCoupons: CouponRecord[];
  tableMissing: boolean;
  writesEnabled: boolean;
};

function getCouponStatus(c: CouponRecord): {
  label: "Active" | "Expired" | "Limit Reached" | "Paused";
  tone: string;
} {
  if (!c.isActive) {
    return { label: "Paused", tone: "bg-zinc-200 text-zinc-800" };
  }
  if (c.expiresAt && Date.parse(c.expiresAt) < Date.now()) {
    return { label: "Expired", tone: "bg-red-100 text-red-800" };
  }
  if (c.usageLimit !== null && c.usedCount >= c.usageLimit) {
    return { label: "Limit Reached", tone: "bg-amber-100 text-amber-900" };
  }
  return { label: "Active", tone: "bg-emerald-100 text-emerald-900" };
}

function formatDiscountSummary(c: CouponRecord): string {
  if (c.discountType === "free_shipping") return "Free Shipping";
  if (c.discountType === "percentage") {
    return c.maxDiscountBDT
      ? `${c.discountValue}% off (max ${formatBDT(c.maxDiscountBDT)})`
      : `${c.discountValue}% off`;
  }
  return `${formatBDT(c.discountValue)} flat off`;
}

export function AdminCouponsClient({
  initialCoupons,
  tableMissing,
  writesEnabled,
}: Props) {
  const [coupons, setCoupons] = useState<CouponRecord[]>(initialCoupons);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] =
    useState<CouponDiscountType>("percentage");
  const [discountValue, setDiscountValue] = useState("10");
  const [minOrderBDT, setMinOrderBDT] = useState("0");
  const [maxDiscountBDT, setMaxDiscountBDT] = useState("");
  const [usageLimit, setUsageLimit] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!writesEnabled || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discountType,
          discountValue:
            discountType === "free_shipping" ? 0 : Number(discountValue) || 0,
          minOrderBDT: Number(minOrderBDT) || 0,
          maxDiscountBDT:
            discountType === "percentage" && maxDiscountBDT.trim()
              ? Number(maxDiscountBDT)
              : null,
          usageLimit: usageLimit.trim() ? Number(usageLimit) : null,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          isActive,
        }),
      });
      const data = (await res.json()) as {
        coupon?: CouponRecord;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.coupon) {
        setFeedback({
          tone: "error",
          text: data.message || data.error || "Could not create coupon.",
        });
        return;
      }

      setCoupons((prev) => [data.coupon!, ...prev]);
      setCode("");
      setFeedback({
        tone: "ok",
        text: `Coupon ${data.coupon.code} created successfully.`,
      });
    } catch {
      setFeedback({ tone: "error", text: "Network error creating coupon." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(coupon: CouponRecord) {
    if (!writesEnabled || busyId) return;
    setBusyId(coupon.id);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: coupon.id, isActive: !coupon.isActive }),
      });
      const data = (await res.json()) as { coupon?: CouponRecord };
      if (res.ok && data.coupon) {
        setCoupons((prev) =>
          prev.map((c) => (c.id === coupon.id ? data.coupon! : c)),
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(coupon: CouponRecord) {
    if (!writesEnabled || busyId) return;
    setBusyId(coupon.id);
    try {
      const res = await fetch(
        `/api/admin/coupons?id=${encodeURIComponent(coupon.id)}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyCode(coupon: CouponRecord) {
    try {
      await navigator.clipboard.writeText(coupon.code);
      setCopiedId(coupon.id);
      setTimeout(
        () => setCopiedId((prev) => (prev === coupon.id ? null : prev)),
        1500,
      );
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
          Sales &amp; Promotions · Server-Verified
        </p>
        <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
          Promo Coupons
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted">
          Create percentage, fixed BDT, or free-shipping codes validated strictly
          on the server at checkout. Active coupon tables are never exposed to
          public browsers.
        </p>
      </header>

      {tableMissing ? (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-semibold">
            Phase 7 SQL migration pending (<code>public.coupons</code> not created yet)
          </p>
          <p className="mt-1 text-xs text-amber-900">
            Run{" "}
            <code className="break-all">
              supabase/migrations/20261130_phase7_sales_profit_pack.sql
            </code>{" "}
            in Supabase SQL Editor to enable server-verified promo codes.
          </p>
        </div>
      ) : null}

      {/* Create Coupon Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
      >
        <h2 className="font-display text-xl uppercase tracking-tight text-ink">
          Create New Promo Code
        </h2>

        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>Code (Auto-Uppercased)</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={32}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="WELCOME10"
              className="h-10 rounded-md border border-line-strong bg-white px-3 font-mono text-sm uppercase text-ink focus:border-storm focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>Discount Type</span>
            <select
              value={discountType}
              onChange={(e) =>
                setDiscountType(e.target.value as CouponDiscountType)
              }
              className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
            >
              <option value="percentage">Percentage (%)</option>
              <option value="fixed_bdt">Fixed BDT (৳)</option>
              <option value="free_shipping">Free Shipping</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>
              {discountType === "percentage"
                ? "Percentage (%)"
                : discountType === "fixed_bdt"
                  ? "Discount Amount (৳)"
                  : "Discount Value (N/A)"}
            </span>
            <input
              type="number"
              min={0}
              max={discountType === "percentage" ? 100 : 10000}
              disabled={discountType === "free_shipping"}
              value={discountType === "free_shipping" ? "0" : discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink disabled:bg-bone focus:border-storm focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>Min Order (৳)</span>
            <input
              type="number"
              min={0}
              value={minOrderBDT}
              onChange={(e) => setMinOrderBDT(e.target.value)}
              className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
            />
          </label>

          {discountType === "percentage" ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
              <span>Max Discount Cap (৳, optional)</span>
              <input
                type="number"
                min={0}
                value={maxDiscountBDT}
                onChange={(e) => setMaxDiscountBDT(e.target.value)}
                placeholder="e.g. 250"
                className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
              />
            </label>
          ) : null}

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>Usage Limit (optional)</span>
            <input
              type="number"
              min={1}
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              placeholder="Unlimited"
              className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-ink">
            <span>Expiry Date (optional)</span>
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="h-10 rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-storm focus:outline-none"
            />
          </label>

          <div className="flex items-end justify-between gap-3">
            <label className="inline-flex h-10 items-center gap-2 text-xs font-semibold text-ink">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-storm"
              />
              <span>Active</span>
            </label>
            <button
              type="submit"
              disabled={!writesEnabled || submitting || code.trim().length < 3}
              className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-xs font-bold uppercase tracking-[0.06em] text-storm transition-all hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Creating..." : "+ Create Coupon"}
            </button>
          </div>
        </div>

        {feedback ? (
          <p
            role="status"
            className={cn(
              "mt-3 rounded-md px-3 py-2 text-xs font-medium",
              feedback.tone === "ok"
                ? "border border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border border-red-200 bg-red-50 text-red-800",
            )}
          >
            {feedback.text}
          </p>
        ) : null}
      </form>

      {/* Coupons Table */}
      <div className="overflow-x-auto rounded-lg border border-line/50 bg-paper">
        {coupons.length === 0 ? (
          <div className="p-8 text-center">
            <p className="font-display text-xl uppercase text-ink">
              No promo coupons yet
            </p>
            <p className="mt-1 text-sm text-muted">
              Create your first coupon above (e.g., <code>WELCOME10</code> or{" "}
              <code>FREESHIP</code>).
            </p>
          </div>
        ) : (
          <table className="min-w-full divide-y divide-line/40 text-left text-sm">
            <thead className="bg-bone/70 text-2xs font-bold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Min Order</th>
                <th className="px-4 py-3">Usage</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/30 bg-white">
              {coupons.map((c) => {
                const status = getCouponStatus(c);
                const isBusy = busyId === c.id;
                return (
                  <tr key={c.id} className="hover:bg-bone/30">
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex items-center gap-2">
                        <code className="rounded bg-storm px-2 py-0.5 font-mono text-xs font-bold text-cyan">
                          {c.code}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(c)}
                          className="text-2xs font-semibold text-accent-text hover:underline"
                        >
                          {copiedId === c.id ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">
                      {formatDiscountSummary(c)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-muted">
                      {c.minOrderBDT > 0 ? formatBDT(c.minOrderBDT) : "None"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs font-semibold tabular-nums text-ink">
                      {c.usedCount} / {c.usageLimit ?? "∞"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={cn(
                          "rounded-sm px-2 py-0.5 text-2xs font-bold uppercase tracking-wider",
                          status.tone,
                        )}
                      >
                        {status.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!writesEnabled || isBusy}
                          onClick={() => void handleToggleActive(c)}
                          className="rounded border border-line-strong bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:border-storm disabled:opacity-50"
                        >
                          {c.isActive ? "Pause" : "Resume"}
                        </button>
                        <button
                          type="button"
                          disabled={!writesEnabled || isBusy}
                          onClick={() => void handleDelete(c)}
                          className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
