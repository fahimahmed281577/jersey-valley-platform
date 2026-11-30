"use client";

import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { imageBlurProps } from "@/lib/image-blur";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { useCart } from "@/components/cart/CartProvider";
import { STOREFRONT_PRODUCT_SIZES, type ProductSize } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { trackAddToCart } from "@/lib/analytics";
import { formatBDT } from "@/lib/money";
import { buildProductImageAlt } from "@/lib/seo-metadata";
import { JerseyMock } from "@/components/home/JerseyMock";
import {
  fadeUpVariants,
  JV_VIEWPORT,
  staggerContainerVariants,
} from "@/components/motion/motion-config";
import {
  productAvailabilityLabel,
  productMetaLine,
  type CatalogueProduct,
} from "@/types/catalogue";

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      <path d="M12 20.4S4.3 15.7 4.3 10.6A4.3 4.3 0 0 1 12 7.9a4.3 4.3 0 0 1 7.7 2.7c0 5.1-7.7 9.8-7.7 9.8Z" />
    </svg>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <circle cx="9" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
      <path d="M2.5 3.5h2.2l2.1 12.1h10.3l1.9-8.4H5.1" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
    >
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

function ShieldCrestIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 36"
      fill="none"
      className={className}
    >
      <path
        d="M16 2L4 6.5V16.8C4 24.7 9.1 31.6 16 34C22.9 31.6 28 24.7 28 16.8V6.5L16 2Z"
        fill="#0F282F"
        stroke="#02EFF0"
        strokeWidth="2"
      />
      <path
        d="M16 6.5L8 9.5V16.5C8 22.1 11.4 27 16 29C20.6 27 24 22.1 24 16.5V9.5L16 6.5Z"
        fill="#02EFF0"
        fillOpacity="0.18"
      />
      <text
        x="16"
        y="21"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="9"
        fontWeight="700"
        fontFamily="var(--font-display)"
      >
        JV
      </text>
    </svg>
  );
}

export type ProductTileProps = {
  product: CatalogueProduct;
  /**
   * "featured" renders a full-width cyan ADD TO CART button below the sizes.
   * "quick" (New Arrivals) renders a prominent cyan quick-cart button alongside sizes.
   * "shop" renders a responsive card optimized for the Shop Page's 2-column mobile
   * (380px/390px) and 3-column desktop grid without text truncation or horizontal overflow.
   */
  variant?: "featured" | "quick" | "shop";
};

/**
 * Catalogue product card shared across the Homepage, Shop Page, and Related Products.
 * Links directly to `/products/[slug]` while keeping interactive size selection,
 * wishlist toggling, and Quick Add to Cart feedback.
 */
