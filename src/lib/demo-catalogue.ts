/**
 * DEMO-ONLY PRODUCT PREVIEW CATALOGUE (PHASE 3)
 * ---------------------------------------------------------------------------
 * Strictly separated from live Supabase catalogue records (`fetchCatalogue()`).
 * - Never inserted into Supabase.
 * - Never included in `sitemap.xml` or `Product`/`Offer` JSON-LD.
 * - Non-purchasable: no BDT prices, no stock counts, no size availability
 *   claims, no cart/checkout actions, and no `/products/[slug]` links.
 * - Displayed only as visual previews when the live catalogue is empty.
 */

export type DemoCatalogueSection = "featured" | "new_arrivals";

export type DemoCatalogueProduct = {
  id: string;
  name: string;
  club: string;
  category: "club";
  categoryLabel: "Club Jerseys";
  section: DemoCatalogueSection;
  badge: "DEMO PREVIEW";
  priceLabel: "Price TBA (Demo)";
  availabilityLabel: "Demo Preview · Stock TBA";
  imageSrc: string;
  imageAlt: string;
  isDemo: true;
};

export const DEMO_FEATURED_PRODUCTS: readonly DemoCatalogueProduct[] = [
  {
    id: "demo-real-madrid-home",
    name: "Real Madrid Home Jersey",
    club: "Real Madrid",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "featured",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/real-madrid-home-jersey.webp",
    imageAlt: "White Real Madrid-style home football jersey",
    isDemo: true,
  },
  {
    id: "demo-barcelona-home",
    name: "FC Barcelona Home Jersey",
    club: "FC Barcelona",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "featured",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/barcelona-home-jersey.webp",
    imageAlt: "Blue and red striped FC Barcelona-style home football jersey",
    isDemo: true,
  },
  {
    id: "demo-liverpool-home",
    name: "Liverpool Home Jersey",
    club: "Liverpool",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "featured",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/liverpool-home-jersey.webp",
    imageAlt: "Red Liverpool-style home football jersey",
    isDemo: true,
  },
  {
    id: "demo-manchester-city-home",
    name: "Manchester City Home Jersey",
    club: "Manchester City",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "featured",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/manchester-city-home-jersey.webp",
    imageAlt: "Sky blue Manchester City-style home football jersey",
    isDemo: true,
  },
];

/**
 * Currently 3 available New Arrivals demo images.
 * Chelsea Home Jersey will be added once its image is supplied.
 */
export const DEMO_NEW_ARRIVAL_PRODUCTS: readonly DemoCatalogueProduct[] = [
  {
    id: "demo-arsenal-home",
    name: "Arsenal Home Jersey",
    club: "Arsenal",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "new_arrivals",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/arsenal-home-jersey.webp",
    imageAlt: "Red and white Arsenal-style home football jersey",
    isDemo: true,
  },
  {
    id: "demo-inter-milan-home",
    name: "Inter Milan Home Jersey",
    club: "Inter Milan",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "new_arrivals",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/inter-milan-home-jersey.webp",
    imageAlt: "Blue and black striped Inter Milan-style football jersey",
    isDemo: true,
  },
  {
    id: "demo-bayern-munich-home",
    name: "Bayern Munich Home Jersey",
    club: "Bayern Munich",
    category: "club",
    categoryLabel: "Club Jerseys",
    section: "new_arrivals",
    badge: "DEMO PREVIEW",
    priceLabel: "Price TBA (Demo)",
    availabilityLabel: "Demo Preview · Stock TBA",
    imageSrc: "/images/products/bayern-munich-home-jersey.webp",
    imageAlt: "White and red Bayern Munich-style home football jersey",
    isDemo: true,
  },
];

export const DEMO_CATALOGUE_PRODUCTS: readonly DemoCatalogueProduct[] = [
  ...DEMO_FEATURED_PRODUCTS,
  ...DEMO_NEW_ARRIVAL_PRODUCTS,
];
