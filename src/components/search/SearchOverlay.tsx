"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { JerseyMock } from "@/components/home/JerseyMock";
import { NEUTRAL_CATALOGUE_COLOURWAY } from "@/types/catalogue";
import { acquireScrollLock, releaseScrollLock } from "@/lib/scroll-lock";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { imageBlurProps } from "@/lib/image-blur";
import { buildProductImageAlt } from "@/lib/seo-metadata";

const SEARCH_DEBOUNCE_MS = 250;
const CATALOGUE_ENDPOINT = "/api/catalogue";

type SearchProduct = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string | null;
  season: string;
  category: string;
  categoryLabel: string;
  badge: string | null;
  priceLabel: string;
  imageUrl: string | null;
  isNewArrival: boolean;
};

type QuickChip = {
  id: string;
  label: string;
  matches: (product: SearchProduct) => boolean;
};

const QUICK_CHIPS: readonly QuickChip[] = [
  { id: "all", label: "All", matches: () => true },
  { id: "club", label: "Club", matches: (p) => p.category === "club" },
  { id: "national", label: "National Team", matches: (p) => p.category === "national" },
  { id: "retro", label: "Retro", matches: (p) => p.category === "retro" },
  { id: "new", label: "New Arrivals", matches: (p) => p.isNewArrival },
];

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

function SearchGlyphIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function ArrowKeyIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

/**
 * Instant storefront search overlay (Phase 2 CRO).
 * ---------------------------------------------------------------------------
 * - Opens from the header search icon and `Cmd/Ctrl + K` on desktop.
 * - Fetches the read-only `/api/catalogue` feed (same server service as every
 *   page) once per open, then filters fully client-side with a 250ms debounce
 *   across name, team/club, country, season and category.
 * - Quick-filter chips before typing, result rows with thumbnail / title /
 *   category badge / price, loading skeleton and a helpful zero-results state.
 * - Full keyboard support: `Esc` closes, `↑/↓` move, `Enter` navigates; focus
 *   is trapped inside the panel and body scroll is locked while open.
 */
