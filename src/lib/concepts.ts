/**
 * CONCEPTUAL PLACEHOLDER DATA — PHASE 2 & PHASE 3
 * ---------------------------------------------------------------------------
 * No real catalogue data has been supplied. Every record below is a labelled
 * concept used only to prove the homepage, shop and product details layouts.
 * There are deliberately:
 *   - no real prices (rendered as "Price TBA")
 *   - no stock counts, reviews, ratings or fabric specifications
 *   - no real club, national team or retro product identities
 *   - no fabricated size availability or measurement values
 * Replace this module with `src/lib/products.ts` once the real catalogue exists.
 */

import { PRODUCT_SIZES, type ProductSize } from "@/lib/brand";

export type JerseyPattern =
  | "sash"
  | "stripes"
  | "halves"
  | "hoops"
  | "pinstripe"
  | "retro"
  | "plain";

export type JerseyColourway = {
  body: string;
  accent: string;
  trim: string;
  outline: string;
  pattern: JerseyPattern;
};

export type JerseyCategorySlug = "club" | "national" | "retro";

export type ConceptProduct = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string;
  season: string;
  badge: string;
  category: JerseyCategorySlug;
  categoryLabel: "Club Jerseys" | "National Team Jerseys" | "Retro Jerseys";
  availabilityLabel: "Availability TBA (Concept)";
  priceStatus: "Price TBA (Concept)";
  isFeatured: boolean;
  isNewArrival: boolean;
  description: string;
  colourway: JerseyColourway;
  sizes: readonly ProductSize[];
  /**
   * Conceptual demonstration of a disabled size state in the UI only.
   * Explicitly labelled as a UI state preview, not real stock data.
   */
  demoDisabledSizes?: readonly ProductSize[];
};

export type ConceptCategory = {
  id: string;
  index: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  imageSrc: string;
  colourway: JerseyColourway;
};

const STORM = "#0F282F";
const CYAN = "#02EFF0";
const WHITE = "#FFFFFF";
const BONE = "#F2F5F5";

const ALL_SIZES: readonly ProductSize[] = PRODUCT_SIZES;

/** Section 03 — featured grid. Four concepts, no real inventory. */
export const FEATURED_CONCEPTS: readonly ConceptProduct[] = [
  {
    id: "featured-home-01",
    slug: "concept-home-jersey-01",
    name: "Concept Home Jersey",
    club: "Concept Club 01",
    country: "Concept Region A",
    season: "2025/26 Season",
    badge: "NEW SEASON",
    category: "club",
    categoryLabel: "Club Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: true,
    isNewArrival: false,
    description:
      "Conceptual placeholder kit for Phase 3 UI verification. Clean white home silhouette with Storm Green shoulder blocking and Vivid Cyan collar and cuff trim. Actual product specifications, fabric details and pricing will be supplied with the verified catalogue.",
    colourway: { body: WHITE, accent: STORM, trim: CYAN, outline: STORM, pattern: "plain" },
    sizes: ALL_SIZES,
  },
  {
    id: "featured-away-02",
    slug: "concept-stripes-jersey-02",
    name: "Concept Stripes Jersey",
    club: "Concept Club 02",
    country: "Concept Region B",
    season: "2025/26 Season",
    badge: "BESTSELLER",
    category: "club",
    categoryLabel: "Club Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: true,
    isNewArrival: false,
    description:
      "Conceptual vertical-stripe club jersey placeholder. Built in deep Storm Green with high-contrast Vivid Cyan vertical stripes to demonstrate gallery switching and custom back print legibility.",
    colourway: { body: STORM, accent: CYAN, trim: CYAN, outline: CYAN, pattern: "stripes" },
    sizes: ALL_SIZES,
  },
  {
    id: "featured-third-03",
    slug: "concept-pinstripe-jersey-03",
    name: "Concept Pinstripe Jersey",
    club: "Concept Club 03",
    country: "Concept Region A",
    season: "2025/26 Season",
    badge: "POPULAR",
    category: "club",
    categoryLabel: "Club Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: true,
    isNewArrival: false,
    description:
      "Conceptual fine-pinstripe shirt placeholder on a Storm Green base with crisp White pinstripes and Vivid Cyan collar accents. Illustrates dark-kit custom name and number previewing.",
    colourway: { body: STORM, accent: WHITE, trim: CYAN, outline: CYAN, pattern: "pinstripe" },
    sizes: ALL_SIZES,
  },
  {
    id: "featured-heritage-04",
    slug: "concept-sash-jersey-04",
    name: "Concept Sash Jersey",
    club: "Concept Club 04",
    country: "Concept Region C",
    season: "2025/26 Season",
    badge: "TRENDING",
    category: "club",
    categoryLabel: "Club Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: true,
    isNewArrival: false,
    description:
      "Conceptual diagonal-sash away jersey placeholder on a bone-white surface with a Vivid Cyan diagonal sash and Storm Green collar trim.",
    colourway: { body: BONE, accent: CYAN, trim: STORM, outline: STORM, pattern: "sash" },
    sizes: ALL_SIZES,
  },
];

