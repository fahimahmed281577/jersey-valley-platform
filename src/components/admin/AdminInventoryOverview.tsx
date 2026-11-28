import Image from "next/image";
import Link from "next/link";
import {
  AdminStatusBadge,
  type AdminBadgeTone,
} from "@/components/admin/AdminStatusBadge";
import {
  buildAdminInventoryHref,
  hasActiveInventoryFilters,
} from "@/lib/admin-inventory-url";
import { cn } from "@/lib/cn";
import { LOW_STOCK_THRESHOLD } from "@/types/catalogue";
import type {
  AdminInventoryListData,
  AdminInventoryStockStatus,
  AdminInventoryVariantRow,
} from "@/types/admin";

export type AdminInventoryOverviewProps = {
  data: AdminInventoryListData;
};

const countFormatter = new Intl.NumberFormat("en-US");

function stockStatusBadge(status: AdminInventoryStockStatus): {
  label: string;
  tone: AdminBadgeTone;
} {
  switch (status) {
    case "out_of_stock":
      return {
        label: "Out of Stock (0)",
        tone: "danger",
      };
    case "low_stock":
      return {
        label: `Low Stock (1–${LOW_STOCK_THRESHOLD})`,
        tone: "warning",
      };
    case "healthy_stock":
      return {
        label: `Healthy (>${LOW_STOCK_THRESHOLD})`,
        tone: "success",
      };
    case "unavailable":
      return {
        label: "Unavailable (Disabled)",
        tone: "neutral",
      };
  }
}

type ContiguousProductGroup = {
  groupKey: string;
  productId: string;
  productName: string;
  productSlug: string;
  club: string;
  season: string;
  categoryLabel: string;
  productActive: boolean;
  localImageUrl: string | null;
  rows: AdminInventoryVariantRow[];
};

/**
 * Groups contiguous rows sharing the same `productId` while strictly preserving
 * the active server-side sort order across all rows on the page.
 */
function groupContiguousVariantsByProduct(
  variants: readonly AdminInventoryVariantRow[],
): ContiguousProductGroup[] {
  const groups: ContiguousProductGroup[] = [];

  for (const row of variants) {
    const prev = groups[groups.length - 1];
    if (prev && prev.productId === row.productId) {
      prev.rows.push(row);
      continue;
    }

    groups.push({
      groupKey: `${row.productId}-${row.variantId}`,
      productId: row.productId,
      productName: row.productName,
      productSlug: row.productSlug,
      club: row.club,
      season: row.season,
      categoryLabel: row.categoryLabel,
      productActive: row.productActive,
      localImageUrl: row.localImageUrl,
      rows: [row],
    });
  }

  return groups;
}