export function ProductTile({ product, variant = "featured" }: ProductTileProps) {
  const { addItem } = useCart();
  const [size, setSize] = useState<ProductSize | null>(null);
  const [wished, setWished] = useState(false);
  const [inCart, setInCart] = useState(false);
  const [message, setMessage] = useState("");
  // Quick-size strip (desktop hover/focus-within): "Added" flash feedback.
  const [quickAddedSize, setQuickAddedSize] = useState<ProductSize | null>(null);
  const quickFlashTimerRef = useRef<number | null>(null);
  const statusId = useId();
  const productHref = `/products/${product.slug}`;
  const isShop = variant === "shop";
  const isSoldOut = product.sizes.length === 0;

  useEffect(() => {
    return () => {
      if (quickFlashTimerRef.current !== null) {
        window.clearTimeout(quickFlashTimerRef.current);
      }
    };
  }, []);

  /** One-tap add from the card image — same cart + Meta Pixel path as the CTA. */
  function handleQuickSizeAdd(next: ProductSize) {
    if (isSoldOut || !product.sizes.includes(next)) return;
    addItem({
      product,
      size: next,
      quantity: 1,
      unitPriceBDT: product.priceBDT,
      openCartDrawer: false,
    });
    trackAddToCart({
      contentId: product.id,
      contentName: product.name,
      value: product.priceBDT,
      numItems: 1,
      isDemoMode: product.isDemoLocal === true,
    });
    setSize(next);
    setInCart(true);
    setMessage(`Added Size ${next} to your persistent cart.`);
    setQuickAddedSize(next);
    if (quickFlashTimerRef.current !== null) {
      window.clearTimeout(quickFlashTimerRef.current);
    }
    quickFlashTimerRef.current = window.setTimeout(
      () => setQuickAddedSize(null),
      1400,
    );
  }

  /**
   * Sizes rendered in the quick-add strip: every real variant of this jersey is
   * listed. Sizes with zero stock stay visible but disabled with a strikethrough
   * (never silently hidden, so customers see the size exists but is sold out).
   */
  const quickSizeOptions = STOREFRONT_PRODUCT_SIZES.filter(
    (option) =>
      product.sizes.includes(option) || product.soldOutSizes.includes(option),
  );
  const displaySizes = product.sizes.filter((option) =>
    (STOREFRONT_PRODUCT_SIZES as readonly string[]).includes(option),
  );

  function handleSize(next: ProductSize) {
    setSize(next);
    setInCart(false);
    setMessage("");
  }

  function handleAdd() {
    if (isSoldOut) {
      setMessage("This jersey is currently sold out.");
      return;
    }
    if (!size) {
      setMessage("Select a size above first.");
      return;
    }
    addItem({
      product,
      size,
      quantity: 1,
      unitPriceBDT: product.priceBDT,
      openCartDrawer: false,
    });
    trackAddToCart({
      contentId: product.id,
      contentName: product.name,
      value: product.priceBDT,
      numItems: 1,
      isDemoMode: product.isDemoLocal === true,
    });
    setInCart(true);
    setMessage(`Added Size ${size} to your persistent cart.`);
  }

  return (
    <article className="jv-card group flex h-full flex-col overflow-hidden rounded-2xl border border-line/50 bg-white shadow-sm">
      {/* Dark Storm Green studio image stage */}
      <div
        className={cn(
          "relative w-full shrink-0 overflow-hidden bg-ink-deep",
          isShop ? "aspect-[4/4.2] sm:aspect-[4/3.8]" : "aspect-[4/3.8]",
        )}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(90% 80% at 50% 25%, rgba(2,239,240,0.24), rgba(8,32,38,0) 70%), linear-gradient(135deg, rgba(15,40,47,0.95) 0%, rgba(8,32,38,1) 65%, rgba(2,239,240,0.22) 100%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -bottom-10 h-44 w-44 rotate-45 border-t-[16px] border-cyan/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-3 -left-2 opacity-15"
        >
          <ShieldCrestIcon className="h-24 w-24" />
        </div>

        {/* Clickable product image link */}
        <Link
          href={productHref}
          aria-label={`View details for ${product.name}`}
          className={cn(
            "jv-card__media absolute inset-0 block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan",
            !(typeof product.imageUrl === "string" && product.imageUrl.trim().length > 0) &&
              "p-[9%]",
          )}
        >
          {typeof product.imageUrl === "string" && product.imageUrl.trim().length > 0 ? (
            <div className="relative h-full w-full">
              <Image
                src={product.imageUrl.trim()}
                alt={buildProductImageAlt(product)}
                fill
                sizes={
                  isShop
                    ? "(max-width: 640px) 50vw, 25vw"
                    : "(max-width: 1024px) 50vw, 25vw"
                }
                className="jv-img-reveal object-cover object-center transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]"
                {...imageBlurProps(product.imageUrl, "dark")}
              />
            </div>
          ) : (
            <JerseyMock
              uid={product.id}
              colourway={product.colourway}
              className="drop-shadow-[0_16px_28px_rgba(0,0,0,0.55)]"
            />
          )}
        </Link>

        {/* Top-left cyan badge */}
        <span
          className={cn(
            "pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-cyan font-bold uppercase tracking-[0.06em] text-storm shadow-sm sm:left-3.5 sm:top-3.5",
            isShop
              ? "px-2 py-0.5 text-[11px] sm:px-3 sm:py-1 sm:text-xs"
              : "px-3 py-1 text-xs",
          )}
        >
          {product.badge}
        </span>

        {/* Top-right touch-friendly wishlist icon button */}
        <button
          type="button"
          onClick={() => setWished((value) => !value)}
          aria-pressed={wished}
          aria-label={`${wished ? "Remove" : "Add"} ${product.name} ${wished ? "from" : "to"} wishlist`}
          className={cn(
            "jv-press absolute right-2.5 top-2.5 z-10 inline-flex items-center justify-center rounded-full border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan sm:right-3 sm:top-3",
            isShop ? "h-9 w-9 sm:h-10 sm:w-10" : "h-10 w-10",
            wished
              ? "border-cyan bg-cyan text-storm"
              : "border-white/20 bg-ink-deep/75 text-white hover:bg-white/20",
          )}
        >
          <HeartIcon filled={wished} />
        </button>
        {/* Specular cyan sheen sweep on hover (CSS-gated to fine pointers). */}
        <span aria-hidden="true" className="jv-card-sheen" />

        {/* Desktop quick-size add strip (md+ hover / focus-within) */}
        {quickSizeOptions.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 hidden md:block">
            <div className="pointer-events-auto translate-y-[calc(100%-1px)] border-t border-white/15 bg-[#061419]/78 px-2 pb-2 pt-1.5 backdrop-blur-md transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-y-0 group-focus-within:translate-y-0 motion-reduce:translate-y-0 motion-reduce:transition-none">
              <div className="flex items-center justify-between gap-1 px-0.5">
                <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-white/65">
                  Quick add
                </span>
                <AnimatePresence mode="wait" initial={false}>
                  {quickAddedSize ? (
                    <motion.span
                      key={quickAddedSize}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-cyan"
                    >
                      <CheckIcon className="h-3 w-3" />
                      Added {quickAddedSize}
                    </motion.span>
                  ) : null}
                </AnimatePresence>
              </div>
              <div
                role="group"
                aria-label={`Quick add a size of ${product.name}`}
                className="mt-1 flex gap-1"
              >
                {quickSizeOptions.map((option) => {
                  const available = product.sizes.includes(option);
                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={!available}
                      aria-disabled={!available}
                      aria-label={
                        available
                          ? `Quick add ${product.name} in size ${option}`
                          : `${product.name} size ${option} is out of stock`
                      }
                      onClick={() => handleQuickSizeAdd(option)}
                      className={cn(
                        "jv-press inline-flex h-7 flex-1 items-center justify-center rounded-md border text-[11px] font-bold tracking-wide transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan",
                        available
                          ? "border-white/25 bg-white/10 text-white hover:border-cyan hover:bg-cyan hover:text-storm"
                          : "cursor-not-allowed border-white/10 bg-white/[0.04] text-white/35 line-through",
                      )}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* White card body with consistent vertical rhythm */}
      <div
        className={cn(
          "flex flex-1 flex-col justify-between",
          isShop ? "p-3 sm:p-5" : "p-5",
        )}
      >
        <div>
          {/* Crest + Product Name + Club/Country & Season */}
          <div className="flex items-start gap-2.5 sm:gap-3">
            <ShieldCrestIcon
              className={cn(
                "mt-0.5 shrink-0",
                isShop ? "hidden h-9 w-8 sm:block sm:h-10 sm:w-9" : "h-10 w-9",
              )}
            />
            <div className="min-w-0 flex-1">
              <h3
                className={cn(
                  "font-sans font-bold leading-snug text-ink",
                  isShop ? "text-sm sm:text-[1.125rem]" : "text-[1.125rem]",
                )}
              >
                <Link
                  href={productHref}
                  className="transition-colors hover:text-accent-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
                >
                  {product.name}
                </Link>
              </h3>
              <p className="mt-1 text-xs font-medium leading-normal text-muted">
                {productMetaLine(product)}
              </p>
            </div>
          </div>

          {/* Live price & availability */}
          <div
            className={cn(
              "mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-bone pt-3 sm:mt-4 sm:gap-2 sm:pt-3.5",
            )}
          >
            <p
              className={cn(
                "font-sans font-extrabold leading-none tracking-tight text-ink tabular-nums",
                isShop ? "text-base sm:text-[1.35rem]" : "text-[1.35rem]",
              )}
            >
              {formatBDT(product.priceBDT)}
            </p>
            <span
              className={cn(
                "rounded-md border border-line/40 bg-bone font-bold uppercase tracking-[0.05em] text-ink-soft",
                isShop
                  ? "px-1.5 py-0.5 text-[11px] sm:px-2.5 sm:py-1"
                  : "px-2.5 py-1 text-[11px]",
              )}
            >
              {productAvailabilityLabel(product)}
            </span>
          </div>
        </div>

        {/* Bottom controls: Size selector & CTA pinned consistently to bottom of card */}
        <div className="mt-3.5 pt-1 sm:mt-4">
          {variant === "featured" || variant === "shop" ? (
            <>
              <div className="flex flex-col gap-1.5 sm:gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-soft sm:text-xs">
                    {isSoldOut ? "Sold out" : "Sizes:"}
                  </span>
                  {size ? (
                    <span className="text-[11px] font-bold text-accent-text sm:text-xs">
                      {size}
                    </span>
                  ) : null}
                </div>
                <div
                  role="group"
                  aria-label={`Available sizes for ${product.name}`}
                  className={cn(
                    "grid gap-1 sm:gap-1.5",
                    isShop ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-5",
                  )}
                >
                  {displaySizes.map((option) => {
                    const selected = size === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => handleSize(option)}
                        aria-pressed={selected}
                        className={cn(
                          "jv-press inline-flex items-center justify-center rounded-md border text-[11px] font-bold tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text sm:text-xs",
                          isShop ? "h-8 sm:h-9" : "h-9",
                          selected
                            ? "border-storm bg-storm text-white shadow-xs ring-1 ring-cyan/40"
                            : "border-line-strong/60 bg-bone/50 text-ink hover:border-storm hover:bg-bone",
                        )}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleAdd}
                disabled={isSoldOut}
                className={cn(
                  "jv-press mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 font-bold uppercase tracking-[0.06em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 sm:mt-4 sm:gap-2 sm:px-4 sm:tracking-[0.08em]",
                  isShop ? "h-10 text-xs sm:h-11 sm:text-sm" : "h-11 text-sm",
                  isSoldOut
                    ? "cursor-not-allowed bg-bone text-muted"
                    : inCart
                      ? "bg-storm text-white"
                      : "bg-cyan text-storm hover:brightness-95",
                )}
              >
                {/* Slide-up icon + label feedback whenever the state flips. */}
                <motion.span
                  key={isSoldOut ? "soldout" : inCart ? "added" : "add"}
                  className="inline-flex items-center justify-center gap-1.5 sm:gap-2"
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                >
                  {isSoldOut ? null : inCart ? (
                    <CheckIcon className="h-4 w-4 shrink-0" />
                  ) : (
                    <CartIcon className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {isSoldOut
                      ? "SOLD OUT"
                      : inCart
                        ? "ADDED"
                        : isShop
                          ? "QUICK ADD"
                          : "ADD TO CART"}
                  </span>
                </motion.span>
              </button>
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-soft">
                  {isSoldOut ? "Sold out" : "Sizes:"}
                </span>
                {size ? (
                  <span className="text-xs font-bold text-accent-text">
                    Selected: {size}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label={`Available sizes for ${product.name}`}
                  className="grid flex-1 grid-cols-5 gap-1"
                >
                  {displaySizes.map((option) => {
                    const selected = size === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => handleSize(option)}
                        aria-pressed={selected}
                        className={cn(
                          "jv-press inline-flex h-9 items-center justify-center rounded-md border text-xs font-bold tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                          selected
                            ? "border-storm bg-storm text-white shadow-xs ring-1 ring-cyan/40"
                            : "border-line-strong/60 bg-bone/50 text-ink hover:border-storm hover:bg-bone",
                        )}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleAdd}
                  disabled={isSoldOut}
                  aria-label={
                    isSoldOut
                      ? `${product.name} is sold out`
                      : `Quick add ${product.name} to cart`
                  }
                  className={cn(
                    "jv-press inline-flex h-9 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text",
                    isSoldOut
                      ? "cursor-not-allowed bg-bone text-muted"
                      : inCart
                        ? "bg-storm text-white"
                        : "bg-cyan text-storm hover:brightness-95",
                  )}
                >
                  {isSoldOut ? null : inCart ? (
                    <CheckIcon className="h-4 w-4" />
                  ) : (
                    <CartIcon className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {message ? (
            <p
              id={statusId}
              aria-live="polite"
              className="jv-feedback-enter mt-2 text-[11px] font-medium leading-snug text-accent-text sm:text-xs"
            >
              {message}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({
  products,
  variant = "featured",
  className,
  staggerReveal = false,
}: {
  products: readonly CatalogueProduct[];
  variant?: "featured" | "quick" | "shop";
  className?: string;
  /**
   * Enables the staggered framer-motion entrance (tiles fade up in sequence
   * the first time the grid enters the viewport; `once`, amount 0.18).
   */
  staggerReveal?: boolean;
}) {
  const gridClass = cn(
    variant === "shop"
      ? "grid grid-cols-2 gap-3.5 sm:gap-6 xl:grid-cols-3"
      : "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4",
    className,
  );

  if (!staggerReveal) {
    return (
      <div className={gridClass}>
        {products.map((product) => (
          <ProductTile key={product.id} product={product} variant={variant} />
        ))}
      </div>
    );
  }

  return (
    <motion.div
      className={gridClass}
      initial="hidden"
      whileInView="visible"
      viewport={JV_VIEWPORT}
      variants={staggerContainerVariants(variant === "shop" ? 0.04 : 0.06)}
    >
      {products.map((product) => (
        <motion.div key={product.id} className="h-full" variants={fadeUpVariants}>
          <ProductTile product={product} variant={variant} />
        </motion.div>
      ))}
    </motion.div>
  );
}

export default ProductTile;
