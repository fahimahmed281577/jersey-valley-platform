import Image from "next/image";
import { cn } from "@/lib/cn";
import type { DemoCatalogueProduct } from "@/lib/demo-catalogue";
import { imageBlurProps } from "@/lib/image-blur";

export type DemoProductTileProps = {
  product: DemoCatalogueProduct;
  variant?: "featured" | "quick" | "shop";
};

/**
 * Read-only demo preview card matching the approved Jersey Valley product card
 * visual system and `.jv-card` hover/touch motion.
 * - Strictly non-purchasable (no cart, checkout, price, stock, or `/products/[slug]` link).
 * - Preserves existing aspect ratios, brand colours, and responsive layout.
 */
export function DemoProductTile({
  product,
  variant = "featured",
}: DemoProductTileProps) {
  const isShop = variant === "shop";

  return (
    <article
      data-demo-product="true"
      className="jv-card group flex h-full flex-col overflow-hidden rounded-2xl border border-line/50 bg-white shadow-sm"
    >
      {/* Clean studio image stage preserving natural jersey proportions */}
      <div
        className={cn(
          "relative w-full shrink-0 overflow-hidden border-b border-line/30 bg-white",
          isShop ? "aspect-[4/4.2] sm:aspect-[4/3.8]" : "aspect-[4/3.8]",
        )}
      >
        <div className="jv-card__media absolute inset-0 p-[7%]">
          <div className="relative h-full w-full">
            <Image
              src={product.imageSrc}
              alt={product.imageAlt}
              fill
              sizes={
                isShop
                  ? "(max-width: 640px) 50vw, (max-width: 1280px) 33vw, 25vw"
                  : "(max-width: 1024px) 50vw, 25vw"
              }
              className="jv-img-reveal object-contain"
              {...imageBlurProps(product.imageSrc, "dark")}
            />
          </div>
        </div>

        {/* Top-left Demo Preview badge */}
        <span
          className={cn(
            "pointer-events-none absolute left-2.5 top-2.5 z-10 rounded-md bg-storm font-bold uppercase tracking-[0.06em] text-cyan shadow-xs sm:left-3.5 sm:top-3.5",
            isShop
              ? "px-2 py-0.5 text-[10px] sm:px-2.5 sm:py-1 sm:text-[11px]"
              : "px-2.5 py-1 text-[11px]",
          )}
        >
          {product.badge}
        </span>
      </div>

      {/* Card body */}
      <div
        className={cn(
          "flex flex-1 flex-col justify-between",
          isShop ? "p-3 sm:p-5" : "p-5",
        )}
      >
        <div>
          <h3
            className={cn(
              "font-sans font-bold leading-snug text-ink",
              isShop ? "text-sm sm:text-[1.125rem]" : "text-[1.125rem]",
            )}
          >
            {product.name}
          </h3>
          <p className="mt-1 text-xs font-medium leading-normal text-muted">
            {product.club} · {product.categoryLabel}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-bone pt-3 sm:mt-4 sm:gap-2 sm:pt-3.5">
            <p
              className={cn(
                "font-sans font-extrabold leading-none tracking-tight text-ink-soft",
                isShop ? "text-sm sm:text-base" : "text-base",
              )}
            >
              {product.priceLabel}
            </p>
            <span
              className={cn(
                "rounded-md border border-line/40 bg-bone font-bold uppercase tracking-[0.05em] text-muted",
                isShop
                  ? "px-1.5 py-0.5 text-[10px] sm:px-2 sm:py-1 sm:text-[11px]"
                  : "px-2 py-1 text-[11px]",
              )}
            >
              {product.availabilityLabel}
            </span>
          </div>
        </div>

        {/* Non-purchasable disabled preview indicator */}
        <div className="mt-3.5 pt-1 sm:mt-4">
          <button
            type="button"
            disabled
            aria-disabled="true"
            className={cn(
              "inline-flex w-full cursor-not-allowed items-center justify-center rounded-lg border border-line/40 bg-bone px-2.5 font-bold uppercase tracking-[0.06em] text-muted sm:px-4 sm:tracking-[0.08em]",
              isShop ? "h-10 text-[11px] sm:h-11 sm:text-xs" : "h-11 text-xs",
            )}
          >
            DEMO PREVIEW ONLY
          </button>
        </div>
      </div>
    </article>
  );
}

export function DemoProductGrid({
  products,
  variant = "featured",
  className,
}: {
  products: readonly DemoCatalogueProduct[];
  variant?: "featured" | "quick" | "shop";
  className?: string;
}) {
  return (
    <div
      className={cn(
        variant === "shop"
          ? "grid grid-cols-2 gap-3.5 sm:gap-6 xl:grid-cols-3"
          : "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {products.map((product) => (
        <DemoProductTile
          key={product.id}
          product={product}
          variant={variant}
        />
      ))}
    </div>
  );
}

export default DemoProductTile;
