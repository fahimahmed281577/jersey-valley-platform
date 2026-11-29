import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminInventoryOverview } from "@/components/admin/AdminInventoryOverview";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { fetchAdminInventoryOverview } from "@/lib/server/admin/inventory-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Inventory",
};

type AdminInventoryPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminInventoryPage({
  searchParams,
}: AdminInventoryPageProps) {
  const gate = await requireAdminPermission("products:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Products & Inventory"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }
  const { writesEnabled } = gate;
  const resolvedParams = await searchParams;
  const result = await fetchAdminInventoryOverview(resolvedParams);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Stock Operations · Read-Only Ledger
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Inventory
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Monitor current recorded stock across Jersey Valley size variants,
            active low-stock alerts, availability flags, and informational
            undeducted order demand.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <AdminStatusBadge
            label={writesEnabled ? "Writes Enabled" : "Read-Only Mode"}
            tone={writesEnabled ? "warning" : "storm"}
          />
        </div>
      </header>

      {!result.ok ? (
        <AdminDataUnavailablePanel
          error={result.error}
          sectionLabel="Inventory Overview"
        />
      ) : (
        <AdminInventoryOverview data={result.data} />
      )}
    </div>
  );
}
