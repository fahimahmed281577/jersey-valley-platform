import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminAnalyticsClient } from "@/components/admin/AdminAnalyticsClient";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { fetchAnalyticsSummary } from "@/lib/analytics-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import type { AnalyticsRange } from "@/types/sales-pack";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profit & Size Analytics",
};

type Props = {
  searchParams: Promise<{ range?: string }>;
};

export default async function AdminAnalyticsPage({ searchParams }: Props) {
  const gate = await requireAdminPermission("analytics:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Profit & Size Analytics"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const sp = await searchParams;
  const range: AnalyticsRange =
    sp.range === "7d" || sp.range === "all" ? sp.range : "30d";

  const result = await fetchAnalyticsSummary(range);
  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Profit & Size Analytics"
      />
    );
  }

  return <AdminAnalyticsClient data={result.data} />;
}
