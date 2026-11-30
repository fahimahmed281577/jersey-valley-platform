import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminIncompleteOrdersClient } from "@/components/admin/AdminIncompleteOrdersClient";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { fetchIncompleteOrders } from "@/lib/incomplete-orders-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Incomplete Orders",
};

export default async function AdminIncompleteOrdersPage() {
  const gate = await requireAdminPermission("orders:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Orders"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const result = await fetchIncompleteOrders({ status: "all" });
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Incomplete Orders"
      />
    );
  }

  const canManageOrders = hasAdminPermission(
    gate.actor.role,
    gate.actor.permissions,
    "orders:manage",
  );

  return (
    <AdminIncompleteOrdersClient
      initialRecords={result.records}
      initialCounts={result.counts}
      tableMissing={result.tableMissing}
      canManageOrders={canManageOrders}
      writesEnabled={gate.writesEnabled}
    />
  );
}
