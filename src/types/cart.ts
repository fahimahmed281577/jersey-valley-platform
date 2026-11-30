import type { ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug, JerseyColourway } from "@/lib/concepts";
import type { DeliveryZone } from "@/lib/delivery";

export type CustomPrintSpec = {
  name: string;
  number: string;
};

export type CartItem = {
  /**
   * Deterministic composite line key:
   * `${productId}::${size}::${customName}::${customNumber}`
   * Ensures different sizes of the same product are separate cart items while
   * preventing duplicate entries for the same product + size + print.
   */
  lineKey: string;
  productId: string;
  slug: string;
  name: string;
  club: string;
  country: string;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  size: ProductSize;
  quantity: number;
  /**
   * Numeric unit price in BDT when backed by real priced catalogue records.
   * Explicitly `null` for conceptual placeholder products (never fabricated).
   */
  unitPriceBDT: number | null;
  isConceptual: boolean;
  customPrint?: CustomPrintSpec;
  colourway: JerseyColourway;
  /**
   * Product photograph URL from the catalogue (null when no photo exists;
   * falls back to the JerseyMock illustration in cart rows).
   */
  imageUrl?: string | null;
  addedAt: number;
};

export type GuestCartEnvelope = {
  version: 1;
  cartId: string;
  deliveryZone: DeliveryZone;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  items: CartItem[];
};

export type CartValidationItemResult = {
  lineKey: string;
  productId: string;
  size: ProductSize;
  quantity: number;
  unitPriceBDT: number | null;
  /** Current authoritative unit price from server (may differ from cached localStorage value) */
  currentUnitPriceBDT: number | null;
  lineSubtotalBDT: number | null;
  isConceptual: boolean;
  available: boolean;
  /** Stock status derived from server validation: 'ok' | 'low' | 'oos' */
  stockStatus: "ok" | "low" | "oos";
  /** Authoritative product image URL hydrated from server catalogue */
  imageUrl?: string | null;
  message?: string;
};

export type CartValidationResponse = {
  valid: boolean;
  expired: boolean;
  mode: "conceptual_demo" | "live_supabase";
  deliveryZone: DeliveryZone;
  deliveryChargeBDT: number;
  subtotalBDT: number | null;
  totalBDT: number | null;
  items: CartValidationItemResult[];
  warnings: string[];
};