/** Section 04 — new arrivals. Same placeholder contract as above. */
export const NEW_ARRIVAL_CONCEPTS: readonly ConceptProduct[] = [
  {
    id: "new-night-01",
    slug: "concept-night-kit-01",
    name: "Concept Night Kit 01",
    club: "Concept Athletic",
    country: "Concept Region B",
    season: "2025/26 Season",
    badge: "NEW ARRIVAL",
    category: "club",
    categoryLabel: "Club Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: true,
    description:
      "Conceptual floodlight edition placeholder kit with a diagonal Vivid Cyan sash across a dark Storm Green body and white sleeve trim.",
    colourway: { body: STORM, accent: CYAN, trim: WHITE, outline: CYAN, pattern: "sash" },
    sizes: ALL_SIZES,
  },
  {
    id: "new-ice-02",
    slug: "concept-halves-kit-02",
    name: "Concept Halves Kit 02",
    club: "Concept National Side A",
    country: "Concept Nation Alpha",
    season: "2025/26 Season",
    badge: "NEW ARRIVAL",
    category: "national",
    categoryLabel: "National Team Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: true,
    description:
      "Conceptual split-halves national team shirt placeholder combining pure White and Storm Green halves with Vivid Cyan collar and hem detailing.",
    colourway: { body: WHITE, accent: STORM, trim: CYAN, outline: STORM, pattern: "halves" },
    sizes: ALL_SIZES,
  },
  {
    id: "new-volt-03",
    slug: "concept-volt-kit-03",
    name: "Concept Volt Kit 03",
    club: "Concept National Side B",
    country: "Concept Nation Beta",
    season: "2025/26 Season",
    badge: "NEW ARRIVAL",
    category: "national",
    categoryLabel: "National Team Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: true,
    description:
      "Conceptual tournament edition national placeholder in Vivid Cyan with Storm Green vertical stripes and collar rib.",
    colourway: { body: CYAN, accent: STORM, trim: STORM, outline: STORM, pattern: "stripes" },
    sizes: ALL_SIZES,
  },
  {
    id: "new-archive-04",
    slug: "concept-archive-kit-04",
    name: "Concept Archive Kit 04",
    club: "Concept Sporting Heritage",
    country: "Concept Region C",
    season: "1998/99 Era",
    badge: "NEW ARRIVAL",
    category: "retro",
    categoryLabel: "Retro Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: true,
    description:
      "Conceptual late-90s hoop jersey placeholder with Storm Green horizontal hoops across a bone base and Vivid Cyan collar trim.",
    colourway: { body: BONE, accent: STORM, trim: CYAN, outline: STORM, pattern: "hoops" },
    sizes: ALL_SIZES,
  },
];

/** Additional conceptual items to populate the Phase 3 Shop catalogue across all categories. */
export const EXTRA_SHOP_CONCEPTS: readonly ConceptProduct[] = [
  {
    id: "national-crest-05",
    slug: "concept-national-home-05",
    name: "Concept National Home 05",
    club: "Concept National Side C",
    country: "Concept Nation Gamma",
    season: "2026 Tournament",
    badge: "NATIONAL CONCEPT",
    category: "national",
    categoryLabel: "National Team Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: false,
    description:
      "Conceptual national federation home shirt placeholder featuring a Storm Green base, Vivid Cyan diagonal sash, and high-contrast custom numbering preview.",
    colourway: { body: STORM, accent: CYAN, trim: CYAN, outline: CYAN, pattern: "sash" },
    sizes: ALL_SIZES,
  },
  {
    id: "national-away-06",
    slug: "concept-national-away-06",
    name: "Concept National Away 06",
    club: "Concept National Side A",
    country: "Concept Nation Alpha",
    season: "2026 Tournament",
    badge: "NATIONAL CONCEPT",
    category: "national",
    categoryLabel: "National Team Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: false,
    description:
      "Conceptual national federation away shirt placeholder on a crisp white base with Vivid Cyan halves blocking and Storm Green cuff trim.",
    colourway: { body: WHITE, accent: CYAN, trim: STORM, outline: STORM, pattern: "halves" },
    sizes: ALL_SIZES,
  },
  {
    id: "retro-classic-82",
    slug: "concept-retro-classic-82",
    name: "Concept Heritage 1982 Kit",
    club: "Concept Golden Era XI",
    country: "Concept NationBeta",
    season: "1982 Era",
    badge: "RETRO CONCEPT",
    category: "retro",
    categoryLabel: "Retro Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: false,
    description:
      "Conceptual 1982 golden-era heritage jersey placeholder with chevron chest geometry and classic collar styling.",
    colourway: { body: BONE, accent: STORM, trim: STORM, outline: STORM, pattern: "retro" },
    sizes: ALL_SIZES,
  },
  {
    id: "retro-classic-06",
    slug: "concept-retro-classic-06",
    name: "Concept Heritage 2006 Kit",
    club: "Concept Archive Club",
    country: "Concept Region A",
    season: "2005/06 Era",
    badge: "RETRO CONCEPT",
    category: "retro",
    categoryLabel: "Retro Jerseys",
    availabilityLabel: "Availability TBA (Concept)",
    priceStatus: "Price TBA (Concept)",
    isFeatured: false,
    isNewArrival: false,
    description:
      "Conceptual mid-2000s heritage placeholder shirt in deep Storm Green with Vivid Cyan chevron panelling and white collar trim.",
    colourway: { body: STORM, accent: CYAN, trim: WHITE, outline: CYAN, pattern: "retro" },
    sizes: ALL_SIZES,
  },
];

