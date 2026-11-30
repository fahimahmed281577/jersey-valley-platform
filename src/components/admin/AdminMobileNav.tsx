"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import {
  ADMIN_NAV_ITEMS,
  isAdminNavItemActive,
  resolveAdminSectionLabel,
} from "@/lib/admin-nav";
import { AdminBrandMark, AdminNavIcon } from "@/components/admin/AdminIcons";
import { AdminLogoutButton } from "@/components/admin/AdminLogoutButton";

export type AdminMobileNavProps = {
  writesEnabled: boolean;
  role?: "owner" | "moderator";
  permissions?: readonly string[];
  openIncompleteCount?: number;
  pendingReviewsCount?: number;
};

const DRAWER_ID = "admin-mobile-drawer";
const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "[tabindex]",
].join(",");

/** A focus target is usable only when it is connected, visible, and enabled. */
function isUsableFocusTarget(
  element: HTMLElement | null,
): element is HTMLElement {
  if (!element || !element.isConnected) return false;
  if (element.hasAttribute("disabled")) return false;
  if (element.hasAttribute("hidden")) return false;
  if (element.getAttribute("aria-disabled") === "true") return false;
  if (element.getAttribute("aria-hidden") === "true") return false;
  if (element.closest("[inert],[hidden],[aria-hidden='true']")) return false;
  if (element.getClientRects().length === 0) return false;

  const style = window.getComputedStyle(element);

  return style.display !== "none" && style.visibility !== "hidden";
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) => element.tabIndex >= 0 && isUsableFocusTarget(element),
  );
}

function focusElement(element: HTMLElement | null): boolean {
  if (!isUsableFocusTarget(element)) return false;

  element.focus({ preventScroll: true });

  return document.activeElement === element;
}

/**
 * Safe focus destination when the original mobile trigger was removed or hidden
 * (for example, after resizing from the mobile drawer into the desktop layout).
 */
function resolveFallbackFocusTarget(): HTMLElement | null {
  const sidebarLink = document.querySelector<HTMLElement>(
    'aside[aria-label="Admin sidebar"] a[href]',
  );

  if (isUsableFocusTarget(sidebarLink)) return sidebarLink;

  const main = document.getElementById("admin-main");

  if (main && !main.hasAttribute("tabindex")) {
    main.setAttribute("tabindex", "-1");
  }

  return main;
}

function isDesktopViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DESKTOP_MEDIA_QUERY).matches
  );
}

