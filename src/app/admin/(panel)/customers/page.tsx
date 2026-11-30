import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminCustomersDirectory } from "@/components/admin/AdminCustomersDirectory";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { fetchCustomersDirectory } from "@/lib/customers-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customers Directory",
};

export default async function AdminCustomersPage() {
  const gate = await requireAdminPermission("customers:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Customers Directory"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const result = await fetchCustomersDirectory({ page: 1, pageSize: 200 });
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Customers Directory"
      />
    );
  }

  return (
    <AdminCustomersDirectory
      initialCustomers={result.customers}
      summary={result.summary}
      usingOrdersFallback={result.usingOrdersFallback}
    />
  );
}
