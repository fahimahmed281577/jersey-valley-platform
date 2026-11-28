"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCart } from "@/components/cart/CartProvider";
import { NAV_ITEMS } from "@/lib/brand";
import { cn } from "@/lib/cn";

/**
 * Determines whether a storefront navigation item is active for the current
 * pathname and optional `?category=` query parameter.
 * - `/` ("Home") is active ONLY when pathname is exactly `/`.
 * - `/shop?category=X` is active when on `/shop` with matching `category=X`.
 * - `/shop` ("Shop") is active on `/shop` without a specific category filter
 *   (or with an unrecognized category) and on `/products/*` detail routes.
 * - All other routes match exact pathname or nested sub-paths.
 */
export function isNavItemActive(
  href: string,
  pathname: string,
  categoryParam: string | null,
): boolean {
  const normalizedPath = pathname || "/";
  const normalizedCat = categoryParam?.trim().toLowerCase() || null;

  if (href === "/") {
    return normalizedPath === "/";
  }

  const [itemPath, queryString] = href.split("?");
  if (queryString) {
    const params = new URLSearchParams(queryString);
    const targetCategory = params.get("category")?.trim().toLowerCase() || null;
    if (targetCategory) {
      return normalizedPath === itemPath && normalizedCat === targetCategory;
    }
  }

  if (itemPath === "/shop") {
    const knownCategories = new Set(["club", "national", "retro"]);
    if (normalizedPath === "/shop") {
      return !normalizedCat || !knownCategories.has(normalizedCat);
    }
    return normalizedPath.startsWith("/products/");
  }

  return (
    normalizedPath === itemPath || normalizedPath.startsWith(`${itemPath}/`)
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="9" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
      <path d="M2.5 3.5h2.2l2.1 12.1h10.3l1.9-8.4H5.1" />
    </svg>
  );
}

function MenuIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function NavIcon({ label, className }: { label: string; className?: string }) {
  const props = {
    className,
    "aria-hidden": true as const,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  switch (label) {
    case "Home":
      return (
        <svg {...props}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V21h14V9.5" />
        </svg>
      );
    case "Shop":
      return (
        <svg {...props}>
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
          <path d="M3 6h18" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      );
    case "Club":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        </svg>
      );
    case "National Teams":
      return (
        <svg {...props}>
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
          <line x1="4" x2="4" y1="22" y2="15" />
        </svg>
      );
    case "Retro":
      return (
        <svg {...props}>
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
        </svg>
      );
    case "Track Order":
      return (
        <svg {...props}>
          <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
          <path d="M15 18H9" />
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
          <circle cx="7" cy="18" r="2" />
          <circle cx="17" cy="18" r="2" />
        </svg>
      );
    default:
      return null;
  }
}

function JVLogoMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 44 36"
      fill="none"
      className={className}
    >
      <path
        d="M5 4H18L13.5 24.5C12.8 27.8 10.2 30 6.5 30H2L3.5 23.5H6.2C7.6 23.5 8.5 22.8 8.8 21.4L11.5 9.5H3.8L5 4Z"
        fill="#02EFF0"
      />
      <path
        d="M19.5 4H26.2L27.8 20.5L36.5 4H43.2L29.5 30H22.2L19.5 4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function DesktopNavLinks({
  pathname,
  categoryParam,
}: {
  pathname: string;
  categoryParam: string | null;
}) {
  return (
    <>
      {NAV_ITEMS.map((item) => {
        const active = isNavItemActive(item.href, pathname, categoryParam);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex items-center gap-2 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
              active
                ? "text-cyan after:absolute after:inset-x-0 after:-bottom-1 after:h-0.5 after:bg-cyan"
                : "text-white/90 hover:text-cyan",
            )}
          >
            <NavIcon label={item.label} className="h-[18px] w-[18px] shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </>
  );
}

function DesktopNavLinksWithSearch({ pathname }: { pathname: string }) {
  const searchParams = useSearchParams();
  return (
    <DesktopNavLinks
      pathname={pathname}
      categoryParam={searchParams.get("category")}
    />
  );
}

function MobileNavLinks({
  pathname,
  categoryParam,
  onNavigate,
}: {
  pathname: string;
  categoryParam: string | null;
  onNavigate: () => void;
}) {
  return (
    <>
      {NAV_ITEMS.map((item) => {
        const active = isNavItemActive(item.href, pathname, categoryParam);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2.5 text-base font-medium transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                active ? "bg-white/5 text-cyan" : "text-white",
              )}
            >
              <NavIcon label={item.label} className="h-[18px] w-[18px] shrink-0" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </>
  );
}

function MobileNavLinksWithSearch({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate: () => void;
}) {
  const searchParams = useSearchParams();
  return (
    <MobileNavLinks
      pathname={pathname}
      categoryParam={searchParams.get("category")}
      onNavigate={onNavigate}
    />
  );
}

export function Header() {
  const pathname = usePathname() ?? "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const { itemCount, isHydrated, openDrawer } = useCart();
  const displayCount = isHydrated ? itemCount : 0;

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, closeMenu]);

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-ink-deep/95 text-white backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-[var(--layout-max)] items-center justify-between gap-4 px-5 sm:px-8 lg:px-12">
        <Link
          href="/"
          className="flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          aria-label="Jersey Valley — home"
        >
          <JVLogoMark className="h-7 w-9 shrink-0" />
          <span className="flex flex-col font-display text-base uppercase leading-[0.88] tracking-normal text-white -skew-x-6">
            <span>JERSEY</span>
            <span>VALLEY</span>
          </span>
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-7 lg:flex">
          <Suspense
            fallback={<DesktopNavLinks pathname={pathname} categoryParam={null} />}
          >
            <DesktopNavLinksWithSearch pathname={pathname} />
          </Suspense>
        </nav>

        <div className="flex items-center gap-1.5">
          {/* Search navigates to the full catalogue. Customer accounts are not part
              of the approved guest-checkout business model, so no Account control
              is rendered. */}
          <Link
            href="/shop"
            aria-label="Search"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/10 hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          >
            <SearchIcon className="h-5 w-5" />
          </Link>
          <button
            type="button"
            onClick={openDrawer}
            aria-label={`Shopping cart (${displayCount} ${displayCount === 1 ? "item" : "items"})`}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/10 hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          >
            <CartIcon className="h-5 w-5" />
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan px-1 text-[11px] font-bold leading-none text-storm"
            >
              {displayCount}
            </span>
          </button>
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan lg:hidden"
          >
            <MenuIcon className="h-6 w-6" />
          </button>
        </div>
      </div>

      <nav
        id="mobile-nav"
        aria-label="Mobile"
        className={cn(
          "border-t border-white/15 bg-ink-deep lg:hidden",
          menuOpen ? "block" : "hidden",
        )}
      >
        <ul className="flex flex-col gap-1 px-5 py-4 sm:px-8">
          <Suspense
            fallback={
              <MobileNavLinks
                pathname={pathname}
                categoryParam={null}
                onNavigate={closeMenu}
              />
            }
          >
            <MobileNavLinksWithSearch pathname={pathname} onNavigate={closeMenu} />
          </Suspense>
        </ul>
      </nav>
    </header>
  );
}

export default Header;
