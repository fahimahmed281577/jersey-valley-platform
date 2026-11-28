import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import type { AdminDataError } from "@/types/admin";

export type AdminDataUnavailablePanelProps = {
  error: AdminDataError;
  sectionLabel?: string;
};

export function AdminDataUnavailablePanel({
  error,
  sectionLabel = "Operational Overview",
}: AdminDataUnavailablePanelProps) {
  const isNotConfigured = error === "ADMIN_DB_NOT_CONFIGURED";

  return (
    <section
      role="status"
      aria-live="polite"
      className="rounded-lg border border-white/15 bg-storm p-6 text-white sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-cyan">
          {sectionLabel} · Live Database Connection
        </p>
        <AdminStatusBadge
          label={isNotConfigured ? "Supabase Not Configured" : "Database Unavailable"}
          tone="cyan"
        />
      </div>

      <h2 className="mt-3 font-display text-2xl uppercase tracking-tight text-white sm:text-3xl">
        {isNotConfigured
          ? "Live Database Credentials Not Configured"
          : "Live Database Temporarily Unavailable"}
      </h2>

      <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-white/80">
        {isNotConfigured
          ? "Server-side Supabase database settings are not configured on this environment. No fabricated sales, order counts, or stock metrics are displayed."
          : "The Admin console could not complete a read query against Supabase right now. No cached or fabricated numbers are substituted — refresh to retry."}
      </p>

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-white/15 pt-4">
        <Link
          href="/admin/settings"
          className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-sm font-semibold text-storm transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
        >
          Inspect System Status
        </Link>
      </div>
    </section>
  );
}

export default AdminDataUnavailablePanel;
