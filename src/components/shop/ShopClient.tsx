"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { STOREFRONT_PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug } from "@/lib/concepts";
import { cn } from "@/lib/cn";
import {
  buildShopFilterUrl,
  parseShopFilterParams,
  type ParsedShopFilters,
  type ShopSortOption,
} from "@/lib/shop-filters";
import { Container } from "@/components/ui/Container";
import { Button } from "@/components/ui/Button";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { ProductGrid } from "@/components/home/ProductTile";
import { JV_PILL_SPRING } from "@/lib/motion";
import {
  productAvailabilityLabel,
  type CatalogueProduct,
} from "@/types/catalogue";

type CategoryTab = "all" | JerseyCategorySlug;
type SortOption = ShopSortOption;

const CATEGORY_TABS: readonly {
  id: CategoryTab;
  label: string;
  description: string;
}[] = [
  {
    id: "all",
    label: "All Jerseys",
    description:
      "Browse club football jerseys, national team jerseys, and retro football kits available in Bangladesh.",
  },
  {
    id: "club",
    label: "Club Jerseys",
    description:
      "Club football jerseys in sizes S–XXL with optional custom name and number printing.",
  },
  {
    id: "national",
    label: "National Team Jerseys",
    description:
      "National team football jerseys delivered across Bangladesh with Cash on Delivery.",
  },
  {
    id: "retro",
    label: "Retro Jerseys",
    description:
      "Classic retro football jerseys celebrating iconic kits from football history.",
  },
];

const SORT_OPTIONS: readonly {
  id: SortOption;
  label: string;
  disabled?: boolean;
}[] = [
  { id: "featured", label: "Featured" },
  { id: "newest", label: "Newest" },
  { id: "price-asc", label: "Price: Low to High" },
  { id: "price-desc", label: "Price: High to Low" },
  { id: "name-asc", label: "Name: A–Z" },
];

/** Price brackets derived from the live BDT price of each product. */
const PRICE_BANDS: readonly {
  id: string;
  label: string;
  matches: (product: CatalogueProduct) => boolean;
}[] = [
  {
    id: "under-1500",
    label: "Under ৳1,500",
    matches: (product) => product.priceBDT < 1500,
  },
  {
    id: "1500-2499",
    label: "৳1,500 – ৳2,499",
    matches: (product) => product.priceBDT >= 1500 && product.priceBDT < 2500,
  },
  {
    id: "2500-3999",
    label: "৳2,500 – ৳3,999",
    matches: (product) => product.priceBDT >= 2500 && product.priceBDT < 4000,
  },
  {
    id: "4000-plus",
    label: "৳4,000 and above",
    matches: (product) => product.priceBDT >= 4000,
  },
];

const AVAILABILITY_OPTIONS: readonly {
  id: string;
  label: string;
  matches: (product: CatalogueProduct) => boolean;
}[] = [
  {
    id: "in_stock",
    label: "In Stock",
    matches: (product) => product.availability !== "sold_out",
  },
  {
    id: "sold_out",
    label: "Sold Out",
    matches: (product) => product.availability === "sold_out",
  },
];

function FilterIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="M4 6h16M7 12h10M10 18h4" />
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