export function SearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);
  const catalogueRef = useRef<SearchProduct[] | null>(null);

  // Portal target: the header applies `backdrop-filter`, which would otherwise
  // become the containing block for this overlay's `position: fixed` box.
  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  // Time-based unmount around the exit window (reliable under
  // `prefers-reduced-motion`, where transform exits are skipped and
  // animation-completion callbacks never fire).
  const [rendered, setRendered] = useState(false);
  useEffect(() => {
    if (open) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 260);
    return () => window.clearTimeout(timer);
  }, [open]);

  const [products, setProducts] = useState<SearchProduct[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [rawQuery, setRawQuery] = useState("");
  const [query, setQuery] = useState("");
  const [chipId, setChipId] = useState("all");
  const [activeIndex, setActiveIndex] = useState(0);

  // Debounce (250ms) the raw input into the applied query.
  useEffect(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      setQuery(rawQuery.trim().toLowerCase());
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [rawQuery]);

  // Fetch the catalogue once per open (cached for instant reopens).
  useEffect(() => {
    if (!open) return;
    acquireScrollLock();
    if (catalogueRef.current) {
      setProducts(catalogueRef.current);
      return;
    }
    let cancelled = false;
    fetch(CATALOGUE_ENDPOINT, { headers: { Accept: "application/json" } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: { ok: boolean; products?: SearchProduct[] }) => {
        if (cancelled) return;
        if (data.ok && Array.isArray(data.products)) {
          catalogueRef.current = data.products;
          setProducts(data.products);
        } else {
          setLoadFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Scroll lock + focus + global shortcuts.
  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      releaseScrollLock();
    };
  }, [open, onClose]);

  // Reset transient state after the exit animation completes.
  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => {
      setRawQuery("");
      setQuery("");
      setChipId("all");
      setActiveIndex(0);
      setLoadFailed(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open]);

  const chip = useMemo(
    () => QUICK_CHIPS.find((c) => c.id === chipId) ?? QUICK_CHIPS[0],
    [chipId],
  );

  const results = useMemo(() => {
    if (!products) return [];
    const scoped = products.filter((p) => chip.matches(p));
    if (!query) return scoped.slice(0, 8);
    return scoped
      .filter((p) =>
        [p.name, p.club, p.country ?? "", p.season, p.category, p.categoryLabel]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
      .slice(0, 12);
  }, [products, chip, query]);

  // Keep the keyboard cursor in range as the result set changes.
  useEffect(() => {
    setActiveIndex(0);
  }, [query, chipId]);

  const navigateTo = useCallback(
    (slug: string) => {
      onClose();
      router.push(`/products/${slug}`);
    },
    [onClose, router],
  );

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (results.length === 0 ? 0 : Math.min(i + 1, results.length - 1)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      const target = results[activeIndex];
      if (target) {
        event.preventDefault();
        navigateTo(target.slug);
      }
      return;
    }
    if (event.key === "Tab") {
      // Simple focus trap: cycle within the panel.
      const focusables = panelRef.current?.querySelectorAll<HTMLElement>(
        "button, a[href], input",
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    }
  };

  // Keep the active result visible while arrowing through the list.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, results]);

  if (!mounted || !rendered) return null;

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[60] bg-ink-deep/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Search jerseys"
      initial={{ opacity: 0 }}
      animate={{ opacity: open ? 1 : 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      {/* Command-style centered panel */}
      <motion.div
        ref={panelRef}
        className="mx-auto mt-[10vh] flex max-h-[78vh] w-[calc(100%-2rem)] max-w-xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-ink-deep text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.7)] sm:mt-[12vh]"
        initial={{ opacity: 0, y: -14, scale: 0.985 }}
        animate={
          open
            ? { opacity: 1, y: 0, scale: 1 }
            : { opacity: 0, y: -10, scale: 0.99 }
        }
        transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onPanelKeyDown}
      >
            {/* Input row */}
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
              <SearchGlyphIcon className="h-5 w-5 shrink-0 text-cyan" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls="search-results-list"
                aria-label="Search jerseys by name, team or category"
                value={rawQuery}
                onChange={(event) => setRawQuery(event.target.value)}
                placeholder="Search jerseys, teams, collections…"
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full bg-transparent text-base font-medium text-white placeholder:text-white/40 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="jv-press inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/80 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            {/* Quick-filter chips (before typing) */}
            <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
              {QUICK_CHIPS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChipId(c.id)}
                  aria-pressed={chipId === c.id}
                  className={cn(
                    "jv-press inline-flex h-8 items-center rounded-full border px-3.5 text-[11px] font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                    chipId === c.id
                      ? "border-cyan bg-cyan text-storm"
                      : "border-white/20 bg-white/5 text-white/85 hover:border-cyan/60 hover:text-cyan",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Results / skeleton / empty states */}
            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto" id="search-results-list">
              {products === null && !loadFailed ? (
                <div className="flex flex-col gap-2 p-3" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3"
                    >
                      <div className="jv-shimmer h-14 w-12 shrink-0 rounded-lg bg-white/10" />
                      <div className="flex-1 space-y-2">
                        <div className="jv-shimmer h-3.5 w-3/4 rounded bg-white/10" />
                        <div className="jv-shimmer h-3 w-1/3 rounded bg-white/10" />
                      </div>
                      <div className="jv-shimmer h-4 w-16 rounded bg-white/10" />
                    </div>
                  ))}
                </div>
              ) : loadFailed ? (
                <div className="px-5 py-10 text-center">
                  <p className="jv-heading-card text-lg text-white">
                    Search unavailable
                  </p>
                  <p className="mt-2 text-sm text-white/70">
                    The catalogue could not be loaded just now. Please try again in a moment.
                  </p>
                </div>
              ) : results.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="jv-heading-card text-lg text-white">
                    {query ? "No jerseys found" : "No jerseys in this collection yet"}
                  </p>
                  <p className="mt-2 text-sm text-white/70">
                    {query
                      ? `Nothing matches “${rawQuery.trim()}”. Try a team, club or category name.`
                      : "Try a different filter, or browse the full catalogue in the shop."}
                  </p>
                  <Link
                    href="/shop"
                    onClick={onClose}
                    className="jv-press mt-4 inline-flex h-10 items-center rounded-lg bg-cyan px-5 text-xs font-bold uppercase tracking-[0.08em] text-storm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
                  >
                    Browse all jerseys
                  </Link>
                </div>
              ) : (
                <ul className="flex flex-col gap-1 p-2" role="listbox" aria-label="Search results">
                  {results.map((product, index) => (
                    <motion.li
                      key={product.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.24,
                        ease: JV_EASE,
                        delay: Math.min(index * 0.03, 0.12),
                      }}
                    >
                      <Link
                        href={`/products/${product.slug}`}
                        onClick={() => onClose()}
                        onMouseEnter={() => setActiveIndex(index)}
                        role="option"
                        aria-selected={index === activeIndex}
                        data-active={index === activeIndex}
                        className={cn(
                          "jv-press flex items-center gap-3 rounded-xl border p-2.5 transition-colors",
                          index === activeIndex
                            ? "border-cyan/60 bg-white/10"
                            : "border-transparent hover:bg-white/5",
                        )}
                      >
                        <span className="relative flex h-14 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/5 p-1">
                          {product.imageUrl ? (
                            <Image
                              src={product.imageUrl}
                              alt={buildProductImageAlt({
                                name: product.name,
                                club: product.club,
                                season: product.season,
                                categoryLabel: product.categoryLabel,
                              })}
                              fill
                              sizes="48px"
                              className="object-contain p-1"
                              {...imageBlurProps(product.imageUrl, "dark")}
                            />
                          ) : (
                            <JerseyMock
                              uid={`search-${product.id}`}
                              colourway={NEUTRAL_CATALOGUE_COLOURWAY}
                              className="h-full w-full"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-white">
                            {product.name}
                          </span>
                          <span className="mt-0.5 flex items-center gap-2">
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan">
                              {product.categoryLabel}
                            </span>
                            {product.isNewArrival ? (
                              <span className="rounded bg-cyan/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan">
                                New
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-extrabold tabular-nums text-white">
                          {product.priceLabel}
                        </span>
                      </Link>
                    </motion.li>
                  ))}
                </ul>
              )}
            </div>

            {/* Footer hints */}
            <div className="flex items-center justify-between border-t border-white/10 px-4 py-2.5 text-[11px] text-white/55">
              <span className="flex items-center gap-1.5">
                <ArrowKeyIcon className="h-3 w-3" />
                Navigate · Enter to open
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded border border-white/20 px-1.5 py-0.5 font-sans text-[10px] font-bold">
                  Esc
                </kbd>
                Close
              </span>
            </div>
          </motion.div>
    </motion.div>,
    document.body,
  );
}

export default SearchOverlay;
