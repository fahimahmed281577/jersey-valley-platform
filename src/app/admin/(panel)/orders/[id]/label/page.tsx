import type { Metadata } from "next";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminShippingLabelClient } from "@/components/admin/AdminShippingLabelClient";
import { fetchAdminOrderDetail } from "@/lib/server/admin/orders-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shipping Label",
};

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AdminOrderShippingLabelPage({ params }: Props) {
  const gate = await requireAdminPermission("orders:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Orders"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const { id } = await params;
  const [result, settings] = await Promise.all([
    fetchAdminOrderDetail(id),
    fetchSiteSettings(),
  ]);

  if (!result.ok) {
    return (
      <AdminDataUnavailablePanel
        error={result.error}
        sectionLabel="Shipping Label"
      />
    );
  }

  if (!result.found) {
    return (
      <section className="rounded-lg border border-line/50 bg-paper p-6">
        <h1 className="font-display text-2xl uppercase text-ink">
          Order Not Found
        </h1>
        <p className="mt-2 text-sm text-muted">
          No order matches this identifier.
        </p>
        <Link
          href="/admin/orders"
          className="mt-4 inline-flex h-10 items-center rounded-md bg-storm px-4 text-xs font-semibold uppercase text-white"
        >
          Back to Orders
        </Link>
      </section>
    );
  }

  return (
    <AdminShippingLabelClient
      order={result.order}
      whatsappDisplay={settings.operations.whatsappNumber || "+880 1701-454828"}
    />
  );
}
