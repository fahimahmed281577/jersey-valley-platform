export type AdminNavItem = {
  id: "overview" | "orders" | "products" | "inventory" | "settings";
  label: string;
  href: string;
  enabled: boolean;
  stageNote?: string;
};

/**
 * Stage 1 Admin Navigation Specification.
 * ---------------------------------------------------------------------------
 * Overview (/admin) and System Status (/admin/settings) are live in Stage 1.
 * Orders, Products, and Inventory are visibly disabled until their Stage 2
 * implementation phases are approved, preventing dead links or fake data.
 */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/admin",
    enabled: true,
  },
  {
    id: "orders",
    label: "Orders",
    href: "/admin/orders",
    enabled: true,
  },
  {
    id: "products",
    label: "Products",
    href: "/admin/products",
    enabled: true,
  },
  {
    id: "inventory",
    label: "Inventory",
    href: "/admin/inventory",
    enabled: true,
  },
  {
    id: "settings",
    label: "System Status",
    href: "/admin/settings",
    enabled: true,
  },
] as const;

export function resolveAdminSectionLabel(pathname: string): string {
  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) {
    return "System Status";
  }
  if (pathname === "/admin/orders" || pathname.startsWith("/admin/orders/")) {
    return "Orders";
  }
  if (pathname === "/admin/customers" || pathname.startsWith("/admin/customers/")) {
    return "Customers";
  }
  if (
    pathname === "/admin/incomplete-orders" ||
    pathname.startsWith("/admin/incomplete-orders/")
  ) {
    return "Incomplete Orders";
  }
  if (
    pathname === "/admin/print-queue" ||
    pathname.startsWith("/admin/print-queue/")
  ) {
    return "Print Queue";
  }
  if (
    pathname === "/admin/coupons" ||
    pathname.startsWith("/admin/coupons/")
  ) {
    return "Coupons";
  }
  if (
    pathname === "/admin/analytics" ||
    pathname.startsWith("/admin/analytics/")
  ) {
    return "Analytics";
  }
  if (
    pathname === "/admin/reviews" ||
    pathname.startsWith("/admin/reviews/")
  ) {
    return "Reviews";
  }
  if (pathname === "/admin/products" || pathname.startsWith("/admin/products/")) {
    return "Products";
  }
  if (pathname === "/admin/inventory" || pathname.startsWith("/admin/inventory/")) {
    return "Inventory";
  }
  return "Overview";
}

export function isAdminNavItemActive(itemHref: string, pathname: string): boolean {
  if (itemHref === "/admin") {
    return pathname === "/admin";
  }
  return pathname === itemHref || pathname.startsWith(`${itemHref}/`);
}