export function AdminMobileNav({
  writesEnabled,
  role = "owner",
  permissions,
  openIncompleteCount = 0,
  pendingReviewsCount = 0,
}: AdminMobileNavProps) {
  const pathname = usePathname() ?? "/admin";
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
  const visibleNavItems = ADMIN_NAV_ITEMS.filter((item) => {
    if (role === "owner" || !permissions) return true;
    if (item.id === "overview") return permissions.includes("dashboard:view");
    if (item.id === "orders") {
      return (
        permissions.includes("orders:view") ||
        permissions.includes("orders:manage")
      );
    }
    if (item.id === "products" || item.id === "inventory") {
      return (
        permissions.includes("products:view") ||
        permissions.includes("products:manage")
      );
    }
    if (item.id === "settings") return permissions.includes("cms:manage");
    return false;
  });
  const [drawerOpen, setDrawerOpen] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerOpenRef = useRef(false);
  const pendingRestoreFocusRef = useRef(false);
  const restoreBackgroundRef = useRef<() => void>(() => {});
  const previousPathnameRef = useRef(pathname);

  const sectionLabel = resolveAdminSectionLabel(pathname);

  const openDrawer = useCallback((triggerElement?: HTMLElement | null) => {
    if (isDesktopViewport()) return;

    const activeElement =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
        ? document.activeElement
        : null;

    openerRef.current = triggerElement ?? activeElement ?? triggerRef.current;
    pendingRestoreFocusRef.current = false;
    drawerOpenRef.current = true;
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback((returnFocus = false) => {
    const wasOpen = drawerOpenRef.current;
    drawerOpenRef.current = false;

    if (returnFocus && wasOpen) {
      pendingRestoreFocusRef.current = true;
    }

    restoreBackgroundRef.current();
    setDrawerOpen(false);
  }, []);

  useEffect(() => {
    drawerOpenRef.current = drawerOpen;

    if (!drawerOpen) {
      if (pendingRestoreFocusRef.current) {
        pendingRestoreFocusRef.current = false;
        const preferredTrigger = openerRef.current;
        openerRef.current = null;

        if (
          !focusElement(preferredTrigger) &&
          !focusElement(triggerRef.current)
        ) {
          focusElement(resolveFallbackFocusTarget());
        }
      }
      return;
    }

    if (isDesktopViewport()) {
      closeDrawer(true);
      return;
    }

    const drawer = drawerRef.current;
    if (!drawer) return;

    // Mark every sibling DOM branch outside the modal drawer ancestor chain as
    // `inert` so background controls cannot receive focus, pointer clicks, or
    // assistive-technology traversal while the drawer is open.
    const inerted: Array<{ element: HTMLElement; hadInert: boolean }> = [];
    let branch: HTMLElement | null = drawer;

    while (branch && branch !== document.body) {
      const parent: HTMLElement | null = branch.parentElement;
      if (!parent) break;

      for (const sibling of Array.from(parent.children)) {
        if (sibling === branch || !(sibling instanceof HTMLElement)) continue;

        inerted.push({
          element: sibling,
          hadInert: sibling.hasAttribute("inert"),
        });

        if (!sibling.hasAttribute("inert")) {
          sibling.setAttribute("inert", "");
        }
      }

      branch = parent;
    }

    let backgroundRestored = false;
    const restoreBackground = () => {
      if (backgroundRestored) return;
      backgroundRestored = true;

      for (const { element, hadInert } of inerted) {
        if (!hadInert) {
          element.removeAttribute("inert");
        }
      }

      inerted.length = 0;
      restoreBackgroundRef.current = () => {};
    };
    restoreBackgroundRef.current = restoreBackground;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Move focus inside the open modal immediately (preferring the close button).
    const closeButton = closeButtonRef.current;
    const initialTarget =
      (closeButton && isUsableFocusTarget(closeButton) ? closeButton : null) ??
      getFocusableElements(drawer)[0] ??
      drawer;

    initialTarget.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!drawerOpenRef.current) return;

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDrawer(true);
        return;
      }

      if (
        event.key !== "Tab" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }

      const focusable = getFocusableElements(drawer);

      if (focusable.length === 0) {
        event.preventDefault();
        drawer.focus({ preventScroll: true });
        return;
      }

      const active = document.activeElement;
      const currentIndex =
        active instanceof HTMLElement ? focusable.indexOf(active) : -1;

      event.preventDefault();

      if (currentIndex === -1) {
        const fallbackTarget = event.shiftKey
          ? focusable[focusable.length - 1]
          : focusable[0];
        fallbackTarget.focus({ preventScroll: true });
        return;
      }

      const nextIndex = event.shiftKey
        ? (currentIndex - 1 + focusable.length) % focusable.length
        : (currentIndex + 1) % focusable.length;

      focusable[nextIndex].focus({ preventScroll: true });
    };

    // Defensive focus-escape guard if programmatic focus targets an outside node.
    const onFocusIn = (event: FocusEvent) => {
      if (!drawerOpenRef.current) return;
      if (event.target instanceof Node && drawer.contains(event.target)) return;

      const [first] = getFocusableElements(drawer);
      (first ?? drawer).focus({ preventScroll: true });
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn);
      document.body.style.overflow = previousBodyOverflow;
      restoreBackground();
    };
  }, [drawerOpen, closeDrawer]);

  // Close the drawer cleanly whenever the active Admin route changes.
  useEffect(() => {
    if (previousPathnameRef.current === pathname) return;
    previousPathnameRef.current = pathname;

    if (drawerOpenRef.current) {
      closeDrawer(true);
    }
  }, [pathname, closeDrawer]);

  // Crossing into the desktop (>= 1024px) layout must release modal state and inertness.
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const desktopQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);

    const handleViewportCheck = () => {
      if (desktopQuery.matches && drawerOpenRef.current) {
        closeDrawer(true);
      }
    };

    desktopQuery.addEventListener("change", handleViewportCheck);
    window.addEventListener("resize", handleViewportCheck);

    return () => {
      desktopQuery.removeEventListener("change", handleViewportCheck);
      window.removeEventListener("resize", handleViewportCheck);
    };
  }, [closeDrawer]);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/15 bg-storm text-white lg:hidden">
        <div className="flex h-14 w-full items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link
              href="/admin"
              className="flex shrink-0 items-center gap-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
              aria-label="Jersey Valley Admin — Overview"
            >
              <AdminBrandMark className="h-6 w-8 shrink-0" />
              <span className="font-display text-base uppercase leading-none text-white">
                JV ADMIN
              </span>
            </Link>
            <span aria-hidden="true" className="text-white/35 md:hidden">
              /
            </span>
            <span className="truncate text-xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-cyan md:hidden">
              {sectionLabel}
            </span>
          </div>

          {/* Inline Tablet Navigation (md..lg-1) */}
          <nav
            aria-label="Admin workspace"
            className="hidden items-center gap-1 md:flex"
          >
            {visibleNavItems.filter((item) => item.enabled).map((item) => {
              const active = isAdminNavItemActive(item.href, pathname);
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                    active
                      ? "bg-cyan text-storm"
                      : "text-white/80 hover:bg-white/10 hover:text-white",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden items-center gap-1 rounded-md border border-white/20 px-2.5 py-1.5 text-xs font-semibold text-white/85 transition-colors hover:border-cyan hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan md:inline-flex"
            >
              <span>View Storefront</span>
              <span aria-hidden="true">↗</span>
            </Link>

            <button
              ref={triggerRef}
              type="button"
              aria-label={
                drawerOpen
                  ? "Close admin navigation menu"
                  : "Open admin navigation menu"
              }
              aria-haspopup="dialog"
              aria-expanded={drawerOpen}
              aria-controls={DRAWER_ID}
              onClick={(event) =>
                drawerOpen ? closeDrawer(true) : openDrawer(event.currentTarget)
              }
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-white/20 text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan md:hidden"
            >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          </div>
        </div>
      </header>

      {drawerOpen ? (
        <div
          ref={drawerRef}
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
          id={DRAWER_ID}
          tabIndex={-1}
        >
          {/* Backdrop */}
          <div
            data-admin-drawer-backdrop="true"
            aria-hidden="true"
            onClick={() => closeDrawer(true)}
            className="fixed inset-0 bg-ink-deep/75 backdrop-blur-xs"
          />

          {/* Drawer Panel */}
          <div className="relative z-10 flex h-full w-full max-w-xs flex-col border-r border-white/15 bg-storm text-white shadow-xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/15 px-4">
              <div className="flex items-center gap-2.5">
                <AdminBrandMark className="h-6 w-8 shrink-0" />
                <span className="font-display text-base uppercase leading-none text-white">
                  OPERATIONS ROOM
                </span>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                aria-label="Close navigation menu"
                onClick={() => closeDrawer(true)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/20 text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            <nav
              aria-label="Mobile admin workspace"
              className="flex-1 overflow-y-auto px-3 py-4"
            >
              <ul className="flex flex-col gap-1">
                {ADMIN_NAV_ITEMS.map((item) => {
                  const active =
                    item.enabled && isAdminNavItemActive(item.href, pathname);

                  if (!item.enabled) {
                    return (
                      <li key={item.id}>
                        <span
                          aria-disabled="true"
                          className="flex cursor-not-allowed select-none items-center justify-between gap-2 rounded-md px-3 py-3 text-sm font-medium text-white/45"
                        >
                          <span className="flex items-center gap-3">
                            <AdminNavIcon
                              id={item.id}
                              className="h-4 w-4 shrink-0 opacity-60"
                            />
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
                          onClick={() => closeDrawer(true)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex items-center gap-3 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                            active
                              ? "bg-cyan font-semibold text-storm"
                              : "text-white hover:bg-white/10",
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
                            onClick={() => closeDrawer(true)}
                            aria-current={customersActive ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-3 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                              customersActive
                                ? "bg-cyan font-semibold text-storm"
                                : "text-white hover:bg-white/10",
                            )}
                          >
                            <span>Customers</span>
                          </Link>
                        </li>
                      ) : null}

                      {item.id === "orders" && showOrdersOpsLinks ? (
                        <>
                          <li>
                            <Link
                              href="/admin/incomplete-orders"
                              onClick={() => closeDrawer(true)}
                              aria-current={incompleteActive ? "page" : undefined}
                              className={cn(
                                "flex items-center justify-between gap-2 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                                incompleteActive
                                  ? "bg-cyan font-semibold text-storm"
                                  : "text-white hover:bg-white/10",
                              )}
                            >
                              <span>Incomplete Orders</span>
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
                              onClick={() => closeDrawer(true)}
                              aria-current={printQueueActive ? "page" : undefined}
                              className={cn(
                                "flex items-center gap-3 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                                printQueueActive
                                  ? "bg-cyan font-semibold text-storm"
                                  : "text-white hover:bg-white/10",
                              )}
                            >
                              <span>Print Queue</span>
                            </Link>
                          </li>
                        </>
                      ) : null}

                      {item.id === "inventory" && showCouponsLink ? (
                        <li>
                          <Link
                            href="/admin/coupons"
                            onClick={() => closeDrawer(true)}
                            aria-current={couponsActive ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-3 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                              couponsActive
                                ? "bg-cyan font-semibold text-storm"
                                : "text-white hover:bg-white/10",
                            )}
                          >
                            <span>Coupons</span>
                          </Link>
                        </li>
                      ) : null}

                      {item.id === "inventory" && showAnalyticsLink ? (
                        <li>
                          <Link
                            href="/admin/analytics"
                            onClick={() => closeDrawer(true)}
                            aria-current={analyticsActive ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-3 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                              analyticsActive
                                ? "bg-cyan font-semibold text-storm"
                                : "text-white hover:bg-white/10",
                            )}
                          >
                            <span>Analytics</span>
                          </Link>
                        </li>
                      ) : null}

                      {item.id === "inventory" && showReviewsLink ? (
                        <li>
                          <Link
                            href="/admin/reviews"
                            onClick={() => closeDrawer(true)}
                            aria-current={reviewsActive ? "page" : undefined}
                            className={cn(
                              "flex items-center justify-between gap-2 rounded-md px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                              reviewsActive
                                ? "bg-cyan font-semibold text-storm"
                                : "text-white hover:bg-white/10",
                            )}
                          >
                            <span>Reviews</span>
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
          </div>
        </div>
      ) : null}
    </>
  );
}

export default AdminMobileNav;
