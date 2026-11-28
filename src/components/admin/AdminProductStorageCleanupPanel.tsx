"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { StorageCleanupJobRecord } from "@/types/admin";

export type AdminProductStorageCleanupPanelProps = {
  productId: string;
  productName: string;
  writesEnabled: boolean;
  initialPendingCount: number;
  initialFailedCount: number;
  initialJobs: StorageCleanupJobRecord[];
};

export function AdminProductStorageCleanupPanel({
  productId,
  productName,
  writesEnabled,
  initialPendingCount,
  initialFailedCount,
  initialJobs,
}: AdminProductStorageCleanupPanelProps) {
  const router = useRouter();
  const [pendingCount, setPendingCount] = useState(initialPendingCount);
  const [failedCount, setFailedCount] = useState(initialFailedCount);
  const [jobs, setJobs] = useState<StorageCleanupJobRecord[]>(initialJobs);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasUnresolved = pendingCount > 0 || failedCount > 0 || jobs.length > 0;

  async function handleRetry() {
    if (!writesEnabled || busy || !hasUnresolved) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/products/${productId}/storage-cleanup`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data?.error === "string"
            ? data.error
            : "Cleanup retry request failed.",
        );
        return;
      }
      setPendingCount(Number(data?.pendingCount ?? 0));
      setFailedCount(Number(data?.failedCount ?? 0));
      setJobs(Array.isArray(data?.jobs) ? data.jobs : []);
      const completed = Number(data?.processed?.completedCount ?? 0);
      setFeedback(
        completed > 0
          ? `Completed ${completed} cleanup job(s).`
          : "Cleanup retry finished.",
      );
      router.refresh();
    } catch {
      setError("Network error while retrying cleanup jobs.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="storage-cleanup-heading"
      className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            Storage Cleanup Reliability · {productName}
          </p>
          <h2
            id="storage-cleanup-heading"
            className="mt-1 font-display text-xl uppercase tracking-tight text-ink"
          >
            Storage Cleanup Queue
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded bg-bone px-2.5 py-1 text-ink">
            Pending: {pendingCount}
          </span>
          <span
            className={
              failedCount > 0
                ? "rounded bg-danger/15 px-2.5 py-1 text-danger"
                : "rounded bg-bone px-2.5 py-1 text-muted"
            }
          >
            Failed: {failedCount}
          </span>
          {hasUnresolved ? (
            <button
              type="button"
              disabled={!writesEnabled || busy}
              onClick={handleRetry}
              className="inline-flex h-8 items-center justify-center rounded-md bg-storm px-3 text-xs font-bold uppercase text-white hover:bg-ink-soft disabled:opacity-50"
            >
              {busy ? "Retrying…" : "Retry Cleanup"}
            </button>
          ) : null}
        </div>
      </div>

      {!writesEnabled && hasUnresolved ? (
        <p className="mt-3 text-xs text-muted">
          Admin writes are disabled (<code>ADMIN_WRITES_ENABLED=false</code>).
          Cleanup retries are locked in read-only mode.
        </p>
      ) : null}

      {error ? (
        <p className="mt-3 rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {feedback ? (
        <p className="mt-3 rounded border border-line bg-bone px-3 py-2 text-xs text-ink">
          {feedback}
        </p>
      ) : null}

      {jobs.length === 0 ? (
        <p className="mt-3 text-xs text-muted">
          No pending or failed Storage cleanup jobs for this product.
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[540px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line/50 text-muted">
                <th className="py-2 pr-3 font-semibold uppercase">Status</th>
                <th className="py-2 pr-3 font-semibold uppercase">Operation</th>
                <th className="py-2 pr-3 font-semibold uppercase">Object Path</th>
                <th className="py-2 pr-3 font-semibold uppercase">Attempts</th>
                <th className="py-2 pr-3 font-semibold uppercase">Last Error</th>
                <th className="py-2 font-semibold uppercase">Last Attempt</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} className="border-b border-line/30">
                  <td className="py-2 pr-3 font-semibold uppercase text-ink">
                    {job.status}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-muted">
                    {job.operation_type}
                  </td>
                  <td className="max-w-[240px] break-all py-2 pr-3 font-mono text-[11px] text-ink">
                    {job.storage_bucket}/{job.storage_path}
                  </td>
                  <td className="py-2 pr-3 text-ink">{job.attempt_count}</td>
                  <td className="max-w-[180px] break-words py-2 pr-3 text-danger">
                    {job.last_error ?? "—"}
                  </td>
                  <td className="py-2 text-muted">{job.updated_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