function toggleItem<T>(list: readonly T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export function ShopClient({
  products,
  initialFilters,
}: {
  products: readonly CatalogueProduct[];
  initialFilters?: ParsedShopFilters;
}) {
  const searchParams = useSearchParams();
  const isCatalogueEmpty = products.length === 0;

  const resolvedInitial = useMemo(
    () => initialFilters ?? parseShopFilterParams(searchParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [selectedCategories, setSelectedCategories] = useState<JerseyCategorySlug[]>(
    () => resolvedInitial.categories,
  );
  const [selectedClubs, setSelectedClubs] = useState<string[]>([]);
  const [selectedCountries, setSelectedCountries] = useState<string[]>([]);
  const [selectedSeasons, setSelectedSeasons] = useState<string[]>([]);
  const [selectedSizes, setSelectedSizes] = useState<ProductSize[]>(
    () => resolvedInitial.sizes,
  );
  const [selectedPrices, setSelectedPrices] = useState<string[]>([]);
  const [selectedAvailability, setSelectedAvailability] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>(
    () => resolvedInitial.q,
  );
  const [sortBy, setSortBy] = useState<SortOption>(() => resolvedInitial.sort);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const searchParamsKey = searchParams.toString();
  const lastSyncedUrlRef = useRef<string>(
    buildShopFilterUrl({
      categories: resolvedInitial.categories,
      sizes: resolvedInitial.sizes,
      sort: resolvedInitial.sort,
      q: resolvedInitial.q,
    }),
  );

  const syncUrlImmediately = useCallback((nextUrl: string) => {
    if (nextUrl === lastSyncedUrlRef.current) return;
    lastSyncedUrlRef.current = nextUrl;
    if (typeof window !== "undefined") {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, []);

  // Sync incoming external URL changes (e.g. Header nav links or browser Back/Forward)
  useEffect(() => {
    const incoming = parseShopFilterParams(searchParams);
    const incomingUrl = buildShopFilterUrl(incoming);
    if (incomingUrl === lastSyncedUrlRef.current) return;
    lastSyncedUrlRef.current = incomingUrl;
    setSelectedCategories(incoming.categories);
    setSelectedSizes(incoming.sizes);
    setSortBy(incoming.sort);
    setSearchQuery(incoming.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParamsKey]);

  // Push local filter changes back to URL synchronously without RSC stall or scroll jump
  useEffect(() => {
    const nextUrl = buildShopFilterUrl({
      categories: selectedCategories,
      sizes: selectedSizes,
      sort: sortBy,
      q: searchQuery,
    });
    syncUrlImmediately(nextUrl);
  }, [selectedCategories, selectedSizes, sortBy, searchQuery, syncUrlImmediately]);

  // Close mobile filter drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  // Distinct facet options derived strictly from the live catalogue
  const facetClubs = useMemo(
    () => Array.from(new Set(products.map((p) => p.club))).sort(),
    [products],
  );
  const facetCountries = useMemo(
    () =>
      Array.from(
        new Set(products.map((p) => p.country).filter((c) => c.length > 0)),
      ).sort(),
    [products],
  );
  const facetSeasons = useMemo(
    () => Array.from(new Set(products.map((p) => p.season))).sort(),
    [products],
  );
  const facetPrices = useMemo(
    () => PRICE_BANDS.filter((band) => products.some((p) => band.matches(p))),
    [products],
  );
  const facetAvailability = useMemo(
    () =>
      AVAILABILITY_OPTIONS.filter((option) =>
        products.some((p) => option.matches(p)),
      ),
    [products],
  );

  // Active top category tab
  const activeTab: CategoryTab =
    selectedCategories.length === 1 ? selectedCategories[0] : "all";

  const handleTabSelect = useCallback(
    (tab: CategoryTab) => {
      const nextCategories: JerseyCategorySlug[] = tab === "all" ? [] : [tab];
      setSelectedCategories(nextCategories);
      const nextUrl = buildShopFilterUrl({
        categories: nextCategories,
        sizes: selectedSizes,
        sort: sortBy,
        q: searchQuery,
      });
      syncUrlImmediately(nextUrl);
    },
    [selectedSizes, sortBy, searchQuery, syncUrlImmediately],
  );

  const clearAllFilters = useCallback(() => {
    setSelectedCategories([]);
    setSelectedClubs([]);
    setSelectedCountries([]);
    setSelectedSeasons([]);
    setSelectedSizes([]);
    setSelectedPrices([]);
    setSelectedAvailability([]);
    setSearchQuery("");
    setSortBy("featured");
  }, []);

  // Filtered and sorted products
  const filteredProducts = useMemo(() => {
    const cleanQuery = searchQuery.trim().toLowerCase();
    const matches = products.filter((product) => {
      if (cleanQuery.length > 0) {
        const haystack =
          `${product.name} ${product.club} ${product.country} ${product.season} ${product.categoryLabel}`.toLowerCase();
        if (!haystack.includes(cleanQuery)) {
          return false;
        }
      }
      if (
        selectedCategories.length > 0 &&
        !selectedCategories.includes(product.category)
      ) {
        return false;
      }
      if (selectedClubs.length > 0 && !selectedClubs.includes(product.club)) {
        return false;
      }
      if (
        selectedCountries.length > 0 &&
        !selectedCountries.includes(product.country)
      ) {
        return false;
      }
      if (selectedSeasons.length > 0 && !selectedSeasons.includes(product.season)) {
        return false;
      }
      if (
        selectedSizes.length > 0 &&
        !selectedSizes.some((sz) => product.sizes.includes(sz))
      ) {
        return false;
      }
      if (
        selectedPrices.length > 0 &&
        !selectedPrices.some((bandId) =>
          PRICE_BANDS.find((band) => band.id === bandId)?.matches(product),
        )
      ) {
        return false;
      }
      if (
        selectedAvailability.length > 0 &&
        !selectedAvailability.some((optionId) =>
          AVAILABILITY_OPTIONS.find((option) => option.id === optionId)?.matches(
            product,
          ),
        )
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...matches];
    if (sortBy === "newest") {
      sorted.sort((a, b) => Number(b.isNewArrival) - Number(a.isNewArrival));
    } else if (sortBy === "name-asc") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortBy === "price-asc") {
      sorted.sort((a, b) => a.priceBDT - b.priceBDT);
    } else if (sortBy === "price-desc") {
      sorted.sort((a, b) => b.priceBDT - a.priceBDT);
    } else {
      // "featured": featured first, then new arrivals, then rest
      sorted.sort(
        (a, b) =>
          Number(b.isFeatured) - Number(a.isFeatured) ||
          Number(b.isNewArrival) - Number(a.isNewArrival),
      );
    }
    return sorted;
  }, [
    products,
    selectedCategories,
    selectedClubs,
    selectedCountries,
    selectedSeasons,
    selectedSizes,
    selectedPrices,
    selectedAvailability,
    searchQuery,
    sortBy,
  ]);

  // Active filter chips for visual clarity and one-click removal
  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];

    if (searchQuery.trim().length > 0) {
      chips.push({
        key: "search-query",
        label: `Search: "${searchQuery.trim()}"`,
        onRemove: () => setSearchQuery(""),
      });
    }

    for (const cat of selectedCategories) {
      const tabLabel =
        CATEGORY_TABS.find((t) => t.id === cat)?.label ?? cat.toUpperCase();
      chips.push({
        key: `cat-${cat}`,
        label: `Category: ${tabLabel}`,
        onRemove: () =>
          setSelectedCategories((prev) => prev.filter((item) => item !== cat)),
      });
    }
    for (const club of selectedClubs) {
      chips.push({
        key: `club-${club}`,
        label: `Team: ${club}`,
        onRemove: () =>
          setSelectedClubs((prev) => prev.filter((item) => item !== club)),
      });
    }
    for (const country of selectedCountries) {
      chips.push({
        key: `country-${country}`,
        label: `Country: ${country}`,
        onRemove: () =>
          setSelectedCountries((prev) => prev.filter((item) => item !== country)),
      });
    }
    for (const season of selectedSeasons) {
      chips.push({
        key: `season-${season}`,
        label: `Season: ${season}`,
        onRemove: () =>
          setSelectedSeasons((prev) => prev.filter((item) => item !== season)),
      });
    }
    for (const sz of selectedSizes) {
      chips.push({
        key: `size-${sz}`,
        label: `Size: ${sz}`,
        onRemove: () =>
          setSelectedSizes((prev) => prev.filter((item) => item !== sz)),
      });
    }
    for (const pr of selectedPrices) {
      const label = PRICE_BANDS.find((band) => band.id === pr)?.label ?? pr;
      chips.push({
        key: `price-${pr}`,
        label,
        onRemove: () =>
          setSelectedPrices((prev) => prev.filter((item) => item !== pr)),
      });
    }
    for (const av of selectedAvailability) {
      const label =
        AVAILABILITY_OPTIONS.find((option) => option.id === av)?.label ?? av;
      chips.push({
        key: `avail-${av}`,
        label,
        onRemove: () =>
          setSelectedAvailability((prev) => prev.filter((item) => item !== av)),
      });
    }

    return chips;
  }, [
    searchQuery,
    selectedCategories,
    selectedClubs,
    selectedCountries,
    selectedSeasons,
    selectedSizes,
    selectedPrices,
    selectedAvailability,
  ]);

  const activeFilterCount = activeFilterChips.length;

  function renderFilterGroups(idPrefix: string) {
    return (
      <div className="flex flex-col gap-6">
        {/* 1. Category */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Category
          </legend>
          <div className="mt-3 flex flex-col gap-2.5">
            {(
              [
                { id: "club", label: "Club Jerseys" },
                { id: "national", label: "National Team Jerseys" },
                { id: "retro", label: "Retro Jerseys" },
              ] as const
            ).map((cat) => {
              const checked = selectedCategories.includes(cat.id);
              const inputId = `${idPrefix}-cat-${cat.id}`;
              return (
                <label
                  key={cat.id}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedCategories((prev) => toggleItem(prev, cat.id))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{cat.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 2. Club / Team */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Club / Team
          </legend>
          <div className="mt-3 flex flex-col gap-2">
            {facetClubs.map((club) => {
              const checked = selectedClubs.includes(club);
              const inputId = `${idPrefix}-club-${club.replace(/\s+/g, "-").toLowerCase()}`;
              return (
                <label
                  key={club}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedClubs((prev) => toggleItem(prev, club))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{club}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 3. Country */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Country
          </legend>
          <div className="mt-3 flex flex-col gap-2">
            {facetCountries.map((country) => {
              const checked = selectedCountries.includes(country);
              const inputId = `${idPrefix}-country-${country.replace(/\s+/g, "-").toLowerCase()}`;
              return (
                <label
                  key={country}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedCountries((prev) => toggleItem(prev, country))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{country}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 4. Season / Era */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Season / Era
          </legend>
          <div className="mt-3 flex flex-col gap-2">
            {facetSeasons.map((season) => {
              const checked = selectedSeasons.includes(season);
              const inputId = `${idPrefix}-season-${season.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`;
              return (
                <label
                  key={season}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedSeasons((prev) => toggleItem(prev, season))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{season}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 5. Jersey Size */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Jersey Size
          </legend>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {STOREFRONT_PRODUCT_SIZES.map((sz) => {
              const checked = selectedSizes.includes(sz);
              const inputId = `${idPrefix}-size-${sz}`;
              return (
                <label
                  key={sz}
                  htmlFor={inputId}
                  className={cn(
                    "jv-press flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-xs font-bold focus-within:ring-2 focus-within:ring-accent-text",
                    checked
                      ? "border-storm bg-storm text-white ring-1 ring-cyan/40"
                      : "border-line-strong/60 bg-bone/50 text-ink hover:border-storm",
                  )}
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedSizes((prev) => toggleItem(prev, sz))
                    }
                    className="sr-only"
                  />
                  <span>{sz}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 6. Price Range */}
        <fieldset className="border-b border-line/40 pb-5">
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Price Range
          </legend>
          <div className="mt-3 flex flex-col gap-2">
            {facetPrices.map((band) => {
              const checked = selectedPrices.includes(band.id);
              const inputId = `${idPrefix}-price-${band.id}`;
              return (
                <label
                  key={band.id}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedPrices((prev) => toggleItem(prev, band.id))
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{band.label}</span>
                </label>
              );
            })}
            {facetPrices.length === 0 ? (
              <p className="text-xs leading-normal text-muted">
                Price brackets appear once priced jerseys are listed.
              </p>
            ) : null}
          </div>
        </fieldset>

        {/* 7. Availability */}
        <fieldset>
          <legend className="font-display text-base uppercase tracking-wide text-ink -skew-x-6">
            Availability
          </legend>
          <div className="mt-3 flex flex-col gap-2">
            {facetAvailability.map((option) => {
              const checked = selectedAvailability.includes(option.id);
              const inputId = `${idPrefix}-avail-${option.id}`;
              return (
                <label
                  key={option.id}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 text-sm text-ink hover:text-accent-text"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedAvailability((prev) =>
                        toggleItem(prev, option.id),
                      )
                    }
                    className="h-4 w-4 rounded border-line-strong accent-storm focus:ring-2 focus:ring-accent-text"
                  />
                  <span>{option.label}</span>
                </label>
              );
            })}
            <p className="text-xs leading-normal text-muted">
              Availability reflects live stock in each size.
            </p>
          </div>
        </fieldset>
      </div>
    );
  }

  return (
    <div className="bg-white pb-14">
      {/* Page Header — Dark Storm Green editorial banner */}
      <section
        aria-labelledby="shop-page-heading"
        className="relative isolate overflow-hidden bg-ink-deep py-12 text-white sm:py-16 lg:py-20"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(70% 80% at 78% 30%, rgba(2,239,240,0.22) 0%, rgba(15,40,47,0.85) 55%, rgba(8,32,38,1) 100%)",
          }}
        />
        <Container className="relative">
          <div className="max-w-3xl">
            <span
              aria-hidden="true"
              className="mb-4 block h-1.5 w-14 rounded-full bg-cyan"
            />
            <h1
              id="shop-page-heading"
              className="font-display text-[clamp(2.75rem,6vw,5rem)] uppercase leading-[0.9] tracking-[-0.02em] text-white -skew-x-6"
            >
              SHOP ALL <span className="text-cyan">JERSEYS</span>
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
              {CATEGORY_TABS.find((tab) => tab.id === activeTab)?.description ??
                "Find your colours. Represent your team."}
            </p>
            <p className="mt-1.5 text-xs font-medium text-white/70 sm:text-sm">
              Cash on Delivery across Bangladesh · ৳70 inside Sylhet · ৳120 outside Sylhet
            </p>
          </div>

          {/* Category Navigation Tabs */}
          <nav
            aria-label="Shop categories"
            className="mt-8 flex flex-wrap items-center gap-2 sm:gap-3"
          >
            {CATEGORY_TABS.map((tab) => {
              const isCurrent = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleTabSelect(tab.id)}
                  aria-pressed={isCurrent}
                  className={cn(
                    "jv-press relative inline-flex h-11 items-center justify-center overflow-hidden rounded-lg px-4 text-xs font-bold uppercase tracking-[0.08em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan sm:px-5 sm:text-sm",
                    isCurrent
                      ? "text-storm"
                      : "border border-white/25 bg-white/5 text-white hover:border-cyan hover:text-cyan",
                  )}
                >
                  {/* Shared-layout cyan highlight glides between tabs on spring physics. */}
                  {isCurrent ? (
                    <motion.span
                      layoutId="shop-category-pill"
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-cyan shadow-[0_0_18px_rgba(2,239,240,0.3)]"
                      transition={JV_PILL_SPRING}
                    />
                  ) : null}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </Container>
      </section>

      {/* Sticky Mobile Filter / Sort Toolbar (visible below lg) */}
      <div
        className={
          isCatalogueEmpty
            ? "hidden"
            : "sticky top-16 z-30 border-b border-line/50 bg-white/95 backdrop-blur lg:hidden"
        }
      >
        <Container className="flex h-14 items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-controls="mobile-filter-drawer"
            className="jv-press inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-storm bg-storm px-3.5 text-xs font-bold uppercase tracking-[0.06em] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
          >
            <FilterIcon className="h-4 w-4 text-cyan" />
            <span>Filters</span>
            {activeFilterCount > 0 ? (
              <span
                key={`mobile-fc-${activeFilterCount}`}
                className="jv-value-bump inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-cyan px-1.5 text-[11px] font-extrabold tabular-nums text-storm"
              >
                {activeFilterCount}
              </span>
            ) : null}
          </button>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            <label htmlFor="mobile-sort-select" className="sr-only">
              Sort products
            </label>
            <select
              id="mobile-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="jv-input h-10 max-w-[190px] truncate rounded-lg border border-line-strong bg-white px-2.5 text-xs font-semibold text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} disabled={opt.disabled}>
                  Sort: {opt.label}
                </option>
              ))}
            </select>
          </div>
        </Container>
      </div>

      {/* Main Shop Layout: Left Filter Sidebar (Desktop) + Main Product Area */}
      <Container className="pt-8 sm:pt-10 lg:pt-12">
        <div
          className={cn(
            "grid grid-cols-1 gap-8 lg:items-start",
            !isCatalogueEmpty && "lg:grid-cols-12",
          )}
        >
          {/* Desktop Left Sidebar Filters */}
          <aside
            aria-label="Product filters"
            className={cn(
              "rounded-2xl border border-line/50 bg-bone/35 p-6 lg:col-span-3",
              isCatalogueEmpty ? "hidden" : "hidden lg:block",
            )}
          >
            <div className="mb-5 flex items-center justify-between border-b border-line/40 pb-4">
              <div className="flex items-center gap-2">
                <FilterIcon className="h-4 w-4 text-accent-text" />
                <h2 className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6">
                  Filters
                </h2>
                {activeFilterCount > 0 ? (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-storm px-1.5 text-xs font-bold text-white">
                    {activeFilterCount}
                  </span>
                ) : null}
              </div>

              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-bold uppercase tracking-[0.06em] text-accent-text underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear All
                </button>
              ) : null}
            </div>

            {renderFilterGroups("desktop")}
          </aside>

          {/* Main Product Browsing Content Area */}
          <div className={cn(!isCatalogueEmpty && "lg:col-span-9")}>
            {/* Top Toolbar: Result Count, Active Filter Indicators, and Desktop Sort */}
            <div
              className={
                isCatalogueEmpty
                  ? "hidden"
                  : "flex flex-col gap-4 rounded-xl border border-line/40 bg-bone/30 p-4 sm:flex-row sm:items-center sm:justify-between"
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <p
                  key={`showing-${filteredProducts.length}`}
                  aria-live="polite"
                  className="jv-value-bump text-sm font-bold tabular-nums text-ink"
                >
                  Showing {filteredProducts.length} of {products.length}{" "}
                  {products.length === 1 ? "jersey" : "jerseys"}
                </p>
                <span className="rounded bg-storm px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-cyan">
                  Live Catalogue
                </span>
              </div>

              {/* Desktop Sort Selector */}
              <div className="hidden items-center gap-2.5 lg:flex">
                <label
                  htmlFor="desktop-sort-select"
                  className="text-xs font-bold uppercase tracking-[0.08em] text-muted"
                >
                  Sort by:
                </label>
                <select
                  id="desktop-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="jv-input h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} disabled={opt.disabled}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Active Filter Indicators & Clear All */}
            {activeFilterChips.length > 0 ? (
              <div
                aria-label="Active filters"
                className="mt-4 flex flex-wrap items-center gap-2"
              >
                <span className="text-xs font-bold uppercase tracking-[0.06em] text-muted">
                  Active Filters:
                </span>
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.onRemove}
                    aria-label={`Remove filter ${chip.label}`}
                    className="jv-chip-enter jv-press inline-flex h-8 items-center gap-1.5 rounded-full border border-storm bg-storm px-3 text-xs font-semibold text-white hover:bg-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                  >
                    <span>{chip.label}</span>
                    <span aria-hidden="true" className="text-cyan">
                      ×
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="jv-press inline-flex h-8 items-center rounded-full border border-line-strong px-3 text-xs font-bold uppercase tracking-[0.06em] text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  Clear All
                </button>
              </div>
            ) : null}

            {/* Product Grid or Empty State */}
            <div className="min-h-[320px]">
              {products.length === 0 ? (
                <div className="jv-state-enter mt-6 flex flex-col items-center justify-center rounded-2xl border border-line/50 bg-bone/30 px-6 py-16 text-center">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-storm text-cyan">
                    <FilterIcon className="h-5 w-5" />
                  </span>
                  <h2 className="mt-4 font-display text-2xl uppercase tracking-tight text-ink -skew-x-6 sm:text-3xl">
                    The shop is getting stocked
                  </h2>
                  <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
                    No football jerseys are listed in the live catalogue yet. Club football jerseys, national team jerseys, and retro football kits will appear here as soon as they are published.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <ButtonLink
                      href="/"
                      variant="primary"
                      size="md"
                      className="font-bold uppercase tracking-[0.06em]"
                    >
                      Back to Home
                    </ButtonLink>
                    <ButtonLink
                      href="/track-order"
                      variant="secondary"
                      size="md"
                      className="bg-white font-bold uppercase tracking-[0.06em]"
                    >
                      Track an Order
                    </ButtonLink>
                  </div>
                </div>
              ) : filteredProducts.length > 0 ? (
                <div
                  key={`grid-${activeTab}-${sortBy}-${filteredProducts.length}`}
                  className="jv-state-enter"
                >
                  <ProductGrid
                    products={filteredProducts}
                    variant="shop"
                    className="mt-6"
                  />
                </div>
              ) : (
                <div className="jv-state-enter mt-6 flex flex-col items-center justify-center rounded-2xl border border-line/50 bg-bone/30 px-6 py-16 text-center">
                  <p className="font-display text-2xl uppercase tracking-tight text-ink -skew-x-6">
                    No jerseys match these filters
                  </p>
                  <p className="mt-2 max-w-md text-sm text-muted">
                    Try removing one or more active filters, or reset all filters
                    to browse the full catalogue.
                  </p>
                  <Button
                    variant="dark"
                    size="md"
                    onClick={clearAllFilters}
                    className="jv-press mt-5 font-bold uppercase tracking-[0.08em]"
                  >
                    Clear All Filters
                  </Button>
                </div>
              )}
            </div>

            {isCatalogueEmpty ? null : (
              <div className="mt-8 rounded-lg border border-line/40 bg-bone/60 px-4 py-3">
                <p className="border-l-2 border-cyan pl-3 text-xs font-medium leading-relaxed text-ink-soft sm:text-sm">
                  Prices and sizes are read live from the Jersey Valley
                  catalogue. Delivery is ৳70 inside Sylhet and ৳120 outside
                  Sylhet, confirmed at checkout.
                </p>
              </div>
            )}
          </div>
        </div>
      </Container>

      {/* Mobile Filter Drawer / Bottom Sheet */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end bg-ink-deep/70 backdrop-blur-xs lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-filter-drawer-title"
          id="mobile-filter-drawer"
        >
          <div className="flex max-h-[86vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-line/40 px-5 py-4">
              <div className="flex items-center gap-2">
                <FilterIcon className="h-4 w-4 text-accent-text" />
                <h2
                  id="mobile-filter-drawer-title"
                  className="font-display text-xl uppercase tracking-tight text-ink -skew-x-6"
                >
                  Filter Jerseys
                </h2>
                {activeFilterCount > 0 ? (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-storm px-1.5 text-xs font-bold text-white">
                    {activeFilterCount}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close filters"
                className="jv-press inline-flex h-10 w-10 items-center justify-center rounded-full border border-line/50 text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              {renderFilterGroups("mobile")}
            </div>

            <div className="flex items-center gap-3 border-t border-line/40 bg-paper px-5 py-4">
              <button
                type="button"
                onClick={clearAllFilters}
                className="jv-press inline-flex h-11 flex-1 items-center justify-center rounded-lg border border-line-strong bg-white px-4 text-xs font-bold uppercase tracking-[0.08em] text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Clear All
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="jv-press inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-cyan px-4 text-xs font-bold uppercase tracking-[0.08em] text-storm hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
              >
                Apply Filters ({filteredProducts.length})
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ShopClient;
