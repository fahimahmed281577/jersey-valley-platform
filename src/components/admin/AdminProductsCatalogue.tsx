import Image from "next/image";
import Link from "next/link";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import {
  buildAdminProductsHref,
  hasActiveProductFilters,
} from "@/lib/admin-products-url";
import { cn } from "@/lib/cn";
import { formatBDT } from "@/lib/money";
import type { AdminProductsListData } from "@/types/admin";

export type AdminProductsCatalogueProps = {
  data: AdminProductsListData;
};

const countFormatter = new Intl.NumberFormat("en-US");

export function AdminProductsCatalogue({ data }: AdminProductsCatalogueProps) {
  const {
    summary,
    filters,
    products,
    pageSize,
    currentPage,
    totalFiltered,
    totalPages,
  } = data;

  const summaryCards: ReadonlyArray<{
    label: string;
    count: number;
    caption: string;
    href?: string;
    isSelected?: boolean;
  }> = [
    {
      label: "Total Products",
      count: summary.totalProducts,
      caption: "All catalogue records",
      href: buildAdminProductsHref(filters, {
        active: "all",
        availability: "all",
        page: 1,
      }),
      isSelected: filters.active === "all" && filters.availability === "all",
    },
    {
      label: "Active Products",
      count: summary.activeProducts,
      caption: "is_active = true",
      href: buildAdminProductsHref(filters, {
        active: "active",
        page: 1,
      }),
      isSelected: filters.active === "active",
    },
    {
      label: "Inactive Products",
      count: summary.inactiveProducts,
      caption: "is_active = false",
      href: buildAdminProductsHref(filters, {
        active: "inactive",
        page: 1,
      }),
      isSelected: filters.active === "inactive",
    },
    {
      label: "Total Variants",
      count: summary.totalVariants,
      caption: "Configured size rows",
    },
    {
      label: "Available Variants",
      count: summary.availableVariants,
      caption: "Enabled & stock > 0",
    },
    {
      label: "Out-of-Stock Variants",
      count: summary.outOfStockVariants,
      caption: "Enabled & stock = 0",
    },
  ];

  const rangeStart =
    totalFiltered === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd =
    totalFiltered === 0
      ? 0
      : Math.min(totalFiltered, rangeStart + products.length - 1);

  const filtersActive = hasActiveProductFilters(filters);

  return (
    <div className="flex flex-col gap-6">
      {/* Exact Database Summary Counts Strip */}
      <section aria-label="Product and variant summary counts">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {summaryCards.map((card) => {
            const cardBody = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted break-words">
                    {card.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      card.isSelected
                        ? "bg-cyan ring-2 ring-storm"
                        : "bg-line/50",
                    )}
                  />
                </div>
                <p className="mt-3 min-w-0 font-display text-2xl leading-none tracking-tight text-ink tabular-nums break-words [overflow-wrap:anywhere] sm:text-3xl">
                  {countFormatter.format(card.count)}
                </p>
                <p className="mt-1.5 text-2xs text-muted break-words">{card.caption}</p>
              </>
            );

            if (card.href) {
              return (
                <Link
                  key={card.label}
                  href={card.href}
                  className={cn(
                    "flex min-w-0 flex-col justify-between rounded-lg border bg-paper p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                    card.isSelected
                      ? "border-2 border-storm shadow-xs"
                      : "border-line/50 hover:border-storm/60",
                  )}
                >
                  {cardBody}
                </Link>
              );
            }

            return (
              <div
                key={card.label}
                className="flex min-w-0 flex-col justify-between rounded-lg border border-line/50 bg-paper p-4"
              >
                {cardBody}
              </div>
            );
          })}
        </div>
      </section>

      {/* Server-Side Search, Filter & Sort Form */}
      <section
        aria-label="Search and filter products"
        className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
      >
        <form
          method="get"
          action="/admin/products"
          className="flex flex-col gap-4"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
            {/* Search */}
            <div className="lg:col-span-4">
              <label
                htmlFor="products-q"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Search Name, Slug, or Club
              </label>
              <input
                id="products-q"
                name="q"
                type="search"
                defaultValue={filters.q}
                maxLength={80}
                placeholder="Real Madrid, argentina-home, FC Barcelona..."
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink placeholder:text-muted/70 focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              />
            </div>

            {/* Category */}
            <div className="lg:col-span-3">
              <label
                htmlFor="products-category"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Category
              </label>
              <select
                id="products-category"
                name="category"
                defaultValue={filters.category}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Categories</option>
                <option value="club">Club Jerseys</option>
                <option value="national">National Team Jerseys</option>
                <option value="retro">Retro Jerseys</option>
              </select>
            </div>

            {/* Active / Inactive */}
            <div className="lg:col-span-2">
              <label
                htmlFor="products-active"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Catalogue Status
              </label>
              <select
                id="products-active"
                name="active"
                defaultValue={filters.active}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </select>
            </div>

            {/* Availability */}
            <div className="lg:col-span-3">
              <label
                htmlFor="products-availability"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Size Availability
              </label>
              <select
                id="products-availability"
                name="availability"
                defaultValue={filters.availability}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Availability</option>
                <option value="available">
                  Has Available Size (stock &gt; 0)
                </option>
                <option value="unavailable">No Available Sizes</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-12">
            {/* Min Price */}
            <div className="lg:col-span-3">
              <label
                htmlFor="products-min-price"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Min Price (BDT)
              </label>
              <input
                id="products-min-price"
                name="minPrice"
                type="number"
                min={0}
                max={1000000}
                step={1}
                defaultValue={filters.minPrice !== null ? String(filters.minPrice) : ""}
                placeholder="0"
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink tabular-nums placeholder:text-muted/70 focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              />
            </div>

            {/* Max Price */}
            <div className="lg:col-span-3">
              <label
                htmlFor="products-max-price"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Max Price (BDT)
              </label>
              <input
                id="products-max-price"
                name="maxPrice"
                type="number"
                min={0}
                max={1000000}
                step={1}
                defaultValue={filters.maxPrice !== null ? String(filters.maxPrice) : ""}
                placeholder="5000"
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink tabular-nums placeholder:text-muted/70 focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              />
            </div>

            {/* Sort */}
            <div className="lg:col-span-3">
              <label
                htmlFor="products-sort"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Sort Order
              </label>
              <select
                id="products-sort"
                name="sort"
                defaultValue={filters.sort}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="name_asc">Name: A to Z</option>
                <option value="name_desc">Name: Z to A</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
              </select>
            </div>

            {/* Form Actions */}
            <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2 lg:col-span-3 lg:justify-end">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Apply Filters
              </button>

              {filtersActive && (
                <Link
                  href="/admin/products"
                  className="inline-flex h-10 items-center justify-center rounded-md border border-line bg-bone px-4 text-sm font-semibold text-ink transition-colors hover:border-storm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear Filters
                </Link>
              )}
            </div>
          </div>
        </form>
      </section>

      {/* Product Catalogue Results Panel */}
      <section
        aria-labelledby="products-catalogue-heading"
        className="rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/35 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="products-catalogue-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Product Catalogue
            </h2>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {totalFiltered === 0
                ? "0 matching products"
                : `Showing ${countFormatter.format(rangeStart)}–${countFormatter.format(rangeEnd)} of ${countFormatter.format(totalFiltered)} products`}
            </p>
          </div>

          <AdminStatusBadge
            label={`Page ${currentPage} of ${totalPages}`}
            tone="neutral"
          />
        </div>

        {products.length === 0 ? (
          <div className="px-5 py-12 text-center sm:px-6">
            <p className="font-display text-xl uppercase tracking-tight text-ink">
              {summary.totalProducts === 0
                ? "No Products in Database"
                : "No Matching Products Found"}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              {summary.totalProducts === 0
                ? "No product records currently exist in the Jersey Valley catalogue."
                : "No products matched your current search, category, status, availability, or price filters."}
            </p>
            {filtersActive && (
              <div className="mt-5">
                <Link
                  href="/admin/products"
                  className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-white transition-colors hover:bg-ink-soft"
                >
                  Reset Search & Filters
                </Link>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Structured Product Cards (< md) */}
            <div className="divide-y divide-line/35 md:hidden">
              {products.map((product) => {
                const detailHref = `/admin/products/${encodeURIComponent(product.id)}`;
                return (
                  <article
                    key={product.id}
                    className="flex flex-col gap-3.5 p-4 sm:p-5"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-md border border-line/50 bg-bone">
                        {product.localImageUrl ? (
                          <Image
                            src={product.localImageUrl}
                            alt={product.name}
                            fill
                            sizes="56px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-display text-xs uppercase text-muted">
                            JV
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <Link
                            href={detailHref}
                            className="min-w-0 max-w-full font-semibold text-sm text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                          >
                            {product.name}
                          </Link>
                          <AdminStatusBadge
                            label={product.isActive ? "Active" : "Inactive"}
                            tone={product.isActive ? "success" : "neutral"}
                          />
                        </div>

                        <p className="mt-0.5 text-xs text-muted break-words [overflow-wrap:anywhere]">
                          {product.club} · {product.season}
                        </p>
                        <p className="mt-1 font-mono text-2xs text-muted break-all">
                          {product.slug}
                        </p>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <AdminStatusBadge
                        label={product.categoryLabel}
                        tone="storm"
                      />
                      {product.badge && (
                        <AdminStatusBadge
                          label={product.badge}
                          tone="cyan"
                        />
                      )}
                      {product.isFeatured && (
                        <AdminStatusBadge label="Featured" tone="neutral" />
                      )}
                      {product.isNewArrival && (
                        <AdminStatusBadge label="New Arrival" tone="neutral" />
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-md bg-bone/60 p-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                          Price
                        </p>
                        <p className="mt-0.5 font-semibold text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                          {formatBDT(product.priceBDT)}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                          Sizes
                        </p>
                        <p className="mt-0.5 font-medium text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                          {product.availableSizeCount}/{product.variantCount} avail.
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                          Total Stock
                        </p>
                        <p className="mt-0.5 font-semibold text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                          {countFormatter.format(product.totalStock)} units
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-0.5">
                      <Link
                        href={detailHref}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-paper px-3 py-1.5 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-ink transition-colors hover:border-storm"
                      >
                        Inspect Product
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Tablet & Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/45 bg-bone/60 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th scope="col" className="px-5 py-3">
                      Product
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Slug
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Category
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Price (BDT)
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 text-center">
                      Variants
                    </th>
                    <th scope="col" className="px-4 py-3 text-center">
                      Available Sizes
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Total Stock
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/35">
                  {products.map((product) => {
                    const detailHref = `/admin/products/${encodeURIComponent(product.id)}`;
                    return (
                      <tr
                        key={product.id}
                        className="transition-colors hover:bg-bone/35"
                      >
                        <td className="px-5 py-3.5 align-top">
                          <div className="flex items-start gap-3">
                            <div className="relative h-12 w-10 shrink-0 overflow-hidden rounded border border-line/50 bg-bone">
                              {product.localImageUrl ? (
                                <Image
                                  src={product.localImageUrl}
                                  alt={product.name}
                                  fill
                                  sizes="40px"
                                  className="object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center font-display text-2xs uppercase text-muted">
                                  JV
                                </div>
                              )}
                            </div>

                            <div className="min-w-0 max-w-[260px]">
                              <Link
                                href={detailHref}
                                className="font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                              >
                                {product.name}
                              </Link>
                              <p className="mt-0.5 text-xs text-muted break-words [overflow-wrap:anywhere]">
                                {product.club} · {product.season}
                              </p>
                              {(product.badge ||
                                product.isFeatured ||
                                product.isNewArrival) && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  {product.badge && (
                                    <AdminStatusBadge
                                      label={product.badge}
                                      tone="cyan"
                                    />
                                  )}
                                  {product.isFeatured && (
                                    <AdminStatusBadge
                                      label="Featured"
                                      tone="neutral"
                                    />
                                  )}
                                  {product.isNewArrival && (
                                    <AdminStatusBadge
                                      label="New"
                                      tone="neutral"
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="max-w-[180px] px-4 py-3.5 align-top font-mono text-xs text-muted break-all">
                          {product.slug}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <AdminStatusBadge
                            label={product.categoryLabel}
                            tone="storm"
                          />
                        </td>

                        <td className="px-4 py-3.5 text-right align-top font-semibold text-ink tabular-nums whitespace-nowrap">
                          {formatBDT(product.priceBDT)}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <AdminStatusBadge
                            label={product.isActive ? "Active" : "Inactive"}
                            tone={product.isActive ? "success" : "neutral"}
                          />
                        </td>

                        <td className="px-4 py-3.5 text-center align-top font-medium text-ink tabular-nums whitespace-nowrap">
                          {product.variantCount} / 6
                        </td>

                        <td className="px-4 py-3.5 text-center align-top tabular-nums whitespace-nowrap">
                          <AdminStatusBadge
                            label={`${product.availableSizeCount} available`}
                            tone={
                              product.availableSizeCount > 0
                                ? "success"
                                : "warning"
                            }
                          />
                        </td>

                        <td className="px-5 py-3.5 text-right align-top font-semibold text-ink tabular-nums whitespace-nowrap">
                          {countFormatter.format(product.totalStock)} units
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Server-Side Pagination Controls */}
        {totalPages > 1 && (
          <nav
            aria-label="Product catalogue pagination"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line/35 px-5 py-4 sm:px-6"
          >
            <p className="text-xs text-muted tabular-nums">
              Page <strong className="font-semibold text-ink">{currentPage}</strong>{" "}
              of <strong className="font-semibold text-ink">{totalPages}</strong>{" "}
              ({countFormatter.format(totalFiltered)} total matching records)
            </p>

            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Link
                  href={buildAdminProductsHref(filters, {
                    page: currentPage - 1,
                  })}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line bg-paper px-3.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-ink transition-colors hover:border-storm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Previous
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="inline-flex h-9 cursor-not-allowed items-center justify-center rounded-md border border-line/40 bg-bone/50 px-3.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted/60"
                >
                  Previous
                </span>
              )}

              {currentPage < totalPages ? (
                <Link
                  href={buildAdminProductsHref(filters, {
                    page: currentPage + 1,
                  })}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-line bg-paper px-3.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-ink transition-colors hover:border-storm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Next
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="inline-flex h-9 cursor-not-allowed items-center justify-center rounded-md border border-line/40 bg-bone/50 px-3.5 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted/60"
                >
                  Next
                </span>
              )}
            </div>
          </nav>
        )}
      </section>
    </div>
  );
}

export default AdminProductsCatalogue;
