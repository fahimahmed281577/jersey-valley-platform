"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { JerseyMock } from "@/components/home/JerseyMock";
import { NEUTRAL_CATALOGUE_COLOURWAY } from "@/types/catalogue";
import { cn } from "@/lib/cn";
import { JV_DURATION, JV_EASE } from "@/components/motion/motion-config";
import { imageBlurProps } from "@/lib/image-blur";
import { buildProductImageAlt } from "@/lib/seo-metadata";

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

// Module-level cache so reopening the dropdown never refetches `/api/catalogue`
let cachedSearchCatalogue: SearchProduct[] | null = null;

/**
 * Live search dropdown anchored directly beneath the desktop header search input.
 * - Fetches `/api/catalogue` once and caches in memory for instant subsequent opens.
 * - Filters client-side across name, club, country, season, and category.
 * - Click outside or `Esc` closes; `Enter` submits `/shop?q=...` (or opens arrow-highlighted item).
 */
export function LiveSearchDropdown({
  open,
  query: rawQuery,
  onClose,
  anchorRef,
  activeIndex,
  onActiveIndexChange,
  onHighlightMetaChange,
}: {
  open: boolean;
  query: string;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLDivElement | null>;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onHighlightMetaChange?: (count: number, highlightedSlug: string | null) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [products, setProducts] = useState<SearchProduct[] | null>(
    () => cachedSearchCatalogue,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [chipId, setChipId] = useState("all");

  useEffect(() => {
    if (!open) return;
    if (cachedSearchCatalogue) {
      setProducts(cachedSearchCatalogue);
      return;
    }
    let cancelled = false;
    fetch(CATALOGUE_ENDPOINT, { headers: { Accept: "application/json" } })
      .then((res) =>
        res.ok ? res.json() : Promise.reject(new Error(String(res.status))),
      )
      .then((data: { ok?: boolean; products?: SearchProduct[] }) => {
        if (cancelled) return;
        if (data.ok && Array.isArray(data.products)) {
          cachedSearchCatalogue = data.products;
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

  const normalizedQuery = rawQuery.trim().toLowerCase();

  const chip = useMemo(
    () => QUICK_CHIPS.find((c) => c.id === chipId) ?? QUICK_CHIPS[0],
    [chipId],
  );

  const results = useMemo(() => {
    if (!products) return [];
    const scoped = products.filter((p) => chip.matches(p));
    if (!normalizedQuery) return scoped.slice(0, 6);
    return scoped
      .filter((p) =>
        [p.name, p.club, p.country ?? "", p.season, p.category, p.categoryLabel]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery),
      )
      .slice(0, 8);
  }, [products, chip, normalizedQuery]);

  useEffect(() => {
    const slug =
      activeIndex >= 0 && activeIndex < results.length
        ? results[activeIndex].slug
        : null;
    onHighlightMetaChange?.(results.length, slug);
  }, [results, activeIndex, onHighlightMetaChange]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(
      '[data-active="true"]',
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, results]);

  if (!open) return null;

  const trimmedDisplayQuery = rawQuery.trim();
  const shopSearchHref =
    trimmedDisplayQuery.length > 0
      ? `/shop?q=${encodeURIComponent(trimmedDisplayQuery)}`
      : "/shop";

  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.985 }}
      transition={{ duration: JV_DURATION.fast, ease: JV_EASE }}
      className="absolute right-0 top-full z-50 mt-2 flex max-h-[460px] w-[360px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#07181E]/95 text-white shadow-[0_28px_70px_-20px_rgba(0,0,0,0.75)] backdrop-blur-xl"
    >
      {/* Quick-filter chips */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 px-3.5 py-2.5">
        {QUICK_CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setChipId(c.id)}
            aria-pressed={chipId === c.id}
            className={cn(
              "inline-flex h-7 items-center rounded-full border px-2.5 text-[10px] font-bold uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
              chipId === c.id
                ? "border-cyan bg-cyan text-storm"
                : "border-white/20 bg-white/5 text-white/85 hover:border-cyan/60 hover:text-cyan",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Results list */}
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto"
        id="live-search-results-list"
      >
        {products === null && !loadFailed ? (
          <div className="flex flex-col gap-2 p-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-2.5"
              >
                <div className="jv-shimmer h-12 w-10 shrink-0 rounded-lg bg-white/10" />
                <div className="flex-1 space-y-2">
                  <div className="jv-shimmer h-3 w-3/4 rounded bg-white/10" />
                  <div className="jv-shimmer h-2.5 w-1/3 rounded bg-white/10" />
                </div>
              </div>
            ))}
          </div>
        ) : loadFailed ? (
          <div className="px-4 py-8 text-center">
            <p className="jv-heading-card text-base text-white">
              Search unavailable
            </p>
            <p className="mt-1.5 text-xs text-white/70">
              Press Enter to search directly in the Shop.
            </p>
          </div>
        ) : results.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="jv-heading-card text-base text-white">
              {normalizedQuery ? "No jerseys found" : "No jerseys in this collection"}
            </p>
            <p className="mt-1.5 text-xs text-white/70">
              {normalizedQuery
                ? `Nothing matches “${trimmedDisplayQuery}”. Try another team or club.`
                : "Try a different filter or browse all jerseys."}
            </p>
          </div>
        ) : (
          <ul
            className="flex flex-col gap-1 p-2"
            role="listbox"
            aria-label="Search results"
          >
            {results.map((product, index) => (
              <li key={product.id}>
                <Link
                  href={`/products/${product.slug}`}
                  onClick={onClose}
                  onMouseEnter={() => onActiveIndexChange(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  data-active={index === activeIndex}
                  className={cn(
                    "jv-press flex items-center gap-3 rounded-xl border p-2 transition-colors",
                    index === activeIndex
                      ? "border-cyan/60 bg-white/10"
                      : "border-transparent hover:bg-white/5",
                  )}
                >
                  <span className="relative flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/5 p-1">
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
                        sizes="40px"
                        className="object-contain p-0.5"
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
                    <span className="block truncate text-xs font-bold text-white">
                      {product.name}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-cyan">
                        {product.categoryLabel}
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-extrabold tabular-nums text-white">
                    {product.priceLabel}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Footer: direct link to /shop?q=... */}
      <div className="flex items-center justify-between border-t border-white/10 px-3.5 py-2 text-[11px] text-white/65">
        <Link
          href={shopSearchHref}
          onClick={onClose}
          className="font-semibold text-cyan hover:underline"
        >
          {trimmedDisplayQuery
            ? `Search all for “${trimmedDisplayQuery}” →`
            : "Browse all jerseys →"}
        </Link>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-white/20 px-1.5 py-0.5 font-sans text-[10px] font-bold">
            Enter
          </kbd>
        </span>
      </div>
    </motion.div>
  );
}

export default LiveSearchDropdown;
