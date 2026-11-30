"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatBDT } from "@/lib/money";
import { cn } from "@/lib/cn";
import type {
  IncompleteOrderRecord,
  IncompleteOrderStatus,
} from "@/types/operations";

type Props = {
  initialRecords: IncompleteOrderRecord[];
  initialCounts: Record<IncompleteOrderStatus, number>;
  tableMissing: boolean;
  canManageOrders: boolean;
  writesEnabled: boolean;
};

const STATUS_TABS: ReadonlyArray<{
  key: IncompleteOrderStatus | "all";
  label: string;
}> = [
  { key: "open", label: "Open" },
  { key: "contacted", label: "Contacted" },
  { key: "recovered", label: "Recovered" },
  { key: "dismissed", label: "Dismissed" },
  { key: "all", label: "All" },
];

function formatTimeAgo(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function buildWhatsAppRecoveryHref(record: IncompleteOrderRecord): string {
  const digits = record.phoneNormalized.replace(/\D/g, "");
  const name = record.fullName && record.fullName !== "Guest Shopper"
    ? record.fullName
    : "there";
  const firstItem = record.cartItems[0]?.name ?? "your jersey";
  const message = `Assalamu Alaikum ${name}, we noticed your Jersey Valley order for ${firstItem} wasn't completed. Reply here if you'd like us to confirm it for you right away!`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function AdminIncompleteOrdersClient({
  initialRecords,
  initialCounts,
  tableMissing,
  canManageOrders,
  writesEnabled,
}: Props) {
  const [records, setRecords] = useState<IncompleteOrderRecord[]>(initialRecords);
  const [counts, setCounts] = useState<Record<IncompleteOrderStatus, number>>(initialCounts);
  const [activeTab, setActiveTab] = useState<IncompleteOrderStatus | "all">("open");
  const [search, setSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const visibleRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((rec) => {
      if (activeTab !== "all" && rec.status !== activeTab) return false;
      if (!q) return true;
      return (
        rec.fullName.toLowerCase().includes(q) ||
        rec.phone.toLowerCase().includes(q) ||
        rec.phoneNormalized.includes(q) ||
        rec.address.toLowerCase().includes(q) ||
        rec.city.toLowerCase().includes(q)
      );
    });
  }, [records, activeTab, search]);

  async function handleCopyPhone(id: string, phone: string) {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard fallback ignored
    }
  }

  async function handleStatusChange(
    record: IncompleteOrderRecord,
    nextStatus: IncompleteOrderStatus,
  ) {
    if (!canManageOrders || !writesEnabled || busyId) return;
    setBusyId(record.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/incomplete-orders/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json()) as {
        record?: IncompleteOrderRecord;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.record) {
        setFeedback(data.message || data.error || "Could not update draft status.");
        return;
      }

      setRecords((prev) =>
        prev.map((item) => (item.id === record.id ? data.record! : item)),
      );
      setCounts((prev) => ({
        ...prev,
        [record.status]: Math.max(0, prev[record.status] - 1),
        [nextStatus]: prev[nextStatus] + 1,
      }));
    } catch {
      setFeedback("Network error while updating incomplete order.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Loss Prevention · Checkout Recovery
            </p>
            <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
              Incomplete Orders
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted">
              Shoppers who entered a valid Bangladesh mobile number on checkout
              but haven&apos;t completed their order yet. Reach out via WhatsApp
              to recover lost sales.
            </p>
          </div>
          <Link
            href="/admin/orders"
            className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60"
          >
            View Live Orders
          </Link>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-md border border-line/40 bg-bone/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              Open Leads
            </p>
            <p className="mt-1 font-display text-2xl text-ink tabular-nums">
              {counts.open}
            </p>
          </div>
          <div className="rounded-md border border-line/40 bg-bone/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              Contacted
            </p>
            <p className="mt-1 font-display text-2xl text-ink tabular-nums">
              {counts.contacted}
            </p>
          </div>
          <div className="rounded-md border border-line/40 bg-bone/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              Recovered
            </p>
            <p className="mt-1 font-display text-2xl text-emerald-700 tabular-nums">
              {counts.recovered}
            </p>
          </div>
          <div className="rounded-md border border-line/40 bg-bone/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              Dismissed
            </p>
            <p className="mt-1 font-display text-2xl text-muted tabular-nums">
              {counts.dismissed}
            </p>
          </div>
        </div>
      </header>

      {tableMissing ? (
        <div
          role="status"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p className="font-semibold">
            Phase 6 SQL migration pending (`public.incomplete_orders` not created yet)
          </p>
          <p className="mt-1 text-xs leading-relaxed text-amber-900">
            Run{" "}
            <code className="break-all">
              supabase/migrations/20261130_phase6_operations_pack.sql
            </code>{" "}
            in Supabase SQL Editor to start capturing live abandoned checkouts.
            Checkout remains 100% unaffected in the meantime.
          </p>
        </div>
      ) : null}

      {feedback ? (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {feedback}
        </div>
      ) : null}

      {/* Filter Tabs + Search */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist">
          {STATUS_TABS.map((tab) => {
            const active = activeTab === tab.key;
            const badgeCount =
              tab.key === "all"
                ? records.length
                : counts[tab.key as IncompleteOrderStatus];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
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
                  {badgeCount}
                </span>
              </button>
            );
          })}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, phone, address..."
          aria-label="Search incomplete orders"
          className="h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink placeholder:text-muted focus:border-storm focus:outline-none sm:w-72"
        />
      </div>

      {/* Records List */}
      {visibleRecords.length === 0 ? (
        <div className="rounded-lg border border-line/50 bg-paper p-8 text-center">
          <p className="font-display text-xl uppercase text-ink">
            No {activeTab === "all" ? "" : activeTab} incomplete checkouts
          </p>
          <p className="mt-1 text-sm text-muted">
            When a shopper enters a valid 11-digit BD phone number on{" "}
            <code>/checkout</code> and leaves before ordering, their cart will
            appear here automatically.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visibleRecords.map((rec) => {
            const isBusy = busyId === rec.id;
            return (
              <article
                key={rec.id}
                className="rounded-lg border border-line/50 bg-paper p-4 sm:p-5"
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-ink">
                        {rec.fullName}
                      </h2>
                      <span className="rounded-sm border border-line/60 bg-bone px-2 py-0.5 text-xs font-semibold tabular-nums text-ink">
                        {rec.phone}
                      </span>
                      <span
                        className={cn(
                          "rounded-sm px-2 py-0.5 text-2xs font-bold uppercase tracking-wider",
                          rec.status === "open" && "bg-amber-100 text-amber-900",
                          rec.status === "contacted" && "bg-sky-100 text-sky-900",
                          rec.status === "recovered" && "bg-emerald-100 text-emerald-900",
                          rec.status === "dismissed" && "bg-zinc-200 text-zinc-700",
                        )}
                      >
                        {rec.status}
                      </span>
                      <span className="text-xs text-muted">
                        Updated {formatTimeAgo(rec.updatedAt)}
                      </span>
                    </div>

                    {rec.address || rec.city ? (
                      <p className="text-xs text-muted break-words">
                        <strong className="text-ink">Address:</strong>{" "}
                        {[rec.address, rec.city].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}

                    {/* Cart Items */}
                    <div className="rounded-md border border-line/35 bg-bone/40 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 text-xs">
                        <span className="font-semibold uppercase tracking-wider text-muted">
                          Cart Snapshot ({rec.cartItems.reduce((s, i) => s + i.quantity, 0)} items)
                        </span>
                        <span className="font-bold text-ink tabular-nums">
                          Subtotal: {formatBDT(rec.subtotalBDT)}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-ink">
                        {rec.cartItems.map((item, idx) => (
                          <li key={`${rec.id}-${idx}`} className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">
                              {item.quantity}× {item.name}
                            </span>
                            {item.size ? (
                              <span className="rounded bg-white px-1.5 py-0.5 text-2xs font-semibold text-storm border border-line/40">
                                Size {item.size}
                              </span>
                            ) : null}
                            {item.customName || item.customNumber ? (
                              <span className="rounded bg-cyan/20 px-1.5 py-0.5 text-2xs font-semibold text-storm">
                                Print: {[item.customName, item.customNumber ? `#${item.customNumber}` : ""].filter(Boolean).join(" ")}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {rec.convertedOrderId ? (
                      <p className="text-xs text-emerald-800">
                        Converted to live order:{" "}
                        <Link
                          href={`/admin/orders/${rec.convertedOrderId}`}
                          className="font-semibold underline"
                        >
                          Inspect Order →
                        </Link>
                      </p>
                    ) : null}
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
                    <a
                      href={buildWhatsAppRecoveryHref(rec)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                    >
                      <span>WhatsApp Recovery</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => handleCopyPhone(rec.id, rec.phone)}
                      className="inline-flex h-9 items-center justify-center rounded-md border border-line-strong bg-white px-3 text-xs font-semibold text-ink transition-colors hover:border-storm"
                    >
                      {copiedId === rec.id ? "Copied!" : "Copy Phone"}
                    </button>

                    {canManageOrders && rec.status === "open" ? (
                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => handleStatusChange(rec, "contacted")}
                        className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-3 text-xs font-semibold text-white transition-colors hover:bg-ink-soft disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isBusy ? "Saving..." : "Mark Contacted"}
                      </button>
                    ) : null}

                    {canManageOrders &&
                    rec.status !== "dismissed" &&
                    rec.status !== "recovered" ? (
                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => handleStatusChange(rec, "dismissed")}
                        className="inline-flex h-9 items-center justify-center rounded-md border border-line/60 bg-bone px-3 text-xs font-semibold text-muted transition-colors hover:border-red-400 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Dismiss
                      </button>
                    ) : null}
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
