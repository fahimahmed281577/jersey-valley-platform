"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from "framer-motion";
import { useCart } from "@/components/cart/CartProvider";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { SearchOverlay } from "@/components/search/SearchOverlay";
import { LiveSearchDropdown } from "@/components/header/LiveSearchDropdown";
import { ScrollProgressHairline } from "@/components/motion/ScrollProgressHairline";
import {
  JV_BADGE_SPRING,
  JV_DURATION,
  JV_EASE,
} from "@/components/motion/motion-config";
import { NAV_ITEMS } from "@/lib/brand";
import { cn } from "@/lib/cn";

/**
 * Scroll-state hysteresis thresholds (px).
 * ---------------------------------------------------------------------------
 * The frosted-glass state arms only after 40px and disarms below 15px, so the
 * 15–40px dead band absorbs trackpad bounce, Lenis smoothing settle and the
 * browser's scroll anchoring. One threshold would flap at its own boundary.
 * Exported for QA assertions.
 */
export const HEADER_SCROLL_ACTIVATE_PX = 40;
export const HEADER_SCROLL_DEACTIVATE_PX = 15;

/** Locked header bar height — identical at every scroll position. */
export const HEADER_BAR_HEIGHT_CLASS = "h-16";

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

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-5 w-5"}
    >
      <path d="M18 6 6 18M6 6l12 12" />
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
  const prefersReducedMotion = useReducedMotion();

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
              "relative inline-flex items-center py-2 text-[12px] font-semibold uppercase tracking-[0.09em] whitespace-nowrap transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan focus-visible:rounded-xs",
              active ? "text-white" : "text-white/75 hover:text-white",
            )}
          >
            {item.label}
            {active ? (
              <motion.span
                layoutId="jv-desktop-nav-active"
                aria-hidden="true"
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: JV_DURATION.fast, ease: JV_EASE }
                }
                className="pointer-events-none absolute inset-x-0 -bottom-0.5 h-[2px] rounded-full bg-cyan shadow-[0_0_10px_rgba(2,239,240,0.75)]"
              />
            ) : null}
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
  const router = useRouter();
  const siteSettings = useSiteSettings();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [headerQuery, setHeaderQuery] = useState("");
  const [highlightedSlug, setHighlightedSlug] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [resultCount, setResultCount] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const scrolledRef = useRef(false);
  const { itemCount, isHydrated, openDrawer } = useCart();
  const displayCount = isHydrated ? itemCount : 0;
  const { scrollY } = useScroll();
  const searchAnchorRef = useRef<HTMLDivElement>(null);
  const desktopInputRef = useRef<HTMLInputElement>(null);

  // Track cart-count increases so the badge pops only when items are ADDED.
  const prevCountRef = useRef(displayCount);
  const countJustIncreased = displayCount > prevCountRef.current;
  useEffect(() => {
    prevCountRef.current = displayCount;
  }, [displayCount]);

  /**
   * Frosted-glass state with HYSTERESIS.
   * -------------------------------------------------------------------------
   * The header keeps a constant height at every scroll position (no `h-14` ⇄
   * `h-16` swap), so scrolling never changes document flow. The only thing that
   * changes is paint-only styling: background colour, border colour and shadow.
   *
   * A single threshold used to flap at the boundary (activate at >24px,
   * deactivate at <=24px), which combined with the old height change shifted
   * layout under the cursor and made the bar visibly shake. Two separate
   * thresholds — arm at 40px, disarm at 15px — create a dead band so a user
   * hovering around one pixel value can never toggle the state twice.
   */
  useMotionValueEvent(scrollY, "change", (latest) => {
    const next = scrolledRef.current
      ? latest > HEADER_SCROLL_DEACTIVATE_PX
      : latest > HEADER_SCROLL_ACTIVATE_PX;
    if (next === scrolledRef.current) return;
    scrolledRef.current = next;
    setScrolled(next);
  });

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const closeDropdown = useCallback(() => {
    setDropdownOpen(false);
    setHighlightedIndex(-1);
    setHighlightedSlug(null);
  }, []);

  // Global Cmd/Ctrl + K shortcut: focus desktop search input or open mobile overlay.
  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (window.innerWidth >= 1024 && desktopInputRef.current) {
          desktopInputRef.current.focus();
          setDropdownOpen(true);
        } else {
          setSearchOpen((prev) => !prev);
        }
      }
    };
    document.addEventListener("keydown", onGlobalKeyDown);
    return () => document.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  const handleDesktopSearchSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (highlightedIndex >= 0 && highlightedSlug) {
        closeDropdown();
        router.push(`/products/${highlightedSlug}`);
        return;
      }
      const trimmed = headerQuery.trim();
      closeDropdown();
      desktopInputRef.current?.blur();
      if (trimmed.length > 0) {
        router.push(`/shop?q=${encodeURIComponent(trimmed)}`);
      } else {
        router.push("/shop");
      }
    },
    [highlightedIndex, highlightedSlug, headerQuery, closeDropdown, router],
  );

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenu();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, closeMenu]);

  const showAnnouncement =
    siteSettings.branding.announcementEnabled &&
    siteSettings.branding.announcementText.trim().length > 0;
  const customLogoUrl = siteSettings.branding.logoUrl;
  const brandWords = siteSettings.branding.brandName.trim().split(/\s+/);

  return (
    <header
      data-jv-header=""
      data-scrolled={scrolled ? "true" : "false"}
      className={cn(
        "jv-header sticky top-0 z-40 border-b text-white transition-[background-color,border-color,box-shadow] duration-300 ease-out",
        scrolled
          ? "border-cyan/25 bg-[#061419]/92 shadow-[0_8px_30px_rgba(0,0,0,0.28)] backdrop-blur-xl"
          : "border-white/[0.06] bg-[#07181E]",
      )}
    >
      {showAnnouncement ? (
        <div className="bg-cyan px-4 py-1.5 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-storm">
          {siteSettings.branding.announcementText}
        </div>
      ) : null}
      {/* Locked height: identical at scrollY 0 and scrollY > 0, so scrolling
          can never change document flow or the sticky offset. */}
      <div
        className={cn(
          "mx-auto flex w-full max-w-[var(--layout-max)] items-center justify-between gap-4 px-4 sm:px-8 lg:px-12",
          HEADER_BAR_HEIGHT_CLASS,
        )}
      >
        <Link
          href="/"
          className="group flex shrink-0 items-center gap-2.5 transition-opacity duration-200 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan focus-visible:rounded-xs"
          aria-label="Jersey Valley — home"
        >
          {customLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={customLogoUrl}
              alt={siteSettings.branding.brandName}
              className="h-8 max-w-[132px] object-contain"
            />
          ) : (
            <>
              <JVLogoMark className="h-7 w-9 shrink-0 transition-transform duration-200 group-hover:scale-[1.04]" />
              <span
                aria-hidden="true"
                className="h-5 w-px shrink-0 bg-white/15"
              />
              <span className="flex flex-col font-display text-[15px] uppercase leading-[0.88] tracking-[0.04em] text-white -skew-x-6">
                <span>{brandWords[0] ?? "JERSEY"}</span>
                <span>{brandWords.slice(1).join(" ") || "VALLEY"}</span>
              </span>
            </>
          )}
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-7 lg:flex">
          <Suspense
            fallback={<DesktopNavLinks pathname={pathname} categoryParam={null} />}
          >
            <DesktopNavLinksWithSearch pathname={pathname} />
          </Suspense>
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          {/* Desktop inline search input + live dropdown */}
          <div ref={searchAnchorRef} className="relative hidden shrink-0 lg:block">
            <form
              role="search"
              onSubmit={handleDesktopSearchSubmit}
              className="flex h-9 w-56 items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 text-white transition-all duration-200 focus-within:w-64 focus-within:border-cyan/60 focus-within:bg-white/[0.12] focus-within:ring-2 focus-within:ring-cyan/30 hover:border-white/25"
            >
              <SearchIcon className="h-4 w-4 shrink-0 text-white/75" />
              <input
                ref={desktopInputRef}
                type="text"
                role="combobox"
                aria-label="Search jerseys"
                aria-expanded={dropdownOpen}
                aria-controls="live-search-results-list"
                aria-autocomplete="list"
                value={headerQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(event) => {
                  setHeaderQuery(event.target.value);
                  setHighlightedIndex(-1);
                  setHighlightedSlug(null);
                  setDropdownOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    closeDropdown();
                    desktopInputRef.current?.blur();
                  } else if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setDropdownOpen(true);
                    if (resultCount > 0) {
                      setHighlightedIndex((prev) =>
                        prev < resultCount - 1 ? prev + 1 : 0,
                      );
                    }
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    if (resultCount > 0) {
                      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : -1));
                    }
                  }
                }}
                placeholder="Search jerseys..."
                autoComplete="off"
                spellCheck={false}
                className="h-full min-w-0 flex-1 bg-transparent text-[13px] font-medium text-white placeholder:text-white/55 focus:outline-none"
              />
              {headerQuery.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderQuery("");
                    setHighlightedIndex(-1);
                    setHighlightedSlug(null);
                    desktopInputRef.current?.focus();
                  }}
                  aria-label="Clear search query"
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </form>

            {dropdownOpen ? (
              <LiveSearchDropdown
                open={dropdownOpen}
                query={headerQuery}
                onClose={closeDropdown}
                anchorRef={searchAnchorRef}
                activeIndex={highlightedIndex}
                onActiveIndexChange={setHighlightedIndex}
                onHighlightMetaChange={(count, slug) => {
                  setResultCount(count);
                  setHighlightedSlug(slug);
                }}
              />
            ) : null}
          </div>

          {/* Mobile Search trigger -> opens interactive SearchOverlay */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search jerseys"
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/85 transition-all duration-200 hover:border-white/20 hover:bg-white/[0.11] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan lg:hidden"
          >
            <SearchIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => openDrawer()}
            aria-label={`Shopping cart (${displayCount} ${displayCount === 1 ? "item" : "items"})`}
            className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/90 transition-all duration-200 hover:border-[#02EFF0]/40 hover:bg-white/[0.12] hover:text-cyan focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan lg:h-9 lg:w-9"
          >
            <CartIcon className="h-[18px] w-[18px]" />
            <motion.span
              aria-hidden="true"
              key={displayCount}
              className={cn(
                "absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-extrabold leading-none tabular-nums",
                displayCount > 0
                  ? "bg-[#02EFF0] text-[#061419] shadow-[0_0_10px_rgba(2,239,240,0.45)]"
                  : "border border-white/15 bg-[#12272F] text-white/75",
              )}
              initial={{
                scale: countJustIncreased ? 1 : 0.35,
                opacity: countJustIncreased ? 1 : 0,
              }}
              animate={{
                scale: countJustIncreased ? [1, 1.32, 1] : 1,
                opacity: 1,
              }}
              transition={
                countJustIncreased
                  ? { duration: 0.42, ease: JV_EASE }
                  : JV_BADGE_SPRING
              }
            >
              {displayCount}
            </motion.span>
          </button>

          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-white/90 transition-all duration-200 hover:border-white/20 hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan lg:hidden"
          >
            <MenuIcon className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav
        id="mobile-nav"
        aria-label="Mobile"
        className={cn(
          "border-t border-white/10 bg-[#061419]/95 backdrop-blur-xl lg:hidden",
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

      {/* 2px cyan scroll-progress hairline on the navbar's bottom edge. */}
      <ScrollProgressHairline className="absolute inset-x-0 bottom-0" />

      {/* Instant storefront search overlay (Cmd/Ctrl + K) */}
      <SearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}

export default Header;
