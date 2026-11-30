import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminPrintQueueClient } from "@/components/admin/AdminPrintQueueClient";
import { fetchPrintQueueItems } from "@/lib/print-queue-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Custom Print Queue",
};

export default async function AdminPrintQueuePage() {
  const gate = await requireAdminPermission("orders:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Orders"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const result = await fetchPrintQueueItems({ includeAllActive: true });
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Custom Print Queue"
      />
    );
  }

  return <AdminPrintQueueClient allActiveItems={result.items} />;
}
