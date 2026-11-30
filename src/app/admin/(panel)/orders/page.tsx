import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminOrdersLedger } from "@/components/admin/AdminOrdersLedger";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { fetchAdminOrdersList } from "@/lib/server/admin/orders-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Orders",
};

type AdminOrdersPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminOrdersPage({
  searchParams,
}: AdminOrdersPageProps) {
  const gate = await requireAdminPermission("orders:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Orders"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }
  const { writesEnabled, actor } = gate;
  const canManageOrders = hasAdminPermission(
    actor.role,
    actor.permissions,
    "orders:manage",
  );
  const resolvedParams = await searchParams;
  const result = await fetchAdminOrdersList(resolvedParams);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Order Operations · Full Lifecycle Ledger
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Orders
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Inspect customer orders, manage fulfillment statuses (Placed,
            Confirmed, Processing, Shipped, Delivered, Cancelled), and verify
            stock-deduction posture.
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
          sectionLabel="Order Management"
        />
      ) : (
        <AdminOrdersLedger
          data={result.data}
          canManageOrders={canManageOrders}
          writesEnabled={writesEnabled}
        />
      )}
    </div>
  );
}
