import type { Metadata } from "next";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminKpiGrid } from "@/components/admin/AdminKpiGrid";
import { AdminLowStockPanel } from "@/components/admin/AdminLowStockPanel";
import { AdminRecentOrdersTable } from "@/components/admin/AdminRecentOrdersTable";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { fetchAdminDashboardOverview } from "@/lib/server/admin/dashboard-service";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function AdminOverviewPage() {
  const { writesEnabled } = await requireAdminPanelAccess();
  const overview = await fetchAdminDashboardOverview();

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header */}
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Matchday Operations Room · Live Read-Only Telemetry
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Dashboard Overview
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Authoritative order, catalogue, and size-variant counts read directly
            from Supabase PostgreSQL on each request.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <AdminStatusBadge
            label={writesEnabled ? "Writes Enabled" : "Read-Only Mode"}
            tone={writesEnabled ? "warning" : "storm"}
          />
        </div>
      </header>

      {!overview.ok ? (
        <AdminDataUnavailablePanel
          error={overview.error}
          sectionLabel="Dashboard Overview"
        />
      ) : (
        <>
          <AdminKpiGrid
            kpis={overview.data.kpis}
            ordersScanTruncated={overview.data.ordersScanTruncated}
          />

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="xl:col-span-8">
              <AdminRecentOrdersTable orders={overview.data.recentOrders} />
            </div>
            <div className="xl:col-span-4">
              <AdminLowStockPanel
                variants={overview.data.lowStockVariants}
                activeProductCount={overview.data.kpis.activeProductCount}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
