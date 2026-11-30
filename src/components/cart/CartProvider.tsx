"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ProductSize } from "@/lib/brand";
import {
  getDeliveryChargeBDT,
  type DeliveryZone,
} from "@/lib/delivery";
import {
  clearGuestCartStorage,
  createFreshCartEnvelope,
  GUEST_CART_STORAGE_KEY,
  GUEST_CART_TTL_MS,
  isCartEnvelopeExpired,
  loadGuestCartFromStorage,
  saveGuestCartToStorage,
  upsertCartItem,
  type CartProductRef,
} from "@/lib/cart-storage";
import { calculateCartPricing } from "@/lib/cart-pricing";
import { useSiteSettings } from "@/components/storefront/SiteSettingsProvider";
import { MAX_QTY_PER_LINE } from "@/lib/validation";
import type { CartItem, CustomPrintSpec, GuestCartEnvelope } from "@/types/cart";

export type CartContextValue = {
  cartId: string;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  items: readonly CartItem[];
  itemCount: number;
  deliveryZone: DeliveryZone;
  deliveryChargeBDT: number;
  /** Numeric subtotal in BDT when all items carry numeric prices; null in Conceptual Demo Mode. */
  subtotalBDT: number | null;
  /** Numeric bundle discount applied to subtotal (BDT); 0 when no bundle qualifies. */
  bundleDiscountBDT: number;
  /** Effective delivery charge after free-delivery unlock (BDT). */
  effectiveDeliveryChargeBDT: number;
  /** True when free delivery is unlocked by item count threshold. */
  freeDeliveryUnlocked: boolean;
  /** Numeric total (subtotal − bundle discount + effective delivery) when subtotal is numeric; null in Conceptual Demo Mode. */
  totalBDT: number | null;
  isConceptualMode: boolean;
  isHydrated: boolean;
  isDrawerOpen: boolean;
  expiredNotice: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  dismissExpiredNotice: () => void;
  setDeliveryZone: (zone: DeliveryZone) => void;
  addItem: (params: {
    product: CartProductRef;
    size: ProductSize;
    quantity?: number;
    unitPriceBDT?: number | null;
    customPrint?: CustomPrintSpec;
    openCartDrawer?: boolean;
  }) => void;
  updateQuantity: (lineKey: string, nextQuantity: number) => void;
  incrementItem: (lineKey: string) => void;
  decrementItem: (lineKey: string) => void;
  removeItem: (lineKey: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const siteSettings = useSiteSettings();
  const [envelope, setEnvelope] = useState<GuestCartEnvelope>(() =>
    createFreshCartEnvelope("inside_sylhet"),
  );
  const [isHydrated, setIsHydrated] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [expiredNotice, setExpiredNotice] = useState(false);

  // Hydrate from localStorage on client mount & enforce 7-day expiration
  useEffect(() => {
    const { envelope: loaded, expired } = loadGuestCartFromStorage(Date.now());
    setEnvelope(loaded);
    if (expired) {
      setExpiredNotice(true);
    }
    setIsHydrated(true);
  }, []);

  // Cross-tab storage synchronization & window focus 7-day expiry check
  useEffect(() => {
    if (!isHydrated) return;

    function handleStorage(event: StorageEvent) {
      if (event.key === GUEST_CART_STORAGE_KEY || event.key === null) {
        const { envelope: loaded, expired } = loadGuestCartFromStorage(Date.now());
        setEnvelope(loaded);
        if (expired) setExpiredNotice(true);
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        setEnvelope((current) => {
          if (current.items.length > 0 && isCartEnvelopeExpired(current, Date.now())) {
            clearGuestCartStorage();
            setExpiredNotice(true);
            return createFreshCartEnvelope(current.deliveryZone, Date.now());
          }
          return current;
        });
      }
    }

    window.addEventListener("storage", handleStorage);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("storage", handleStorage);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isHydrated]);

  // Persist envelope changes after hydration
  const commitEnvelope = useCallback(
    (updater: (prev: GuestCartEnvelope) => GuestCartEnvelope) => {
      setEnvelope((prev) => {
        const now = Date.now();
        // Check if current cart expired before mutating
        const base =
          prev.items.length > 0 && isCartEnvelopeExpired(prev, now)
            ? createFreshCartEnvelope(prev.deliveryZone, now)
            : prev;
        const next = updater(base);
        saveGuestCartToStorage(next);
        return next;
      });
    },
    [],
  );

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const dismissExpiredNotice = useCallback(() => setExpiredNotice(false), []);

  const setDeliveryZone = useCallback(
    (zone: DeliveryZone) => {
      commitEnvelope((prev) => ({
        ...prev,
        deliveryZone: zone,
        updatedAt: Date.now(),
      }));
    },
    [commitEnvelope],
  );

  const addItem = useCallback(
    (params: {
      product: CartProductRef;
      size: ProductSize;
      quantity?: number;
      unitPriceBDT?: number | null;
      customPrint?: CustomPrintSpec;
      openCartDrawer?: boolean;
    }) => {
      const now = Date.now();
      setExpiredNotice(false);
      commitEnvelope((prev) => {
        const isFirstItem = prev.items.length === 0;
        const nextItems = upsertCartItem(prev.items, {
          product: params.product,
          size: params.size,
          quantity: params.quantity ?? 1,
          unitPriceBDT: params.unitPriceBDT ?? null,
          customPrint: params.customPrint,
          now,
        });
        return {
          ...prev,
          createdAt: isFirstItem ? now : prev.createdAt,
          updatedAt: now,
          expiresAt: now + GUEST_CART_TTL_MS,
          items: nextItems,
        };
      });

      if (params.openCartDrawer !== false) {
        setIsDrawerOpen(true);
      }
    },
    [commitEnvelope],
  );

  const updateQuantity = useCallback(
    (lineKey: string, nextQuantity: number) => {
      const now = Date.now();
      commitEnvelope((prev) => {
        if (nextQuantity <= 0) {
          return {
            ...prev,
            updatedAt: now,
            items: prev.items.filter((item) => item.lineKey !== lineKey),
          };
        }
        const clamped = Math.min(Math.floor(nextQuantity), MAX_QTY_PER_LINE);
        return {
          ...prev,
          updatedAt: now,
          items: prev.items.map((item) =>
            item.lineKey === lineKey ? { ...item, quantity: clamped } : item,
          ),
        };
      });
    },
    [commitEnvelope],
  );

  const incrementItem = useCallback(
    (lineKey: string) => {
      const now = Date.now();
      commitEnvelope((prev) => ({
        ...prev,
        updatedAt: now,
        items: prev.items.map((item) =>
          item.lineKey === lineKey
            ? { ...item, quantity: Math.min(item.quantity + 1, MAX_QTY_PER_LINE) }
            : item,
        ),
      }));
    },
    [commitEnvelope],
  );

  const decrementItem = useCallback(
    (lineKey: string) => {
      const now = Date.now();
      commitEnvelope((prev) => ({
        ...prev,
        updatedAt: now,
        items: prev.items
          .map((item) =>
            item.lineKey === lineKey
              ? { ...item, quantity: item.quantity - 1 }
              : item,
          )
          .filter((item) => item.quantity > 0),
      }));
    },
    [commitEnvelope],
  );

  const removeItem = useCallback(
    (lineKey: string) => {
      const now = Date.now();
      commitEnvelope((prev) => ({
        ...prev,
        updatedAt: now,
        items: prev.items.filter((item) => item.lineKey !== lineKey),
      }));
    },
    [commitEnvelope],
  );

  const clearCart = useCallback(() => {
    const now = Date.now();
    clearGuestCartStorage();
    setEnvelope((prev) => createFreshCartEnvelope(prev.deliveryZone, now));
  }, []);

  const itemCount = useMemo(
    () => envelope.items.reduce((sum, item) => sum + item.quantity, 0),
    [envelope.items],
  );

  const isConceptualMode = useMemo(
    () =>
      envelope.items.length === 0 ||
      envelope.items.some((item) => item.isConceptual || item.unitPriceBDT === null),
    [envelope.items],
  );

  const subtotalBDT = useMemo(() => {
    if (envelope.items.length === 0) return 0;
    if (envelope.items.some((item) => item.unitPriceBDT === null)) {
      return null;
    }
    return envelope.items.reduce(
      (sum, item) => sum + (item.unitPriceBDT ?? 0) * item.quantity,
      0,
    );
  }, [envelope.items]);

  const deliveryChargeBDT = getDeliveryChargeBDT(envelope.deliveryZone);

  // Single Source of Truth pricing shared identically across Cart Drawer, /cart, /checkout, and /api/orders.
  const pricing = useMemo(
    () =>
      calculateCartPricing({
        items: envelope.items,
        itemCount,
        subtotalBdt: subtotalBDT,
        deliveryZone: envelope.deliveryZone,
        baseDeliveryFeeBdt: deliveryChargeBDT,
        isConceptualMode,
        promotionsConfig: {
          freeDeliveryMinQty: siteSettings.operations.freeDeliveryMinQty,
          bundle2DiscountBdt: siteSettings.operations.bundle2DiscountBdt,
          bundle3DiscountBdt: siteSettings.operations.bundle3DiscountBdt,
        },
      }),
    [
      envelope.items,
      itemCount,
      subtotalBDT,
      envelope.deliveryZone,
      deliveryChargeBDT,
      isConceptualMode,
      siteSettings.operations.freeDeliveryMinQty,
      siteSettings.operations.bundle2DiscountBdt,
      siteSettings.operations.bundle3DiscountBdt,
    ],
  );

  const bundleDiscountBDT = pricing.bundleDiscountBdt;
  const effectiveDeliveryChargeBDT = pricing.deliveryFeeBdt;
  const freeDeliveryUnlocked = pricing.freeDeliveryUnlocked;
  const totalBDT = pricing.totalBdt;

  const value = useMemo<CartContextValue>(
    () => ({
      cartId: envelope.cartId,
      createdAt: envelope.createdAt,
      updatedAt: envelope.updatedAt,
      expiresAt: envelope.expiresAt,
      items: envelope.items,
      itemCount,
      deliveryZone: envelope.deliveryZone,
      deliveryChargeBDT,
      bundleDiscountBDT,
      effectiveDeliveryChargeBDT,
      freeDeliveryUnlocked,
      subtotalBDT,
      totalBDT,
      isConceptualMode,
      isHydrated,
      isDrawerOpen,
      expiredNotice,
      openDrawer,
      closeDrawer,
      dismissExpiredNotice,
      setDeliveryZone,
      addItem,
      updateQuantity,
      incrementItem,
      decrementItem,
      removeItem,
      clearCart,
    }),
    [
      envelope,
      itemCount,
      deliveryChargeBDT,
      bundleDiscountBDT,
      effectiveDeliveryChargeBDT,
      freeDeliveryUnlocked,
      subtotalBDT,
      totalBDT,
      isConceptualMode,
      isHydrated,
      isDrawerOpen,
      expiredNotice,
      openDrawer,
      closeDrawer,
      dismissExpiredNotice,
      setDeliveryZone,
      addItem,
      updateQuantity,
      incrementItem,
      decrementItem,
      removeItem,
      clearCart,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart() must be used within a <CartProvider>.");
  }
  return ctx;
}
