import type { ProductSize } from "@/lib/brand";
import type { JerseyCategorySlug, JerseyColourway } from "@/lib/concepts";
import { isValidDeliveryZone, type DeliveryZone } from "@/lib/delivery";
import {
  isValidProductSize,
  MAX_QTY_PER_LINE,
  validateCustomPrint,
} from "@/lib/validation";
import type { CartItem, CustomPrintSpec, GuestCartEnvelope } from "@/types/cart";

/**
 * Minimal product shape the guest cart needs to persist a line.
 * Satisfied structurally by both `ConceptProduct` and the live
 * `CatalogueProduct` model, so the cart never depends on one data source.
 */
export type CartProductRef = {
  id: string;
  slug: string;
  name: string;
  club: string;
  country: string;
  season: string;
  category: JerseyCategorySlug;
  categoryLabel: string;
  colourway: JerseyColourway;
  /** Product photograph URL from the catalogue (null when no photo exists). */
  imageUrl?: string | null;
};

export const GUEST_CART_STORAGE_KEY = "jv_guest_cart_v1";
export const GUEST_CART_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days = 604,800,000 ms

export function generateGuestCartId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `jv-cart-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Deterministic composite line key:
 * - Different sizes of the same product produce distinct keys -> separate cart items.
 * - Identical product + size + custom print produces the same key -> consolidated quantity.
 */
export function buildCartLineKey(
  productId: string,
  size: ProductSize,
  customPrint?: CustomPrintSpec,
): string {
  const cleanName = (customPrint?.name ?? "").trim().toUpperCase();
  const cleanNumber = (customPrint?.number ?? "").trim();
  return `${productId}::${size}::${cleanName}::${cleanNumber}`;
}

export function createFreshCartEnvelope(
  deliveryZone: DeliveryZone = "inside_sylhet",
  now = Date.now(),
): GuestCartEnvelope {
  return {
    version: 1,
    cartId: generateGuestCartId(),
    deliveryZone,
    createdAt: now,
    updatedAt: now,
    expiresAt: now + GUEST_CART_TTL_MS,
    items: [],
  };
}

export function isCartEnvelopeExpired(
  envelope: Pick<GuestCartEnvelope, "expiresAt">,
  now = Date.now(),
): boolean {
  return !Number.isFinite(envelope.expiresAt) || now > envelope.expiresAt;
}

/**
 * Reads and validates the persistent guest cart from `localStorage`.
 * Enforces the 7-day expiration policy: if the stored cart is past `expiresAt`,
 * it is immediately removed and `{ envelope: fresh, expired: true }` is returned.
 */
export function loadGuestCartFromStorage(now = Date.now()): {
  envelope: GuestCartEnvelope;
  expired: boolean;
} {
  if (typeof window === "undefined") {
    return { envelope: createFreshCartEnvelope("inside_sylhet", now), expired: false };
  }

  try {
    const raw = window.localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) {
      return { envelope: createFreshCartEnvelope("inside_sylhet", now), expired: false };
    }

    const parsed = JSON.parse(raw) as Partial<GuestCartEnvelope>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.items)) {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
      return { envelope: createFreshCartEnvelope("inside_sylhet", now), expired: false };
    }

    if (
      typeof parsed.expiresAt !== "number" ||
      isCartEnvelopeExpired({ expiresAt: parsed.expiresAt }, now)
    ) {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
      return { envelope: createFreshCartEnvelope("inside_sylhet", now), expired: true };
    }

    const deliveryZone: DeliveryZone = isValidDeliveryZone(parsed.deliveryZone)
      ? parsed.deliveryZone
      : "inside_sylhet";

    // Sanitize and deduplicate stored items by lineKey
    const byKey = new Map<string, CartItem>();
    for (const rawItem of parsed.items) {
      if (
        !rawItem ||
        typeof rawItem.productId !== "string" ||
        !isValidProductSize(rawItem.size) ||
        typeof rawItem.quantity !== "number" ||
        rawItem.quantity < 1
      ) {
        continue;
      }

      const printCheck = validateCustomPrint(
        rawItem.customPrint?.name,
        rawItem.customPrint?.number,
      );
      const customPrint =
        printCheck.cleanName || printCheck.cleanNumber
          ? { name: printCheck.cleanName, number: printCheck.cleanNumber }
          : undefined;
      const lineKey = buildCartLineKey(rawItem.productId, rawItem.size, customPrint);
      const clampedQty = Math.min(Math.floor(rawItem.quantity), MAX_QTY_PER_LINE);

      const existing = byKey.get(lineKey);
      if (existing) {
        existing.quantity = Math.min(existing.quantity + clampedQty, MAX_QTY_PER_LINE);
      } else {
        byKey.set(lineKey, {
          ...rawItem,
          lineKey,
          quantity: clampedQty,
          unitPriceBDT:
            typeof rawItem.unitPriceBDT === "number" && rawItem.unitPriceBDT >= 0
              ? rawItem.unitPriceBDT
              : null,
          isConceptual: rawItem.isConceptual ?? rawItem.unitPriceBDT === null,
          customPrint,
        });
      }
    }

    const validEnvelope: GuestCartEnvelope = {
      version: 1,
      cartId:
        typeof parsed.cartId === "string" && parsed.cartId.trim()
          ? parsed.cartId
          : generateGuestCartId(),
      deliveryZone,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : now,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : now,
      expiresAt: parsed.expiresAt,
      items: Array.from(byKey.values()),
    };

    return { envelope: validEnvelope, expired: false };
  } catch {
    try {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    return { envelope: createFreshCartEnvelope("inside_sylhet", now), expired: false };
  }
}

export function saveGuestCartToStorage(envelope: GuestCartEnvelope): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // ignore quota errors
  }
}

export function clearGuestCartStorage(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Pure helper to add or merge a product + size (+ optional custom print) into
 * an existing cart items array.
 * - Different sizes of the same product get distinct `lineKey`s -> separate entries.
 * - Same product + size + custom print gets merged by incrementing `quantity`.
 */
export function upsertCartItem(
  currentItems: readonly CartItem[],
  params: {
    product: CartProductRef;
    size: ProductSize;
    quantity?: number;
    unitPriceBDT?: number | null;
    customPrint?: CustomPrintSpec;
    now?: number;
  },
): CartItem[] {
  const {
    product,
    size,
    quantity = 1,
    unitPriceBDT = null,
    customPrint,
    now = Date.now(),
  } = params;
  const printCheck = validateCustomPrint(customPrint?.name, customPrint?.number);
  const normalizedPrint =
    printCheck.cleanName || printCheck.cleanNumber
      ? { name: printCheck.cleanName, number: printCheck.cleanNumber }
      : undefined;

  const lineKey = buildCartLineKey(product.id, size, normalizedPrint);
  const addQty = Math.max(1, Math.min(Math.floor(quantity), MAX_QTY_PER_LINE));

  const existingIndex = currentItems.findIndex((item) => item.lineKey === lineKey);
  if (existingIndex !== -1) {
    return currentItems.map((item, idx) =>
      idx === existingIndex
        ? {
            ...item,
            quantity: Math.min(item.quantity + addQty, MAX_QTY_PER_LINE),
            imageUrl: item.imageUrl ?? product.imageUrl ?? null,
          }
        : item,
    );
  }

  const newItem: CartItem = {
    lineKey,
    productId: product.id,
    slug: product.slug,
    name: product.name,
    club: product.club,
    country: product.country,
    season: product.season,
    category: product.category,
    categoryLabel: product.categoryLabel,
    size,
    quantity: addQty,
    unitPriceBDT:
      typeof unitPriceBDT === "number" && unitPriceBDT >= 0 ? unitPriceBDT : null,
    isConceptual: unitPriceBDT === null,
    customPrint: normalizedPrint,
    colourway: product.colourway,
    imageUrl: product.imageUrl ?? null,
    addedAt: now,
  };

  return [...currentItems, newItem];
}
