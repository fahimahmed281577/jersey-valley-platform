import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminReviewsClient } from "@/components/admin/AdminReviewsClient";
import { fetchAdminReviews } from "@/lib/reviews-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customer Reviews",
};

export default async function AdminReviewsPage() {
  const gate = await requireAdminPermission("reviews:manage");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="Moderate Customer Reviews"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const result = await fetchAdminReviews();
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Customer Reviews"
      />
    );
  }

  return (
    <AdminReviewsClient
      initialReviews={result.reviews}
      initialCounts={result.counts}
      tableMissing={result.tableMissing}
      writesEnabled={gate.writesEnabled}
    />
  );
}
