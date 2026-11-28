import type { AdminOrdersFilterState } from "@/types/admin";

/**
 * Builds a clean, URL-encoded `/admin/orders` href that preserves active search,
 * filter, and sort parameters across pagination and status quick-links.
 */
export function buildAdminOrdersHref(
  filters: AdminOrdersFilterState,
  overrides: Partial<AdminOrdersFilterState> = {},
): string {
  const merged: AdminOrdersFilterState = {
    ...filters,
    ...overrides,
  };

  const params = new URLSearchParams();

  if (merged.q.trim().length > 0) {
    params.set("q", merged.q.trim());
  }
  if (merged.status !== "all") {
    params.set("status", merged.status);
  }
  if (merged.zone !== "all") {
    params.set("zone", merged.zone);
  }
  if (merged.stock !== "all") {
    params.set("stock", merged.stock);
  }
  if (merged.from.length > 0) {
    params.set("from", merged.from);
  }
  if (merged.to.length > 0) {
    params.set("to", merged.to);
  }
  if (merged.sort !== "newest") {
    params.set("sort", merged.sort);
  }
  if (merged.page > 1) {
    params.set("page", String(merged.page));
  }

  const query = params.toString();
  return query.length > 0 ? `/admin/orders?${query}` : "/admin/orders";
}

export function hasActiveOrderFilters(filters: AdminOrdersFilterState): boolean {
  return (
    filters.q.length > 0 ||
    filters.status !== "all" ||
    filters.zone !== "all" ||
    filters.stock !== "all" ||
    filters.from.length > 0 ||
    filters.to.length > 0 ||
    filters.sort !== "newest"
  );
}
