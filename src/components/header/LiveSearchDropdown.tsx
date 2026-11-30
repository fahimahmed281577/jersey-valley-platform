"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { JerseyMock } from "@/components/home/JerseyMock";
import { NEUTRAL_CATALOGUE_COLOURWAY } from "@/types/catalogue";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";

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
  {
    id: "national",
    label: "National Team",
    matches: (p) => p.category === "national",
  },
  { id: "retro", label: "Retro", matches: (p) => p.category === "retro" },
  { id: "new", label: "New Arrivals", matches: (p) => p.isNewArrival },
];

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

/**
 * Instant live search dropdown that renders beneath the header search input.
 * - Fetches `/api/catalogue` once per open, then filters client-side with
 *   250ms debounce across name, club, country, season and category.
 * - Quick-filter chips before typing; result rows with thumbnail / title /
 *   category badge / price; zero-results state.
 * - Keyboard: `Esc` closes, `↑/↓` move, `Enter` navigates.
 * - Click outside closes the panel.
 */
export function LiveSearchDropdown({
  open,
  onClose,
  anchorRef,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);
  const catalogueRef = useRef<SearchProduct[] | null>(null);

  const [rendered, setRendered] = useState(false);
  useEffect(() => {
    if (open) {
      setRendered(true);
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
      setMounted(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open]);

  const [products, setProducts] = useState<SearchProduct[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [rawQuery, setRawQuery] = useState("");
  const [query, setQuery] = useState("");
  const [chipId, setChipId] = useState("all");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      setQuery(rawQuery.trim().toLowerCase());
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [rawQuery]);

  const fetchCatalogueData = useCallback(async () => {
    if (catalogueRef.current) {
      setProducts(catalogueRef.current);
      return;
    }
    try {
      const res = await fetch(CATALOGUE_ENDPOINT, {
        headers: { Accept: "application/json" },
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.products)) {
        catalogueRef.current = data.products;
        setProducts(data.products);
      } else {
        setLoadFailed(true);
      }
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (catalogueRef.current) {
      setProducts(catalogueRef.current);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => {
      setRawQuery("");
      setQuery("");
      setChipId("all");
      setActiveIndex(0);
      setLoadFailed(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleOutsideClick = useCallback(
    (event: MouseEvent) => {
      if (
        anchorRef.current &&
        !anchorRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    },
    [anchorRef, onClose],
  );

  useEffect(() => {
    if (!open) return;
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open, handleOutsideClick]);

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

  useEffect(() => {
    setActiveIndex(0);
  }, [query, chipId]);

  const navigateTo = useCallback(
    (slug: string) => {
      onClose();
      window.location.href = `/products/${slug}`;
    },
    [onClose],
  );

  const handleSearchSubmit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const target = results[0];
      if (target) {
        navigateTo(target.slug);
      } else if (query.trim().length > 0) {
        onClose();
        window.location.href = `/shop?q=${encodeURIComponent(query.trim())}`;
      } else {
        onClose();
        window.location.href = "/shop";
      }
    },
    [results, query, navigateTo, onClose],
  );

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) =>
        results.length === 0 ? 0 : Math.min(i + 1, results.length - 1),
      );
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
  };

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, results]);

  if (!mounted || !rendered) return null;

  const anchorRect = anchorRef.current?.getBoundingClientRect();
  const top = anchorRect ? anchorRect.bottom + 6 : 0;
  const left = anchorRect ? anchorRect.left : 0;
  const width = anchorRect ? anchorRect.width : 280;

  return (
    <motion.div
      ref={anchorRef}
      style={{
        position: "absolute",
        top,
        left,
        width,
        zIndex: 50,
      }}
      className="flex flex-col w-full"
      onKeyDown={onPanelKeyDown}
    >
      <motion.div
        initial={{ opacity: 0, y: -6, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -6, scale: 0.98 }}
        transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
        className="mt-1 flex max-h-[480px] w-full flex-col overflow-hidden rounded-2xl border border-white/15 bg-obsidian/92 text-white shadow-[0_32px_80px_-24px_rgba(0,0,0,0.7)] backdrop-blur-md"
      >
        <form
          onSubmit={handleSearchSubmit}
          className="flex items-center gap-3 border-b border-white/10 px-4 py-3"
        >
          <SearchGlyphIcon className="h-5 w-5 shrink-0 text-cyan-bright" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="live-search-results-list"
            aria-label="Search jerseys by name, team or category"
            value={rawQuery}
            onFocus={() => fetchCatalogueData()}
            onChange={(event) => setRawQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                const target = results[0];
                if (target) {
                  navigateTo(target.slug);
                } else if (rawQuery.trim().length > 0) {
                  onClose();
                  window.location.href = `/shop?q=${encodeURIComponent(rawQuery.trim())}`;
                } else {
                  onClose();
                  window.location.href = "/shop";
                }
              }
            }}
            placeholder="Search jerseys, teams, collections…"
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full bg-transparent text-base font-medium text-white placeholder:text-white/40 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/80 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-bright"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-3">
          {QUICK_CHIPS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChipId(c.id)}
              aria-pressed={chipId === c.id}
              className={cn(
                "inline-flex h-8 items-center rounded-full border px-3.5 text-[11px] font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-bright",
                chipId === c.id
                  ? "border-cyan-bright bg-cyan-bright text-storm"
                  : "border-white/20 bg-white/5 text-white/85 hover:border-cyan-bright/60 hover:text-cyan-bright",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div
          ref={listRef}
          className="min-h-0 flex-1 overflow-y-auto"
          id="live-search-results-list"
        >
          {products === null && !loadFailed ? (
            <div className="flex flex-col gap-2 p-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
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
              <p className="font-display text-xl uppercase tracking-tight text-white -skew-x-6">
                Search unavailable
              </p>
              <p className="mt-2 text-sm text-white/70">
                The catalogue could not be loaded just now. Please try again in a moment.
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="font-display text-xl uppercase tracking-tight text-white -skew-x-6">
                {query ? "No jerseys found" : "No jerseys in this collection yet"}
              </p>
              <p className="mt-2 text-sm text-white/70">
                {query
                  ? `Nothing matches “${rawQuery.trim()}”. Try a team, club or category name.`
                  : "Try a different filter, or browse the full catalogue in the shop."}
              </p>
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
                        ? "border-cyan-bright/60 bg-white/10"
                        : "border-transparent hover:bg-white/5",
                    )}
                  >
                    <span className="relative flex h-14 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/5 p-1">
                      {product.imageUrl ? (
                        <Image
                          src={product.imageUrl}
                          alt=""
                          fill
                          sizes="48px"
                          className="object-contain p-1"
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
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan-bright">
                          {product.categoryLabel}
                        </span>
                        {product.isNewArrival ? (
                          <span className="rounded bg-cyan-bright/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan-bright">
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

        <div className="flex items-center justify-between border-t border-white/10 px-4 py-2.5 text-[11px] text-white/55">
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-white/20 px-1.5 py-0.5 font-sans text-[10px] font-bold">
              Esc
            </kbd>
            Close
          </span>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default LiveSearchDropdown;
