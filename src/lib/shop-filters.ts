import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug } from "@/lib/concepts";

export type ShopSortOption =
  | "featured"
  | "newest"
  | "price-asc"
  | "price-desc"
  | "name-asc";

export type ParsedShopFilters = {
  categories: JerseyCategorySlug[];
  sizes: ProductSize[];
  sort: ShopSortOption;
  q: string;
};

const VALID_CATEGORIES = new Set<JerseyCategorySlug>([
  "club",
  "national",
  "retro",
]);

const VALID_SIZES = new Set<string>(PRODUCT_SIZES);

const VALID_SORTS = new Set<ShopSortOption>([
  "featured",
  "newest",
  "price-asc",
  "price-desc",
  "name-asc",
]);

type ParamSource =
  | URLSearchParams
  | { get: (name: string) => string | null }
  | Record<string, string | string[] | undefined>;

function readParam(source: ParamSource, key: string): string {
  if (typeof (source as URLSearchParams).get === "function") {
    return (source as URLSearchParams).get(key) ?? "";
  }
  const raw = (source as Record<string, string | string[] | undefined>)[key];
  if (Array.isArray(raw)) return raw.join(",");
  return typeof raw === "string" ? raw : "";
}

export function parseShopFilterParams(source: ParamSource): ParsedShopFilters {
  const rawCat = readParam(source, "category");
  const categories: JerseyCategorySlug[] = [];
  for (const part of rawCat.split(",")) {
    const clean = part.trim().toLowerCase() as JerseyCategorySlug;
    if (VALID_CATEGORIES.has(clean) && !categories.includes(clean)) {
      categories.push(clean);
    }
  }

  const rawSize = readParam(source, "size");
  const sizes: ProductSize[] = [];
  for (const part of rawSize.split(",")) {
    const clean = part.trim().toUpperCase();
    if (VALID_SIZES.has(clean) && !sizes.includes(clean as ProductSize)) {
      sizes.push(clean as ProductSize);
    }
  }

  const rawSort = readParam(source, "sort").trim().toLowerCase() as ShopSortOption;
  const sort: ShopSortOption = VALID_SORTS.has(rawSort) ? rawSort : "featured";

  const q = readParam(source, "q").trim().slice(0, 80);

  return { categories, sizes, sort, q };
}

export function buildShopFilterUrl(filters: ParsedShopFilters): string {
  const params = new URLSearchParams();
  if (filters.categories.length > 0) {
    params.set("category", filters.categories.join(","));
  }
  if (filters.sizes.length > 0) {
    params.set("size", filters.sizes.join(","));
  }
  if (filters.sort !== "featured") {
    params.set("sort", filters.sort);
  }
  if (filters.q.trim().length > 0) {
    params.set("q", filters.q.trim());
  }
  const qs = params.toString();
  return qs ? `/shop?${qs}` : "/shop";
}
