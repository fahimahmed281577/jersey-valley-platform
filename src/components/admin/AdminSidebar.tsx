"use client";

import { Fragment } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import {
  ADMIN_NAV_ITEMS,
  isAdminNavItemActive,
  type AdminNavItem,
} from "@/lib/admin-nav";
import { AdminBrandMark, AdminNavIcon } from "@/components/admin/AdminIcons";
import { AdminLogoutButton } from "@/components/admin/AdminLogoutButton";

export type AdminSidebarProps = {
  writesEnabled: boolean;
  role?: "owner" | "moderator";
  permissions?: readonly string[];
  openIncompleteCount?: number;
  pendingReviewsCount?: number;
};

function canViewAdminNavItem(
  item: AdminNavItem,
  role: "owner" | "moderator",
  permissions?: readonly string[],
): boolean {
  if (role === "owner" || !permissions) return true;
  switch (item.id) {
    case "overview":
      return permissions.includes("dashboard:view");
    case "orders":
      return (
        permissions.includes("orders:view") ||
        permissions.includes("orders:manage")
      );
    case "products":
    case "inventory":
      return (
        permissions.includes("products:view") ||
        permissions.includes("products:manage")
      );
    case "settings":
      return permissions.includes("cms:manage");
    default:
      return false;
  }
}

