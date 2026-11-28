import type { AdminInventoryFilterState } from "@/types/admin";

/**
 * Builds a clean, URL-encoded `/admin/inventory` href preserving active search,
 * category, stock status, product active status, size, and sort order.
 */
export function buildAdminInventoryHref(
  filters: AdminInventoryFilterState,
  overrides: Partial<AdminInventoryFilterState> = {},
): string {
  const merged: AdminInventoryFilterState = {
    ...filters,
    ...overrides,
  };

  const params = new URLSearchParams();

  if (merged.q.trim().length > 0) {
    params.set("q", merged.q.trim());
  }
  if (merged.category !== "all") {
    params.set("category", merged.category);
  }
  if (merged.stockStatus !== "all") {
    params.set("stockStatus", merged.stockStatus);
  }
  if (merged.active !== "all") {
    params.set("active", merged.active);
  }
  if (merged.size !== "all") {
    params.set("size", merged.size);
  }
  if (merged.sort !== "stock_asc") {
    params.set("sort", merged.sort);
  }
  if (merged.page > 1) {
    params.set("page", String(merged.page));
  }

  const query = params.toString();
  return query.length > 0 ? `/admin/inventory?${query}` : "/admin/inventory";
}

export function hasActiveInventoryFilters(
  filters: AdminInventoryFilterState,
): boolean {
  return (
    filters.q.length > 0 ||
    filters.category !== "all" ||
    filters.stockStatus !== "all" ||
    filters.active !== "all" ||
    filters.size !== "all" ||
    filters.sort !== "stock_asc"
  );
}