/** Combined Phase 3 conceptual catalogue (12 clearly labelled conceptual items). */
export const ALL_CONCEPT_PRODUCTS: readonly ConceptProduct[] = [
  ...FEATURED_CONCEPTS,
  ...NEW_ARRIVAL_CONCEPTS,
  ...EXTRA_SHOP_CONCEPTS,
];

export function getConceptProductBySlug(slug: string): ConceptProduct | undefined {
  return ALL_CONCEPT_PRODUCTS.find((item) => item.slug === slug || item.id === slug);
}

export function getRelatedConceptProducts(currentSlug: string, limit = 4): readonly ConceptProduct[] {
  const current = getConceptProductBySlug(currentSlug);
  if (!current) return FEATURED_CONCEPTS.slice(0, limit);

  const sameCategory = ALL_CONCEPT_PRODUCTS.filter(
    (item) => item.slug !== current.slug && item.category === current.category,
  );
  const others = ALL_CONCEPT_PRODUCTS.filter(
    (item) => item.slug !== current.slug && item.category !== current.category,
  );
  return [...sameCategory, ...others].slice(0, limit);
}

/** Section 02 — three category entries into the catalogue. */
export const CATEGORY_CONCEPTS: readonly ConceptCategory[] = [
  {
    id: "category-club",
    index: "01",
    title: "CLUB JERSEYS",
    description: "Top club kits from around the world.",
    ctaLabel: "EXPLORE CLUBS",
    href: "/shop?category=club",
    imageSrc: "/images/cat-club.jpg",
    colourway: { body: STORM, accent: CYAN, trim: CYAN, outline: CYAN, pattern: "sash" },
  },
  {
    id: "category-national",
    index: "02",
    title: "NATIONAL TEAM JERSEYS",
    description: "Represent your country with pride.",
    ctaLabel: "EXPLORE NATIONALS",
    href: "/shop?category=national",
    imageSrc: "/images/cat-national.jpg",
    colourway: { body: WHITE, accent: STORM, trim: CYAN, outline: STORM, pattern: "halves" },
  },
  {
    id: "category-retro",
    index: "03",
    title: "RETRO JERSEYS",
    description: "Classic designs that never fade.",
    ctaLabel: "EXPLORE RETRO",
    href: "/shop?category=retro",
    imageSrc: "/images/cat-retro.jpg",
    colourway: { body: BONE, accent: STORM, trim: CYAN, outline: STORM, pattern: "retro" },
  },
];

/** Section 05 — three heritage colourways for the editorial collage. */
export const RETRO_COLLAGE: readonly { id: string; label: string; era: string; colourway: JerseyColourway }[] = [
  {
    id: "retro-1982",
    label: "1982",
    era: "GOLDEN ERA I",
    colourway: { body: BONE, accent: STORM, trim: STORM, outline: STORM, pattern: "retro" },
  },
  {
    id: "retro-1998",
    label: "1998",
    era: "GOLDEN ERA II",
    colourway: { body: WHITE, accent: CYAN, trim: STORM, outline: STORM, pattern: "stripes" },
  },
  {
    id: "retro-2006",
    label: "2006",
    era: "GOLDEN ERA III",
    colourway: { body: STORM, accent: CYAN, trim: WHITE, outline: CYAN, pattern: "hoops" },
  },
];

/** Shared, explicit disclaimer shown wherever concepts appear. */
export const CONCEPT_NOTE =
  "All products shown are conceptual placeholders. Names, colourways, seasons, prices and sizes are illustrative only — no real catalogue data has been supplied yet.";
