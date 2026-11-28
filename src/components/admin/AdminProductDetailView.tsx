import Image from "next/image";
import Link from "next/link";
import {
  AdminStatusBadge,
  type AdminBadgeTone,
} from "@/components/admin/AdminStatusBadge";
import { formatAdminTimestamp } from "@/lib/admin-format";
import { formatBDT } from "@/lib/money";
import type {
  AdminProductDetail,
  AdminProductVariantState,
} from "@/types/admin";

export type AdminProductDetailViewProps = {
  product: AdminProductDetail;
};

const countFormatter = new Intl.NumberFormat("en-US");

function variantStateBadge(state: AdminProductVariantState): {
  label: string;
  tone: AdminBadgeTone;
} {
  switch (state) {
    case "available_in_stock":
      return {
        label: "Available · In Stock",
        tone: "success",
      };
    case "out_of_stock":
      return {
        label: "Out of Stock (0 units)",
        tone: "warning",
      };
    case "unavailable":
      return {
        label: "Unavailable (Disabled)",
        tone: "danger",
      };
  }
}

export function AdminProductDetailView({
  product,
}: AdminProductDetailViewProps) {
  const { stockSummary, variants, unconfiguredSizes } = product;

  const hasDisabledStock = stockSummary.sellableStock !== stockSummary.totalStock;

  return (
    <div className="flex flex-col gap-6">
      {/* Breadcrumb + Product Header */}
      <header className="rounded-lg border border-line/50 bg-paper p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/admin/products"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            <span aria-hidden="true">←</span>
            <span>Back to Product Catalogue</span>
          </Link>

          <AdminStatusBadge label="Read-Only Inspection" tone="storm" />
        </div>

        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted break-words [overflow-wrap:anywhere]">
              {product.categoryLabel} · {product.season}
            </p>
            <h1 className="mt-1 font-display text-3xl uppercase tracking-tight text-ink break-words [overflow-wrap:anywhere] sm:text-4xl">
              {product.name}
            </h1>
            <p className="mt-1.5 font-mono text-xs text-muted break-all">
              {product.slug}
            </p>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <AdminStatusBadge
              label={product.isActive ? "Active Product" : "Inactive Product"}
              tone={product.isActive ? "success" : "neutral"}
            />
            {product.badge && (
              <AdminStatusBadge label={product.badge} tone="cyan" />
            )}
            {product.isFeatured && (
              <AdminStatusBadge label="Featured" tone="storm" />
            )}
            {product.isNewArrival && (
              <AdminStatusBadge label="New Arrival" tone="neutral" />
            )}
          </div>
        </div>
      </header>

      {/* Stock Summary Strip */}
      <section aria-labelledby="stock-summary-heading">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h2
            id="stock-summary-heading"
            className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
          >
            Live Variant Stock Summary
          </h2>
          <p className="text-2xs text-muted">
            Live unreserved inventory counts across configured size rows
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-line/50 bg-paper p-4">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Total Stock Across Variants
            </p>
            <p className="mt-2.5 font-display text-3xl leading-none tracking-tight text-ink tabular-nums">
              {countFormatter.format(stockSummary.totalStock)}{" "}
              <span className="font-sans text-xs font-semibold uppercase text-muted">
                units
              </span>
            </p>
            <p className="mt-2 text-2xs text-muted tabular-nums">
              {hasDisabledStock
                ? `${countFormatter.format(stockSummary.sellableStock)} units on enabled sizes`
                : `Across ${stockSummary.totalConfiguredVariants} of 6 configured sizes`}
            </p>
          </div>

          <div className="rounded-lg border border-line/50 bg-paper p-4">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Available Variants
            </p>
            <p className="mt-2.5 font-display text-3xl leading-none tracking-tight text-ink tabular-nums">
              {countFormatter.format(stockSummary.availableVariants)}
            </p>
            <p className="mt-2 text-2xs text-muted">
              is_available = true &amp; stock &gt; 0
            </p>
          </div>

          <div className="rounded-lg border border-line/50 bg-paper p-4">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Out-of-Stock Variants
            </p>
            <p className="mt-2.5 font-display text-3xl leading-none tracking-tight text-ink tabular-nums">
              {countFormatter.format(stockSummary.outOfStockVariants)}
            </p>
            <p className="mt-2 text-2xs text-muted">
              is_available = true &amp; stock = 0
            </p>
          </div>

          <div className="rounded-lg border border-line/50 bg-paper p-4">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Unavailable Variants
            </p>
            <p className="mt-2.5 font-display text-3xl leading-none tracking-tight text-ink tabular-nums">
              {countFormatter.format(stockSummary.unavailableVariants)}
            </p>
            <p className="mt-2 text-2xs text-muted">
              is_available = false (disabled size)
            </p>
          </div>
        </div>
      </section>

      {/* Basic Product Information + Local Image Verification */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Basic Information */}
        <section
          aria-labelledby="product-basic-info-heading"
          className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6 lg:col-span-8"
        >
          <h2
            id="product-basic-info-heading"
            className="font-display text-xl uppercase tracking-tight text-ink"
          >
            Basic Information
          </h2>

          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Product Name
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink break-words [overflow-wrap:anywhere]">
                {product.name}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Price (BDT)
              </dt>
              <dd className="mt-1 font-display text-2xl tracking-tight text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                {formatBDT(product.priceBDT)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Slug
              </dt>
              <dd className="mt-1 font-mono text-xs text-ink break-all">
                {product.slug}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Product ID
              </dt>
              <dd className="mt-1 font-mono text-xs text-muted break-all">
                {product.id}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Category
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {product.categoryLabel}{" "}
                <span className="font-mono text-xs text-muted">
                  ({product.category})
                </span>
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Catalogue Visibility
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink">
                {product.isActive
                  ? "Active (visible on storefront)"
                  : "Inactive (hidden from storefront)"}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Club / Federation
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {product.club}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Country
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {product.country ?? "Not specified"}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Season
              </dt>
              <dd className="mt-1 text-sm font-medium text-ink break-words [overflow-wrap:anywhere]">
                {product.season}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Merchandising Flags
              </dt>
              <dd className="mt-1 text-xs text-ink break-words [overflow-wrap:anywhere]">
                Badge:{" "}
                <span className="font-semibold">
                  {product.badge ?? "None stored"}
                </span>{" "}
                · Featured:{" "}
                <span className="font-semibold">
                  {product.isFeatured ? "Yes" : "No"}
                </span>{" "}
                · New Arrival:{" "}
                <span className="font-semibold">
                  {product.isNewArrival ? "Yes" : "No"}
                </span>
              </dd>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Description
              </dt>
              <dd className="mt-1 rounded-md border border-line/35 bg-bone/50 p-3 text-sm leading-relaxed text-ink break-words [overflow-wrap:anywhere]">
                {product.description ?? "No description stored."}
              </dd>
            </div>

            <div>
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Created Timestamp
              </dt>
              <dd className="mt-1 text-xs text-ink tabular-nums">
                {formatAdminTimestamp(product.createdAt)}
              </dd>
            </div>

            <div>
              <dt className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                Last Updated Timestamp
              </dt>
              <dd className="mt-1 text-xs text-ink tabular-nums">
                {formatAdminTimestamp(product.updatedAt)}
              </dd>
            </div>
          </dl>
        </section>

        {/* Local Image Asset Card */}
        <section
          aria-labelledby="product-image-heading"
          className="flex flex-col justify-between rounded-lg border border-line/50 bg-paper p-5 sm:p-6 lg:col-span-4"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2
                id="product-image-heading"
                className="font-display text-xl uppercase tracking-tight text-ink"
              >
                Kit Image
              </h2>
              <AdminStatusBadge
                label={product.localImageUrl ? "Verified Local" : "Fallback"}
                tone={product.localImageUrl ? "success" : "warning"}
              />
            </div>

            <div className="relative mt-4 aspect-[4/5] w-full overflow-hidden rounded-md border border-line/50 bg-bone">
              {product.localImageUrl ? (
                <Image
                  src={product.localImageUrl}
                  alt={product.name}
                  fill
                  sizes="(max-width: 1024px) 100vw, 340px"
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
                  <span className="font-display text-3xl uppercase tracking-tight text-muted">
                    JV
                  </span>
                  <p className="text-xs font-medium text-muted">
                    No verified local image file under /public/images/
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 rounded-md border border-line/35 bg-bone/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
              Stored image_url Path
            </p>
            <p className="mt-1 font-mono text-xs text-ink break-all">
              {product.storedImageUrl ?? "NULL (no image_url stored)"}
            </p>
            {product.storedImageUrl && !product.localImageUrl && (
              <p className="mt-1.5 text-2xs text-warning">
                Stored path did not resolve to an existing file inside
                /public/images/.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Product Size Variants Table / Mobile Cards */}
      <section
        aria-labelledby="product-variants-heading"
        className="rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/35 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="product-variants-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Product Size Variants
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Canonical S → M → L → XL → XXL → XXXL breakdown distinguishing
              zero stock from disabled variants.
            </p>
          </div>

          <AdminStatusBadge
            label={`${variants.length} of 6 Configured`}
            tone="neutral"
          />
        </div>

        {variants.length === 0 ? (
          <div className="px-5 py-10 text-center sm:px-6">
            <p className="font-display text-lg uppercase tracking-tight text-ink">
              No Size Variants Configured
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
              This product currently has zero rows in product_variants.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards (< md) */}
            <div className="divide-y divide-line/35 md:hidden">
              {variants.map((variant) => {
                const badge = variantStateBadge(variant.state);
                return (
                  <article
                    key={variant.id}
                    className="flex flex-col gap-3 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex min-h-8 min-w-12 max-w-full items-center justify-center rounded border border-storm bg-storm px-2.5 py-1 text-center font-display text-base uppercase leading-tight text-white break-words [overflow-wrap:anywhere]">
                        {variant.size}
                      </span>
                      <AdminStatusBadge
                        label={badge.label}
                        tone={badge.tone}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-md bg-bone/60 p-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                          Stock Quantity
                        </p>
                        <p className="mt-0.5 font-semibold text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                          {countFormatter.format(variant.stockQuantity)} units
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                          is_available Flag
                        </p>
                        <p className="mt-0.5 font-medium text-ink">
                          {variant.isAvailable ? "true (Enabled)" : "false (Disabled)"}
                        </p>
                      </div>
                    </div>

                    <div className="text-2xs text-muted">
                      <p className="font-mono break-all">ID: {variant.id}</p>
                      <p className="mt-0.5 tabular-nums">
                        Updated: {formatAdminTimestamp(variant.updatedAt)}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/45 bg-bone/60 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th scope="col" className="px-5 py-3">
                      Size
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Stock Quantity
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Availability Status
                    </th>
                    <th scope="col" className="px-4 py-3">
                      is_available Flag
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Variant ID
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Updated Timestamp
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/35">
                  {variants.map((variant) => {
                    const badge = variantStateBadge(variant.state);
                    return (
                      <tr
                        key={variant.id}
                        className="transition-colors hover:bg-bone/35"
                      >
                        <td className="px-5 py-3.5">
                          <span className="inline-flex min-h-7 min-w-11 max-w-[200px] items-center justify-center rounded border border-storm bg-storm px-2 py-0.5 text-center font-display text-sm uppercase leading-tight text-white break-words [overflow-wrap:anywhere]">
                            {variant.size}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                          {countFormatter.format(variant.stockQuantity)} units
                        </td>
                        <td className="px-4 py-3.5">
                          <AdminStatusBadge
                            label={badge.label}
                            tone={badge.tone}
                          />
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-muted whitespace-nowrap">
                          {variant.isAvailable ? "true" : "false"}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-muted break-all">
                          {variant.id}
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs text-muted tabular-nums whitespace-nowrap">
                          {formatAdminTimestamp(variant.updatedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {unconfiguredSizes.length > 0 && (
          <div className="border-t border-line/35 bg-bone/40 px-5 py-3.5 text-xs text-muted sm:px-6">
            <strong className="font-semibold text-ink">
              Unconfigured standard sizes (no database row):
            </strong>{" "}
            {unconfiguredSizes.join(", ")}
          </div>
        )}
      </section>
    </div>
  );
}

export default AdminProductDetailView;