export function AdminInventoryOverview({ data }: AdminInventoryOverviewProps) {
  const {
    summary,
    filters,
    presentSizes,
    variants,
    lowStockAlerts,
    pendingDemandAvailable,
    pageSize,
    currentPage,
    totalFiltered,
    totalPages,
  } = data;

  const summaryCards: ReadonlyArray<{
    label: string;
    value: number;
    caption: string;
    href?: string;
    isSelected?: boolean;
  }> = [
    {
      label: "Total Products",
      value: summary.totalProducts,
      caption: `${countFormatter.format(summary.activeProducts)} active in catalogue`,
    },
    {
      label: "Total Variants",
      value: summary.totalVariants,
      caption: "All configured size rows",
      href: buildAdminInventoryHref(filters, {
        stockStatus: "all",
        active: "all",
        page: 1,
      }),
      isSelected: filters.stockStatus === "all" && filters.active === "all",
    },
    {
      label: "Total Stock Units",
      value: summary.totalStockUnits,
      caption: "Current recorded units",
    },
    {
      label: "Available Variants",
      value: summary.availableVariants,
      caption: "Enabled & stock > 0",
    },
    {
      label: "Out-of-Stock Variants",
      value: summary.outOfStockVariants,
      caption: "Enabled & stock = 0",
      href: buildAdminInventoryHref(filters, {
        stockStatus: "out_of_stock",
        page: 1,
      }),
      isSelected: filters.stockStatus === "out_of_stock",
    },
    {
      label: "Unavailable Variants",
      value: summary.unavailableVariants,
      caption: "is_available = false",
      href: buildAdminInventoryHref(filters, {
        stockStatus: "unavailable",
        page: 1,
      }),
      isSelected: filters.stockStatus === "unavailable",
    },
    {
      label: "Low-Stock Alerts",
      value: summary.lowStockVariants,
      caption: `Active kits ≤ ${LOW_STOCK_THRESHOLD} units`,
      href: buildAdminInventoryHref(filters, {
        active: "active",
        stockStatus: "low_stock",
        page: 1,
      }),
      isSelected:
        filters.active === "active" && filters.stockStatus === "low_stock",
    },
  ];

  // Ensure selected size remains selectable even if DB now has 0 rows of that size
  const sizeOptions =
    filters.size !== "all" && !presentSizes.includes(filters.size)
      ? [...presentSizes, filters.size]
      : presentSizes;

  const rangeStart =
    totalFiltered === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd =
    totalFiltered === 0
      ? 0
      : Math.min(totalFiltered, rangeStart + variants.length - 1);

  const filtersActive = hasActiveInventoryFilters(filters);
  const groupedVariants = groupContiguousVariantsByProduct(variants);

  return (
    <div className="flex flex-col gap-6">
      {/* Operational Notice: Current Recorded Stock vs Pending Demand */}
      <div className="rounded-lg border border-line/50 bg-bone/60 px-4 py-3 text-xs leading-relaxed text-ink sm:px-5">
        <strong className="font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-storm">
          Recorded Stock Notice:
        </strong>{" "}
        All quantities reflect{" "}
        <strong className="font-semibold">current recorded stock</strong> in{" "}
        <code className="font-mono text-2xs">product_variants.stock_quantity</code>,{" "}
        not guaranteed or reserved available stock. Stock is deducted only upon
        order confirmation.
        {pendingDemandAvailable && (
          <>
            {" "}
            Pending demand figures show{" "}
            <strong className="font-semibold">
              informational undeducted units
            </strong>{" "}
            from active orders (<code className="font-mono text-2xs">Order Placed</code>,{" "}
            <code className="font-mono text-2xs">Confirmed</code>,{" "}
            <code className="font-mono text-2xs">Shipped</code> with{" "}
            <code className="font-mono text-2xs">stock_deducted = false</code>) and
            are not reserved.
          </>
        )}
      </div>

      {/* 7 Exact Database-Derived Inventory Summary Cards */}
      <section aria-label="Inventory summary metrics">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
          {summaryCards.map((card) => {
            const cardContent = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted break-words">
                    {card.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 h-2 w-2 shrink-0 rounded-full",
                      card.isSelected
                        ? "bg-cyan ring-2 ring-storm"
                        : "bg-line/50",
                    )}
                  />
                </div>
                <p className="mt-3 min-w-0 font-display text-2xl leading-none tracking-tight text-ink tabular-nums break-words [overflow-wrap:anywhere] sm:text-3xl">
                  {countFormatter.format(card.value)}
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
                  {cardContent}
                </Link>
              );
            }

            return (
              <div
                key={card.label}
                className="flex min-w-0 flex-col justify-between rounded-lg border border-line/50 bg-paper p-4"
              >
                {cardContent}
              </div>
            );
          })}
        </div>
      </section>

      {/* Dedicated Operational Low-Stock Monitoring Section (Active Products <= 3 Units) */}
      <section
        aria-labelledby="inventory-low-stock-heading"
        className="rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/35 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="inventory-low-stock-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Operational Low-Stock Monitor
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Active catalogue products with available size variants holding ≤{" "}
              {LOW_STOCK_THRESHOLD} recorded units (sorted lowest stock first;
              unavailable &amp; inactive variants excluded).
            </p>
          </div>

          <AdminStatusBadge
            label={`${countFormatter.format(summary.lowStockVariants)} ${summary.lowStockVariants === 1 ? "Alert" : "Alerts"}`}
            tone={summary.lowStockVariants > 0 ? "warning" : "success"}
          />
        </div>

        {lowStockAlerts.length === 0 ? (
          <div className="px-5 py-9 text-center sm:px-6">
            <p className="font-display text-lg uppercase tracking-tight text-ink">
              {summary.activeProducts === 0
                ? "No Active Products in Catalogue"
                : "No Operational Low-Stock Alerts"}
            </p>
            <p className="mx-auto mt-1.5 max-w-lg text-sm leading-relaxed text-muted">
              {summary.activeProducts === 0
                ? "There are currently zero active products in the database."
                : `Every enabled size variant across active products currently holds more than ${LOW_STOCK_THRESHOLD} recorded units.`}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 divide-y divide-line/35 md:grid-cols-2 md:divide-y-0 md:gap-px md:bg-line/30">
              {lowStockAlerts.map((alert) => {
                const productDetailHref = `/admin/products/${encodeURIComponent(alert.productId)}`;
                const isZero = alert.stockQuantity === 0;
                return (
                  <div
                    key={alert.variantId}
                    className="flex min-w-0 items-start justify-between gap-3 bg-paper px-5 py-3.5 sm:items-center sm:px-6"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        href={productDetailHref}
                        className="block min-w-0 max-w-full font-semibold text-sm text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                      >
                        {alert.productName}
                      </Link>
                      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted">
                        <span className="min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
                          {alert.club}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex max-w-full items-center rounded border border-storm bg-storm px-1.5 py-0.5 font-display text-2xs uppercase text-white break-words [overflow-wrap:anywhere]">
                          Size {alert.size}
                        </span>
                        {pendingDemandAvailable &&
                          alert.pendingDemandUnits !== null &&
                          alert.pendingDemandUnits > 0 && (
                            <span className="max-w-full rounded border border-warning/35 bg-warning/10 px-1.5 py-0.5 text-2xs font-semibold text-warning tabular-nums break-words [overflow-wrap:anywhere]">
                              Pending demand: {alert.pendingDemandUnits} (info only)
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-display text-xl leading-none text-ink tabular-nums">
                        {countFormatter.format(alert.stockQuantity)}{" "}
                        <span className="font-sans text-2xs font-semibold uppercase text-muted">
                          {alert.stockQuantity === 1 ? "unit" : "units"}
                        </span>
                      </span>
                      <AdminStatusBadge
                        label={isZero ? "Zero Stock" : "Low Stock"}
                        tone={isZero ? "danger" : "warning"}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {summary.lowStockVariants > lowStockAlerts.length && (
              <div className="border-t border-line/35 bg-bone/40 px-5 py-3 text-xs text-muted sm:px-6">
                Showing top {countFormatter.format(lowStockAlerts.length)} lowest-stock
                variants of {countFormatter.format(summary.lowStockVariants)} total
                qualifying alerts. Use the inventory filters below to inspect all
                rows.
              </div>
            )}
          </>
        )}
      </section>

      {/* Server-Side Search, Filter & Sort Form */}
      <section
        aria-label="Search and filter inventory variants"
        className="rounded-lg border border-line/50 bg-paper p-5 sm:p-6"
      >
        <form
          method="get"
          action="/admin/inventory"
          className="flex flex-col gap-4"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
            {/* Search */}
            <div className="lg:col-span-4">
              <label
                htmlFor="inventory-q"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Search Product Name, Slug, or Club
              </label>
              <input
                id="inventory-q"
                name="q"
                type="search"
                defaultValue={filters.q}
                maxLength={80}
                placeholder="Real Madrid, argentina-home, Brazil..."
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink placeholder:text-muted/70 focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              />
            </div>

            {/* Category */}
            <div className="lg:col-span-3">
              <label
                htmlFor="inventory-category"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Category
              </label>
              <select
                id="inventory-category"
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

            {/* Stock Status */}
            <div className="lg:col-span-3">
              <label
                htmlFor="inventory-stock-status"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Stock Status
              </label>
              <select
                id="inventory-stock-status"
                name="stockStatus"
                defaultValue={filters.stockStatus}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Stock States</option>
                <option value="out_of_stock">Out of Stock (0)</option>
                <option value="low_stock">
                  Low Stock (1–{LOW_STOCK_THRESHOLD})
                </option>
                <option value="healthy_stock">
                  Healthy Stock (&gt;{LOW_STOCK_THRESHOLD})
                </option>
                <option value="unavailable">Unavailable (Disabled)</option>
              </select>
            </div>

            {/* Product Status */}
            <div className="lg:col-span-2">
              <label
                htmlFor="inventory-active"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Product Status
              </label>
              <select
                id="inventory-active"
                name="active"
                defaultValue={filters.active}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Products</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:grid-cols-12">
            {/* Size (strictly values present in existing DB) */}
            <div className="lg:col-span-3">
              <label
                htmlFor="inventory-size"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Size (Database Values)
              </label>
              <select
                id="inventory-size"
                name="size"
                defaultValue={filters.size}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="all">All Present Sizes</option>
                {sizeOptions.map((sz) => (
                  <option key={sz} value={sz}>
                    Size {sz}
                  </option>
                ))}
              </select>
            </div>

            {/* Sort */}
            <div className="lg:col-span-5">
              <label
                htmlFor="inventory-sort"
                className="block text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted"
              >
                Sort Order
              </label>
              <select
                id="inventory-sort"
                name="sort"
                defaultValue={filters.sort}
                className="mt-1.5 h-10 w-full rounded-md border border-line bg-bone/40 px-3 text-sm text-ink focus:border-storm focus:bg-paper focus:outline-none focus:ring-2 focus:ring-accent-text/30"
              >
                <option value="stock_asc">Lowest Stock First</option>
                <option value="stock_desc">Highest Stock First</option>
                <option value="name_asc">Product Name: A to Z</option>
                <option value="name_desc">Product Name: Z to A</option>
                <option value="size_asc">Size: Ascending (S → XXXL)</option>
                <option value="size_desc">Size: Descending (XXXL → S)</option>
              </select>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2 lg:col-span-4 lg:justify-end">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Apply Filters
              </button>

              {filtersActive && (
                <Link
                  href="/admin/inventory"
                  className="inline-flex h-10 items-center justify-center rounded-md border border-line bg-bone px-4 text-sm font-semibold text-ink transition-colors hover:border-storm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear Filters
                </Link>
              )}
            </div>
          </div>
        </form>
      </section>

      {/* Inventory Variants Ledger (Product-Grouped Mobile Cards & Responsive Table) */}
      <section
        aria-labelledby="inventory-ledger-heading"
        className="rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/35 px-5 py-4 sm:px-6">
          <div>
            <h2
              id="inventory-ledger-heading"
              className="font-display text-xl uppercase tracking-tight text-ink"
            >
              Variant Inventory Ledger
            </h2>
            <p className="mt-0.5 text-xs text-muted tabular-nums">
              {totalFiltered === 0
                ? "0 matching size variants"
                : `Showing ${countFormatter.format(rangeStart)}–${countFormatter.format(rangeEnd)} of ${countFormatter.format(totalFiltered)} size variants (select any product for full variant breakdown)`}
            </p>
          </div>

          <AdminStatusBadge
            label={`Page ${currentPage} of ${totalPages}`}
            tone="neutral"
          />
        </div>

        {variants.length === 0 ? (
          <div className="px-5 py-12 text-center sm:px-6">
            <p className="font-display text-xl uppercase tracking-tight text-ink">
              {summary.totalVariants === 0
                ? "No Inventory Variants in Database"
                : "No Matching Inventory Variants"}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              {summary.totalVariants === 0
                ? "No product_variants records currently exist in the Jersey Valley database."
                : "No size variants matched your current search, category, stock status, product status, or size filters."}
            </p>
            {filtersActive && (
              <div className="mt-5">
                <Link
                  href="/admin/inventory"
                  className="inline-flex h-9 items-center justify-center rounded-md bg-storm px-4 text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-white transition-colors hover:bg-ink-soft"
                >
                  Reset Search & Filters
                </Link>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Structured Product-Grouped Cards (< md) — Zero Horizontal Overflow */}
            <div className="divide-y divide-line/40 md:hidden">
              {groupedVariants.map((group) => {
                const productDetailHref = `/admin/products/${encodeURIComponent(group.productId)}`;
                return (
                  <article
                    key={group.groupKey}
                    className="flex flex-col gap-3.5 p-4 sm:p-5"
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded border border-line/50 bg-bone">
                        {group.localImageUrl ? (
                          <Image
                            src={group.localImageUrl}
                            alt={group.productName}
                            fill
                            sizes="48px"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-display text-2xs uppercase text-muted">
                            JV
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <Link
                            href={productDetailHref}
                            className="min-w-0 max-w-full font-semibold text-sm text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                          >
                            {group.productName}
                          </Link>
                          <AdminStatusBadge
                            label={group.productActive ? "Active" : "Inactive"}
                            tone={group.productActive ? "success" : "neutral"}
                          />
                        </div>

                        <p className="mt-0.5 text-xs text-muted break-words [overflow-wrap:anywhere]">
                          {group.club} · {group.season}
                        </p>
                        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
                          <AdminStatusBadge
                            label={group.categoryLabel}
                            tone="storm"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Grouped Variant Rows inside Product Card */}
                    <div className="flex min-w-0 flex-col gap-2">
                      {group.rows.map((row) => {
                        const badge = stockStatusBadge(row.stockStatus);
                        return (
                          <div
                            key={row.variantId}
                            className="min-w-0 rounded-md border border-line/40 bg-bone/50 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex min-h-7 min-w-11 max-w-full items-center justify-center rounded border border-storm bg-storm px-2 py-0.5 text-center font-display text-sm uppercase leading-tight text-white break-words [overflow-wrap:anywhere]">
                                {row.size}
                              </span>
                              <AdminStatusBadge
                                label={badge.label}
                                tone={badge.tone}
                              />
                            </div>

                            <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                              <div className="min-w-0">
                                <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                                  Recorded Stock
                                </p>
                                <p className="mt-0.5 font-semibold text-ink tabular-nums break-words [overflow-wrap:anywhere]">
                                  {countFormatter.format(row.stockQuantity)}{" "}
                                  {row.stockQuantity === 1 ? "unit" : "units"}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <p className="text-2xs uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                                  Availability
                                </p>
                                <p className="mt-0.5 font-medium text-ink break-words">
                                  {row.isAvailable
                                    ? "Enabled (true)"
                                    : "Disabled (false)"}
                                </p>
                              </div>
                            </div>

                            {pendingDemandAvailable &&
                              row.pendingDemandUnits !== null && (
                                <p className="mt-2 border-t border-line/30 pt-2 text-2xs text-muted tabular-nums">
                                  Informational pending demand:{" "}
                                  <strong className="font-semibold text-ink">
                                    {countFormatter.format(row.pendingDemandUnits)}{" "}
                                    {row.pendingDemandUnits === 1
                                      ? "unit"
                                      : "units"}
                                  </strong>{" "}
                                  (not reserved)
                                </p>
                              )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-end">
                      <Link
                        href={productDetailHref}
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-paper px-3 py-1.5 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-ink transition-colors hover:border-storm"
                      >
                        Product Variant Breakdown
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Tablet & Desktop Table (>= md) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line/45 bg-bone/60 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-muted">
                    <th scope="col" className="px-5 py-3">
                      Product
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Category
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Product Status
                    </th>
                    <th scope="col" className="px-4 py-3 text-center">
                      Size
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Recorded Stock
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Variant Availability
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Stock Status
                    </th>
                    {pendingDemandAvailable && (
                      <th scope="col" className="px-5 py-3 text-right">
                        Pending Demand (Info)
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/35">
                  {groupedVariants.flatMap((group) =>
                    group.rows.map((row, rowIndex) => {
                      const badge = stockStatusBadge(row.stockStatus);
                      const productDetailHref = `/admin/products/${encodeURIComponent(row.productId)}`;
                      const isContinuation = rowIndex > 0;

                      return (
                        <tr
                          key={row.variantId}
                          className={cn(
                            "transition-colors hover:bg-bone/35",
                            isContinuation && "bg-bone/15",
                          )}
                        >
                          <td className="px-5 py-3.5 align-top">
                            <div className="flex items-start gap-3">
                              <div className="relative h-11 w-9 shrink-0 overflow-hidden rounded border border-line/50 bg-bone">
                                {row.localImageUrl ? (
                                  <Image
                                    src={row.localImageUrl}
                                    alt={row.productName}
                                    fill
                                    sizes="36px"
                                    className="object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center font-display text-2xs uppercase text-muted">
                                    JV
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 max-w-[250px]">
                                <Link
                                  href={productDetailHref}
                                  className="font-semibold text-accent-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text break-words [overflow-wrap:anywhere]"
                                >
                                  {row.productName}
                                </Link>
                                <p className="mt-0.5 text-xs text-muted break-words [overflow-wrap:anywhere]">
                                  {row.club} · {row.season}
                                </p>
                                <p className="mt-0.5 font-mono text-2xs text-muted break-all">
                                  {row.productSlug}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <AdminStatusBadge
                              label={row.categoryLabel}
                              tone="storm"
                            />
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <AdminStatusBadge
                              label={row.productActive ? "Active" : "Inactive"}
                              tone={row.productActive ? "success" : "neutral"}
                            />
                          </td>

                          <td className="px-4 py-3.5 text-center align-top">
                            <span className="inline-flex min-h-7 min-w-11 max-w-[180px] items-center justify-center rounded border border-storm bg-storm px-2 py-0.5 text-center font-display text-sm uppercase leading-tight text-white break-words [overflow-wrap:anywhere]">
                              {row.size}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 text-right align-top font-semibold text-ink tabular-nums whitespace-nowrap">
                            {countFormatter.format(row.stockQuantity)}{" "}
                            {row.stockQuantity === 1 ? "unit" : "units"}
                          </td>

                          <td className="px-4 py-3.5 align-top whitespace-nowrap">
                            <span className="text-xs font-medium text-ink">
                              {row.isAvailable
                                ? "Available (Enabled)"
                                : "Unavailable (Disabled)"}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <AdminStatusBadge
                              label={badge.label}
                              tone={badge.tone}
                            />
                          </td>

                          {pendingDemandAvailable && (
                            <td className="px-5 py-3.5 text-right align-top tabular-nums whitespace-nowrap">
                              {row.pendingDemandUnits !== null &&
                              row.pendingDemandUnits > 0 ? (
                                <span className="inline-flex items-center rounded border border-warning/35 bg-warning/10 px-2 py-0.5 text-2xs font-semibold text-warning">
                                  {countFormatter.format(row.pendingDemandUnits)}{" "}
                                  pending
                                </span>
                              ) : (
                                <span className="text-xs text-muted">0</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Server-Side Pagination Controls */}
        {totalPages > 1 && (
          <nav
            aria-label="Inventory pagination"
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line/35 px-5 py-4 sm:px-6"
          >
            <p className="text-xs text-muted tabular-nums">
              Page{" "}
              <strong className="font-semibold text-ink">{currentPage}</strong>{" "}
              of{" "}
              <strong className="font-semibold text-ink">{totalPages}</strong> (
              {countFormatter.format(totalFiltered)} matching variants)
            </p>

            <div className="flex items-center gap-2">
              {currentPage > 1 ? (
                <Link
                  href={buildAdminInventoryHref(filters, {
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
                  href={buildAdminInventoryHref(filters, {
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

export default AdminInventoryOverview;
