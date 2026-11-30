import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminKpiGrid } from "@/components/admin/AdminKpiGrid";
import { AdminLowStockPanel } from "@/components/admin/AdminLowStockPanel";
import { AdminRecentOrdersTable } from "@/components/admin/AdminRecentOrdersTable";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { fetchAdminDashboardOverview } from "@/lib/server/admin/dashboard-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function AdminOverviewPage() {
  const gate = await requireAdminPermission("dashboard:view");
  if (!gate.allowed) {
    redirect(gate.firstAllowedRoute);
  }
  const { writesEnabled, actor } = gate;
  const overview = await fetchAdminDashboardOverview();

  const canManageProducts = hasAdminPermission(
    actor.role,
    actor.permissions,
    "products:manage",
  );
  const canViewOrders =
    hasAdminPermission(actor.role, actor.permissions, "orders:view") ||
    hasAdminPermission(actor.role, actor.permissions, "orders:manage");
  const canViewCustomers = hasAdminPermission(
    actor.role,
    actor.permissions,
    "customers:view",
  );
  const canManageCms = hasAdminPermission(
    actor.role,
    actor.permissions,
    "cms:manage",
  );
  const canManageTeam = hasAdminPermission(
    actor.role,
    actor.permissions,
    "team:manage",
  );

  const pendingMfsCount = overview.ok
    ? overview.data.recentOrders.filter(
        (order) => order.paymentStatus === "pending_verification",
      ).length
    : 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header + Actionable Quick Actions Bar */}
      <header className="flex flex-col gap-5 rounded-lg border border-line/50 bg-paper p-6 sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
              {writesEnabled
                ? "Matchday Operations Room · Live Operations"
                : "Matchday Operations Room · Read-Only Telemetry"}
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
              tone={writesEnabled ? "cyan" : "storm"}
            />
          </div>
        </div>

        {/* Quick Actions Bar */}
        <div
          aria-label="Quick admin actions"
          className="flex flex-wrap items-center gap-2.5 border-t border-line/35 pt-4"
        >
          {canManageProducts ? (
            writesEnabled ? (
              <Link
                href="/admin/products?create=1"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-cyan px-4 text-xs font-bold uppercase tracking-[0.06em] text-storm shadow-xs transition-all hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
              >
                <span>+ Add New Jersey</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled
                title="Enable ADMIN_WRITES_ENABLED=true to add new jerseys"
                className="inline-flex h-10 cursor-not-allowed items-center justify-center gap-1.5 rounded-md border border-line/50 bg-bone px-4 text-xs font-bold uppercase tracking-[0.06em] text-muted"
              >
                <span>+ Add New Jersey</span>
              </button>
            )
          ) : null}

          {canViewOrders ? (
            <>
              <Link
                href="/admin/orders"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                <span>Manage Orders</span>
              </Link>
              <Link
                href="/admin/incomplete-orders"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                <span>Incomplete Orders</span>
              </Link>
              <Link
                href="/admin/print-queue"
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                <span>Print Queue</span>
              </Link>
            </>
          ) : null}

          {canViewCustomers ? (
            <Link
              href="/admin/customers"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              <span>Customers</span>
            </Link>
          ) : null}

          {canManageProducts ? (
            <Link
              href="/admin/products"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              <span>Manage Products</span>
            </Link>
          ) : null}

          {canManageCms ? (
            <Link
              href="/admin/settings"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-white px-4 text-xs font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:border-storm hover:bg-bone/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              <span>Storefront CMS</span>
            </Link>
          ) : null}

          {canManageTeam ? (
            <Link
              href="/admin/team"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-cyan/50 bg-storm px-4 text-xs font-semibold uppercase tracking-[0.06em] text-cyan transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              <span>Team &amp; Moderators</span>
            </Link>
          ) : null}

          <Link
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-line/60 bg-bone/50 px-4 text-xs font-semibold uppercase tracking-[0.06em] text-accent-text transition-colors hover:border-storm hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text sm:ml-auto"
          >
            <span>View Storefront</span>
            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      {/* Pending Manual MFS Payment Verification Banner */}
      {pendingMfsCount > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/50 bg-warning/10 px-5 py-3.5"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <AdminStatusBadge label="Payment Proof Pending" tone="warning" />
            <p className="text-sm font-medium text-ink">
              {pendingMfsCount}{" "}
              {pendingMfsCount === 1
                ? "recent bKash/Nagad order needs"
                : "recent bKash/Nagad orders need"}{" "}
              manual TrxID &amp; screenshot verification.
            </p>
          </div>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1 rounded-md bg-storm px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-cyan transition-colors hover:bg-ink-soft"
          >
            <span>Review Payments</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      ) : null}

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
