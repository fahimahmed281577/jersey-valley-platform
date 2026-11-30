/**
 * Jersey Valley — Granular Admin RBAC Permission Registry.
 * ---------------------------------------------------------------------------
 * - Owner (env-configured Super Admin) automatically holds ALL permissions,
 *   including `team:manage`.
 * - Moderators (`public.admin_moderators`) may ONLY be assigned permissions
 *   from `ASSIGNABLE_MODERATOR_PERMISSIONS` — `team:manage` is NEVER assignable
 *   to moderators.
 */

export const ASSIGNABLE_MODERATOR_PERMISSIONS = [
  "dashboard:view",
  "orders:view",
  "orders:manage",
  "customers:view",
  "products:view",
  "products:manage",
  "cms:manage",
  "coupons:manage",
  "analytics:view",
  "reviews:manage",
] as const;

export type ModeratorPermission =
  (typeof ASSIGNABLE_MODERATOR_PERMISSIONS)[number];

export type AdminPermission = ModeratorPermission | "team:manage";

export type AdminRole = "owner" | "moderator";

export type AdminModeratorRecord = {
  id: string;
  name: string;
  email: string;
  permissions: ModeratorPermission[];
  isActive: boolean;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

export type CustomerOrderSummary = {
  id: string;
  orderNumber: string;
  status: string;
  totalBDT: number;
  createdAt: string;
};

export type CustomerDirectoryRecord = {
  id: string;
  fullName: string;
  phone: string;
  phoneNormalized: string;
  email: string | null;
  address: string;
  city: string;
  district: string;
  totalOrders: number;
  totalSpentBDT: number;
  lastOrderId: string | null;
  lastOrderAt: string;
  createdAt: string;
  orders: CustomerOrderSummary[];
};

export const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  ...ASSIGNABLE_MODERATOR_PERMISSIONS,
  "team:manage",
];

export const PERMISSION_METADATA: Record<
  ModeratorPermission,
  { label: string; description: string }
> = {
  "dashboard:view": {
    label: "Dashboard Overview",
    description: "View live KPI telemetry, recent orders, and low-stock watchlist.",
  },
  "orders:view": {
    label: "View Orders",
    description: "Inspect customer orders, delivery details, and order ledger.",
  },
  "orders:manage": {
    label: "Manage Orders & Payments",
    description: "Confirm orders (deduct stock) and verify/reject bKash & Nagad proofs.",
  },
  "customers:view": {
    label: "View Customers Directory",
    description: "View customer names, phone numbers, addresses, order history, and export CSV.",
  },
  "products:view": {
    label: "View Products & Inventory",
    description: "Browse product catalogue, pricing, and per-size variant stock.",
  },
  "products:manage": {
    label: "Manage Products & Media",
    description: "Create, edit, publish/archive products and upload product images.",
  },
  "cms:manage": {
    label: "Storefront CMS Settings",
    description: "Edit logo, hero banners, copy, WhatsApp/payment numbers, delivery & size guide.",
  },
  "coupons:manage": {
    label: "Manage Promo Coupons",
    description: "Create, pause, edit, and delete server-verified promo & discount codes.",
  },
  "analytics:view": {
    label: "View Profit & Size Analytics",
    description: "Inspect Net Profit, COGS, AOV, size-demand breakdown, and top-selling jerseys.",
  },
  "reviews:manage": {
    label: "Moderate Customer Reviews",
    description: "Approve, reject, or delete customer photo reviews before they go live.",
  },
};

export const MODERATOR_PRESETS: Record<
  "order_operator" | "catalog_manager" | "content_editor",
  { label: string; permissions: readonly ModeratorPermission[] }
> = {
  order_operator: {
    label: "Order Operator",
    permissions: ["dashboard:view", "orders:view", "orders:manage", "customers:view"],
  },
  catalog_manager: {
    label: "Catalog Manager",
    permissions: ["dashboard:view", "products:view", "products:manage"],
  },
  content_editor: {
    label: "Content & CMS Editor",
    permissions: ["dashboard:view", "cms:manage"],
  },
};

const ASSIGNABLE_SET = new Set<string>(ASSIGNABLE_MODERATOR_PERMISSIONS);

export function sanitizeModeratorPermissions(
  raw: unknown,
): ModeratorPermission[] {
  if (!Array.isArray(raw)) return [];
  const unique: ModeratorPermission[] = [];
  for (const item of raw) {
    if (
      typeof item === "string" &&
      ASSIGNABLE_SET.has(item) &&
      !unique.includes(item as ModeratorPermission)
    ) {
      unique.push(item as ModeratorPermission);
    }
  }
  return unique;
}

export function hasAdminPermission(
  role: AdminRole,
  permissions: readonly AdminPermission[],
  required: AdminPermission,
): boolean {
  if (role === "owner") return true;
  if (required === "team:manage") return false;
  return permissions.includes(required);
}

/**
 * Resolves the first Admin route a moderator is allowed to visit when they
 * lack `dashboard:view`.
 */
export function resolveFirstPermittedAdminRoute(
  role: AdminRole,
  permissions: readonly AdminPermission[],
): string {
  if (role === "owner" || permissions.includes("dashboard:view")) {
    return "/admin";
  }
  if (permissions.includes("orders:view") || permissions.includes("orders:manage")) {
    return "/admin/orders";
  }
  if (permissions.includes("customers:view")) {
    return "/admin/customers";
  }
  if (permissions.includes("products:view") || permissions.includes("products:manage")) {
    return "/admin/products";
  }
  if (permissions.includes("cms:manage")) {
    return "/admin/settings";
  }
  return "/admin";
}