export function AdminSidebar({
  writesEnabled,
  role = "owner",
  permissions,
  openIncompleteCount = 0,
  pendingReviewsCount = 0,
}: AdminSidebarProps) {
  const pathname = usePathname() ?? "/admin";
  const visibleItems = ADMIN_NAV_ITEMS.filter((item) =>
    canViewAdminNavItem(item, role, permissions),
  );
  const showCustomersLink =
    Array.isArray(permissions) &&
    (role === "owner" || permissions.includes("customers:view"));
  const showOrdersOpsLinks =
    Array.isArray(permissions) &&
    (role === "owner" ||
      permissions.includes("orders:view") ||
      permissions.includes("orders:manage"));
  const showCouponsLink =
    Array.isArray(permissions) &&
    (role === "owner" || permissions.includes("coupons:manage"));
  const showAnalyticsLink =
    Array.isArray(permissions) &&
    (role === "owner" || permissions.includes("analytics:view"));
  const showReviewsLink =
    Array.isArray(permissions) &&
    (role === "owner" || permissions.includes("reviews:manage"));
  const customersActive = isAdminNavItemActive("/admin/customers", pathname);
  const incompleteActive = isAdminNavItemActive(
    "/admin/incomplete-orders",
    pathname,
  );
  const printQueueActive = isAdminNavItemActive("/admin/print-queue", pathname);
  const couponsActive = isAdminNavItemActive("/admin/coupons", pathname);
  const analyticsActive = isAdminNavItemActive("/admin/analytics", pathname);
  const reviewsActive = isAdminNavItemActive("/admin/reviews", pathname);

  return (
    <aside
      aria-label="Admin sidebar"
      className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col border-r border-white/15 bg-storm text-white"
    >
      {/* Brand Lockup */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/15 px-6">
        <Link
          href="/admin"
          className="flex items-center gap-3 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          aria-label="Jersey Valley Admin — Overview"
        >
          <AdminBrandMark className="h-7 w-9 shrink-0" />
          <div className="flex flex-col">
            <span className="font-display text-lg uppercase leading-none tracking-normal text-white">
              JERSEY VALLEY
            </span>
            <span className="mt-0.5 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-cyan">
              Operations Room
            </span>
          </div>
        </Link>
      </div>

      {/* Primary Admin Navigation */}
      <nav aria-label="Admin workspace" className="flex-1 overflow-y-auto px-3 py-5">
        <p className="px-3 pb-2 text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-white/60">
          Workspace
        </p>
        <ul className="flex flex-col gap-1">
          {visibleItems.map((item) => {
            const active = item.enabled && isAdminNavItemActive(item.href, pathname);

            if (!item.enabled) {
              return (
                <li key={item.id}>
                  <span
                    aria-disabled="true"
                    title={`${item.label} — ${item.stageNote ?? "Coming later"}`}
                    className="flex cursor-not-allowed select-none items-center justify-between gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-white/45"
                  >
                    <span className="flex items-center gap-3">
                      <AdminNavIcon id={item.id} className="h-4 w-4 shrink-0 opacity-60" />
                      <span>{item.label}</span>
                    </span>
                    <span className="rounded-sm border border-white/15 bg-white/5 px-1.5 py-0.5 text-2xs uppercase tracking-wider text-white/60">
                      {item.stageNote ?? "Coming later"}
                    </span>
                  </span>
                </li>
              );
            }

            return (
              <Fragment key={item.id}>
                <li>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                      active
                        ? "bg-cyan font-semibold text-storm"
                        : "text-white hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <AdminNavIcon
                      id={item.id}
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-storm" : "text-cyan",
                      )}
                    />
                    <span>{item.label}</span>
                  </Link>
                </li>

                {item.id === "orders" && showCustomersLink ? (
                  <li>
                    <Link
                      href="/admin/customers"
                      aria-current={customersActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                        customersActive
                          ? "bg-cyan font-semibold text-storm"
                          : "text-white hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={cn(
                          "h-4 w-4 shrink-0",
                          customersActive ? "text-storm" : "text-cyan",
                        )}
                      >
                        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                        <circle cx="9" cy="7" r="4" />
                        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      </svg>
                      <span>Customers</span>
                    </Link>
                  </li>
                ) : null}

                {item.id === "orders" && showOrdersOpsLinks ? (
                  <>
                    <li>
                      <Link
                        href="/admin/incomplete-orders"
                        aria-current={incompleteActive ? "page" : undefined}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                          incompleteActive
                            ? "bg-cyan font-semibold text-storm"
                            : "text-white hover:bg-white/10 hover:text-white",
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={cn(
                              "h-4 w-4 shrink-0",
                              incompleteActive ? "text-storm" : "text-cyan",
                            )}
                          >
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 7v5l3 2" />
                          </svg>
                          <span>Incomplete Orders</span>
                        </span>
                        {openIncompleteCount > 0 ? (
                          <span
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-2xs font-bold tabular-nums",
                              incompleteActive
                                ? "bg-storm text-cyan"
                                : "bg-cyan text-storm",
                            )}
                          >
                            {openIncompleteCount}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                    <li>
                      <Link
                        href="/admin/print-queue"
                        aria-current={printQueueActive ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                          printQueueActive
                            ? "bg-cyan font-semibold text-storm"
                            : "text-white hover:bg-white/10 hover:text-white",
                        )}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className={cn(
                            "h-4 w-4 shrink-0",
                            printQueueActive ? "text-storm" : "text-cyan",
                          )}
                        >
                          <path d="M6 9V2h12v7" />
                          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                          <rect x="6" y="14" width="12" height="8" />
                        </svg>
                        <span>Print Queue</span>
                      </Link>
                    </li>
                  </>
                ) : null}

                {item.id === "inventory" && showCouponsLink ? (
                  <li>
                    <Link
                      href="/admin/coupons"
                      aria-current={couponsActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                        couponsActive
                          ? "bg-cyan font-semibold text-storm"
                          : "text-white hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={cn(
                          "h-4 w-4 shrink-0",
                          couponsActive ? "text-storm" : "text-cyan",
                        )}
                      >
                        <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                        <line x1="7" y1="7" x2="7.01" y2="7" />
                      </svg>
                      <span>Coupons</span>
                    </Link>
                  </li>
                ) : null}

                {item.id === "inventory" && showAnalyticsLink ? (
                  <li>
                    <Link
                      href="/admin/analytics"
                      aria-current={analyticsActive ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                        analyticsActive
                          ? "bg-cyan font-semibold text-storm"
                          : "text-white hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={cn(
                          "h-4 w-4 shrink-0",
                          analyticsActive ? "text-storm" : "text-cyan",
                        )}
                      >
                        <line x1="18" y1="20" x2="18" y2="10" />
                        <line x1="12" y1="20" x2="12" y2="4" />
                        <line x1="6" y1="20" x2="6" y2="14" />
                      </svg>
                      <span>Analytics</span>
                    </Link>
                  </li>
                ) : null}

                {item.id === "inventory" && showReviewsLink ? (
                  <li>
                    <Link
                      href="/admin/reviews"
                      aria-current={reviewsActive ? "page" : undefined}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                        reviewsActive
                          ? "bg-cyan font-semibold text-storm"
                          : "text-white hover:bg-white/10 hover:text-white",
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className={cn(
                            "h-4 w-4 shrink-0",
                            reviewsActive ? "text-storm" : "text-cyan",
                          )}
                        >
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                        <span>Reviews</span>
                      </span>
                      {pendingReviewsCount > 0 ? (
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-2xs font-bold tabular-nums",
                            reviewsActive
                              ? "bg-storm text-cyan"
                              : "bg-cyan text-storm",
                          )}
                        >
                          {pendingReviewsCount}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ) : null}
              </Fragment>
            );
          })}
        </ul>
      </nav>

      {/* Write-Gate Posture + Sign Out */}
      <div className="shrink-0 border-t border-white/15 bg-ink-deep p-4">
        <div className="mb-3 flex items-center justify-between rounded-md border border-white/15 bg-storm px-3 py-2">
          <span className="text-2xs font-medium uppercase tracking-[var(--tracking-wide-caps)] text-white/75">
            Write Gate
          </span>
          <span
            className={cn(
              "rounded-sm px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider",
              writesEnabled
                ? "bg-cyan text-storm"
                : "border border-white/25 bg-white/10 text-white",
            )}
          >
            {writesEnabled ? "Enabled" : "Locked"}
          </span>
        </div>
        <AdminLogoutButton variant="sidebar" />
      </div>
    </aside>
  );
}

export default AdminSidebar;
