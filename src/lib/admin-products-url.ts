import type { AdminProductsFilterState } from "@/types/admin";

/**
 * Builds a clean, URL-encoded `/admin/products` href preserving active search,
 * category, active status, availability, price bounds, and sort order.
 */
export function buildAdminProductsHref(
  filters: AdminProductsFilterState,
  overrides: Partial<AdminProductsFilterState> = {},
): string {
  const merged: AdminProductsFilterState = {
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
  if (merged.active !== "all") {
    params.set("active", merged.active);
  }
  if (merged.availability !== "all") {
    params.set("availability", merged.availability);
  }
  if (merged.minPrice !== null) {
    params.set("minPrice", String(merged.minPrice));
  }
  if (merged.maxPrice !== null) {
    params.set("maxPrice", String(merged.maxPrice));
  }
  if (merged.sort !== "newest") {
    params.set("sort", merged.sort);
  }
  if (merged.page > 1) {
    params.set("page", String(merged.page));
  }

  const query = params.toString();
  return query.length > 0 ? `/admin/products?${query}` : "/admin/products";
}

export function hasActiveProductFilters(
  filters: AdminProductsFilterState,
): boolean {
  return (
    filters.q.length > 0 ||
    filters.category !== "all" ||
    filters.active !== "all" ||
    filters.availability !== "all" ||
    filters.minPrice !== null ||
    filters.maxPrice !== null ||
    filters.sort !== "newest"
  );
}
