import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminProductCreatePanel } from "@/components/admin/AdminProductCreatePanel";
import { AdminProductsCatalogue } from "@/components/admin/AdminProductsCatalogue";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import { fetchAdminProductsList } from "@/lib/server/admin/products-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Products",
};

type AdminProductsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AdminProductsPage({
  searchParams,
}: AdminProductsPageProps) {
  const gate = await requireAdminPermission("products:manage");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="Manage Products"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }
  const { writesEnabled } = gate;
  const resolvedParams = await searchParams;
  const result = await fetchAdminProductsList(resolvedParams);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Catalogue Operations · Read-Only Inspection
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Products
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Inspect active and inactive Jersey Valley kits, categories, BDT
            pricing, verified local image assets, and size variant availability.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <AdminStatusBadge
            label={writesEnabled ? "Writes Enabled" : "Read-Only Mode"}
            tone={writesEnabled ? "warning" : "storm"}
          />
        </div>
      </header>

      <AdminProductCreatePanel
        writesEnabled={writesEnabled}
        initialOpen={resolvedParams.create === "1"}
      />

      {!result.ok ? (
        <AdminDataUnavailablePanel
          error={result.error}
          sectionLabel="Product Management"
        />
      ) : (
        <AdminProductsCatalogue data={result.data} />
      )}
    </div>
  );
}
