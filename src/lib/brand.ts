/**
 * Brand constants — Jersey Valley (Phase 1 design system).
 * Palette is locked to the three official brand colours.
 */
export const BRAND = {
  name: "JERSEY VALLEY",
  wordmark: "JERSEY VALLEY",
  tagline: "Represent your colours. Own your game.",
  colours: {
    white: "#FFFFFF",
    stormGreen: "#0F282F",
    vividCyan: "#02EFF0",
  },
  gradient: "#0F282F → #02EFF0",
} as const;

/** Approved website navigation (Section 5 of the master specification). */
export const NAV_ITEMS = [
  { label: "Home", href: "/" },
  { label: "Shop", href: "/shop" },
  { label: "Club", href: "/shop?category=club" },
  { label: "National Teams", href: "/shop?category=national" },
  { label: "Retro", href: "/shop?category=retro" },
  { label: "Track Order", href: "/track-order" },
] as const;

/** Canonical sizes supported in the database / admin inventory (includes legacy XXXL). */
export const PRODUCT_SIZES = ["S", "M", "L", "XL", "XXL", "XXXL"] as const;

/** Standard storefront jersey sizes shown to customers (S–XXL). */
export const STOREFRONT_PRODUCT_SIZES = ["S", "M", "L", "XL", "XXL"] as const;

export type ProductSize = (typeof PRODUCT_SIZES)[number];