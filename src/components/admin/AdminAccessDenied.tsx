import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";

export type AdminAccessDeniedProps = {
  requiredPermission: string;
  fallbackHref?: string;
};

export function AdminAccessDenied({
  requiredPermission,
  fallbackHref = "/admin",
}: AdminAccessDeniedProps) {
  return (
    <section
      aria-labelledby="admin-access-denied-heading"
      className="rounded-lg border border-danger/35 bg-paper p-6 sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-danger">
          403 Forbidden · Restricted Module
        </p>
        <AdminStatusBadge label="Permission Required" tone="danger" />
      </div>

      <h1
        id="admin-access-denied-heading"
        className="mt-3 font-display text-3xl uppercase tracking-tight text-ink"
      >
        Access Denied — Permission Required
      </h1>

      <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
        Your moderator account does not currently hold the{" "}
        <code className="rounded bg-bone px-1.5 py-0.5 font-mono text-xs font-semibold text-ink">
          {requiredPermission}
        </code>{" "}
        permission. Contact the store Owner if you need access to this section.
      </p>

      <div className="mt-6 border-t border-line/35 pt-4">
        <Link
          href={fallbackHref}
          className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
        >
          Go to Permitted Section
        </Link>
      </div>
    </section>
  );
}

export default AdminAccessDenied;
