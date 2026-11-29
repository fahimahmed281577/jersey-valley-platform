import type { Metadata } from "next";
import Link from "next/link";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminDataUnavailablePanel } from "@/components/admin/AdminDataUnavailablePanel";
import { AdminProductDetailView } from "@/components/admin/AdminProductDetailView";
import { AdminProductEditorPanel } from "@/components/admin/AdminProductEditorPanel";
import { AdminProductGalleryManager } from "@/components/admin/AdminProductGalleryManager";
import { AdminProductStorageCleanupPanel } from "@/components/admin/AdminProductStorageCleanupPanel";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import { requireAdminPanelAccess } from "@/lib/server/admin/page-guard";
import { requireAdminPermission } from "@/lib/server/admin/rbac";
import { fetchAdminProductDetail } from "@/lib/server/admin/products-service";
import { fetchAdminProductPhaseAMetadata } from "@/lib/server/admin/products-write-service";
import { listProductStorageCleanupJobs } from "@/lib/server/admin/storage-cleanup-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Product Details",
};

type AdminProductDetailPageProps = {
  params: Promise<{ id: string }>;
};

export default async function AdminProductDetailPage({
  params,
}: AdminProductDetailPageProps) {
  const { writesEnabled } = await requireAdminPanelAccess();
  const gate = await requireAdminPermission("products:manage");
  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="Manage Products"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }
  const { id } = await params;
  const result = await fetchAdminProductDetail(id);

  if (!result.ok) {
    return (
      <div className="flex flex-col gap-6">
        <AdminDataUnavailablePanel
          error={result.error}
          sectionLabel="Product Details"
        />
      </div>
    );
  }

  if (!result.found) {
    return (
      <section
        aria-labelledby="product-not-found-heading"
        className="rounded-lg border border-line/50 bg-paper p-6 sm:p-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
            Product Inspection
          </p>
          <AdminStatusBadge label="404 Not Found" tone="danger" />
        </div>

        <h1
          id="product-not-found-heading"
          className="mt-3 font-display text-3xl uppercase tracking-tight text-ink"
        >
          Product Not Found
        </h1>

        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          No product record matches the requested identifier in the Jersey Valley
          database, or the identifier format is invalid.
        </p>

        <div className="mt-6 border-t border-line/35 pt-4">
          <Link
            href="/admin/products"
            className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            Back to Product Catalogue
          </Link>
        </div>
      </section>
    );
  }

  const [phaseAMeta, cleanupSummary] = await Promise.all([
    fetchAdminProductPhaseAMetadata(result.product.id),
    listProductStorageCleanupJobs(result.product.id),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <AdminProductDetailView product={result.product} />
      <AdminProductEditorPanel
        product={result.product}
        writesEnabled={writesEnabled}
        archivedAt={phaseAMeta.archivedAt}
        seoTitle={phaseAMeta.seoTitle}
        seoDescription={phaseAMeta.seoDescription}
      />
      <AdminProductGalleryManager
        productId={result.product.id}
        productName={result.product.name}
        writesEnabled={writesEnabled}
      />
      <AdminProductStorageCleanupPanel
        productId={result.product.id}
        productName={result.product.name}
        writesEnabled={writesEnabled}
        initialPendingCount={cleanupSummary.pendingCount}
        initialFailedCount={cleanupSummary.failedCount}
        initialJobs={cleanupSummary.jobs}
      />
    </div>
  );
}
