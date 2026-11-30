import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminCouponsClient } from "@/components/admin/AdminCouponsClient";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { fetchAllCoupons } from "@/lib/coupons-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Promo Coupons",
};

export default async function AdminCouponsPage() {
  const gate = await requireAdminPermission("coupons:manage");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="Manage Promo Coupons"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const result = await fetchAllCoupons();
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Promo Coupons"
      />
    );
  }

  return (
    <AdminCouponsClient
      initialCoupons={result.coupons}
      tableMissing={result.tableMissing}
      writesEnabled={gate.writesEnabled}
    />
  );
}
