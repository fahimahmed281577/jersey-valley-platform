"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type {
  AdminProductReviewRecord,
  ProductReviewStatus,
} from "@/types/sales-pack";

type Props = {
  initialReviews: AdminProductReviewRecord[];
  initialCounts: Record<ProductReviewStatus, number>;
  tableMissing: boolean;
  writesEnabled: boolean;
};

const TABS: ReadonlyArray<{ key: ProductReviewStatus; label: string }> = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

export function AdminReviewsClient({
  initialReviews,
  initialCounts,
  tableMissing,
  writesEnabled,
}: Props) {
  const [reviews, setReviews] = useState<AdminProductReviewRecord[]>(initialReviews);
  const [counts, setCounts] =
    useState<Record<ProductReviewStatus, number>>(initialCounts);
  const [activeTab, setActiveTab] = useState<ProductReviewStatus>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visible = useMemo(
    () => reviews.filter((r) => r.status === activeTab),
    [reviews, activeTab],
  );

  async function handleModerate(
    review: AdminProductReviewRecord,
    nextStatus: ProductReviewStatus,
  ) {
    if (!writesEnabled || busyId) return;
    setBusyId(review.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/reviews/${review.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        setFeedback("Could not update review status.");
        return;
      }
      setReviews((prev) =>
        prev.map((r) =>
          r.id === review.id ? { ...r, status: nextStatus } : r,
        ),
      );
      setCounts((prev) => ({
        ...prev,
        [review.status]: Math.max(0, prev[review.status] - 1),
        [nextStatus]: prev[nextStatus] + 1,
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(review: AdminProductReviewRecord) {
    if (!writesEnabled || busyId) return;
    setBusyId(review.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/reviews/${review.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setFeedback("Could not delete review.");
        return;
      }
      setReviews((prev) => prev.filter((r) => r.id !== review.id));
      setCounts((prev) => ({
        ...prev,
        [review.status]: Math.max(0, prev[review.status] - 1),
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
          Social Proof · Moderation Queue
        </p>
        <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
          Customer Reviews
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted">
          Approve verified customer photo reviews before they appear publicly on
          jersey product pages.
        </p>
      </header>

      {tableMissing ? (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-semibold">
            Phase 7 SQL migration pending (<code>public.product_reviews</code> not created yet)
          </p>
          <p className="mt-1 text-xs text-amber-900">
            Run{" "}
            <code className="break-all">
              supabase/migrations/20261130_phase7_sales_profit_pack.sql
            </code>{" "}
            in Supabase SQL Editor to enable customer photo reviews.
          </p>
        </div>
      ) : null}

      {feedback ? (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800"
        >
          {feedback}
        </p>
      ) : null}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
                active
                  ? "bg-storm text-white"
                  : "border border-line/50 bg-paper text-ink hover:border-storm",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-2xs tabular-nums",
                  active ? "bg-cyan text-storm" : "bg-bone text-muted",
                )}
              >
                {counts[tab.key]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Reviews List */}
      {visible.length === 0 ? (
        <div className="rounded-lg border border-line/50 bg-paper p-8 text-center">
          <p className="font-display text-xl uppercase text-ink">
            No {activeTab} reviews
          </p>
          <p className="mt-1 text-sm text-muted">
            Customer reviews submitted on product pages appear here for approval.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((rev) => {
            const isBusy = busyId === rev.id;
            return (
              <article
                key={rev.id}
                className="rounded-lg border border-line/50 bg-paper p-4 sm:p-5"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-ink">
                        {rev.customerName}
                      </span>
                      <span className="text-amber-500">
                        {"★".repeat(rev.rating)}
                        {"☆".repeat(5 - rev.rating)}
                      </span>
                      {rev.isVerifiedBuyer ? (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-2xs font-bold uppercase text-emerald-900">
                          Verified Buyer
                        </span>
                      ) : null}
                      {rev.orderReference ? (
                        <code className="rounded bg-bone px-1.5 py-0.5 text-2xs text-muted">
                          {rev.orderReference}
                        </code>
                      ) : null}
                    </div>

                    <p className="text-xs text-muted">
                      Jersey:{" "}
                      {rev.productSlug ? (
                        <Link
                          href={`/products/${rev.productSlug}`}
                          target="_blank"
                          className="font-semibold text-accent-text hover:underline"
                        >
                          {rev.productName}
                        </Link>
                      ) : (
                        <strong className="text-ink">{rev.productName}</strong>
                      )}
                    </p>

                    <p className="text-sm leading-relaxed text-ink">
                      {rev.comment}
                    </p>

                    {rev.photoUrl ? (
                      <a
                        href={rev.photoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block overflow-hidden rounded-md border border-line/50"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={rev.photoUrl}
                          alt={`Photo by ${rev.customerName}`}
                          loading="lazy"
                          className="h-24 w-24 object-cover"
                        />
                      </a>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-stretch">
                    {rev.status !== "approved" ? (
                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => void handleModerate(rev, "approved")}
                        className="inline-flex h-9 items-center justify-center rounded-md bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Approve
                      </button>
                    ) : null}
                    {rev.status !== "rejected" ? (
                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => void handleModerate(rev, "rejected")}
                        className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3.5 text-xs font-semibold text-ink hover:border-storm disabled:opacity-50"
                      >
                        Reject
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={!writesEnabled || isBusy}
                      onClick={() => void handleDelete(rev)}
                      className="inline-flex h-9 items-center justify-center rounded-md border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
