import type { Metadata } from "next";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminOrderDetailView } from "@/components/admin/AdminOrderDetailView";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { hasAdminPermission } from "@/lib/admin-permissions";
import { fetchCustomerTrustByPhone } from "@/lib/courier-service";
import { isSteadfastConfigured } from "@/lib/steadfast";
import { fetchAdminOrderDetail } from "@/lib/server/admin/orders-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order Details",
};

type AdminOrderDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AdminOrderDetailPage({
  params,
}: AdminOrderDetailPageProps) {
  const gate = await requireAdminPermission("orders:view");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="View Orders"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }
  const access = { writesEnabled: gate.writesEnabled };
  const { id } = await params;
  const result = await fetchAdminOrderDetail(id);

  if (!result.ok) {
    return (
      <div className="flex flex-col gap-6">
        <AdminDataUnavailablePanel
          error={result.error}
          sectionLabel="Order Details"
        />
      </div>
    );
  }

  if (!result.found) {
    return (
      <section
        aria-labelledby="order-not-found-heading"
        className="rounded-lg border border-line/50 bg-paper p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            Order Inspection
          </p>
          <AdminStatusBadge label="404 Not Found" tone="danger" />
        </div>

        <h1
          id="order-not-found-heading"
          className="mt-3 font-display text-3xl uppercase tracking-tight text-ink"
        >
          Order Not Found
        </h1>

        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          No order record matches the requested identifier in the Jersey Valley
          database, or the identifier format is invalid.
        </p>

        <div className="mt-6 border-t border-line/35 pt-4">
          <Link
            href="/admin/orders"
            className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            Back to Order Ledger
          </Link>
        </div>
      </section>
    );
  }

  const canManageOrders = hasAdminPermission(
    gate.actor.role,
    gate.actor.permissions,
    "orders:manage",
  );

  const customerTrust = await fetchCustomerTrustByPhone(
    result.order.customer.orderPhone,
  );
  const steadfastConfigured = isSteadfastConfigured();

  return (
    <AdminOrderDetailView
      order={result.order}
      writesEnabled={access.writesEnabled}
      canManageOrders={canManageOrders}
      customerTrust={customerTrust}
      steadfastConfigured={steadfastConfigured}
    />
  );
}
