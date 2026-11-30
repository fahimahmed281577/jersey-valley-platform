"use client";

import Image from "next/image";
import type { ProductSize } from "@/lib/brand";
import { formatBDT } from "@/lib/money";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/Button";
import { imageBlurProps } from "@/lib/image-blur";

export type ProductCardProps = {
  name: string;
  club: string;
  season: string;
  price: number;
  sizes: readonly ProductSize[];
  imageSrc?: string;
  imageAlt?: string;
  badge?: string;
  onQuickAdd?: () => void;
};

export function ProductCard({
  name,
  club,
  season,
  price,
  sizes,
  imageSrc,
  imageAlt,
  badge,
  onQuickAdd,
}: ProductCardProps) {
  const ratio = "aspect-[4/5]";

  return (
    <article className="jv-card group relative flex flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
      <div className={cn("relative w-full overflow-hidden bg-bone", ratio)}>
        {imageSrc ? (
          <Image
            src={imageSrc}
            alt={imageAlt ?? name}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className="jv-card__media object-cover"
            {...imageBlurProps(imageSrc, "light")}
          />
        ) : (
          <div className="absolute inset-0" aria-hidden="true" />
        )}
        {badge ? (
          <span className="absolute left-3 top-3 rounded-full bg-storm px-3 py-1 text-2xs font-medium uppercase tracking-wide text-white">
            {badge}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-xl leading-tight text-ink transition-colors duration-200 group-hover:text-accent-text">
            {name}
          </h3>
          <p className="text-sm text-muted">
            {club} · {season}
          </p>
        </div>
        <p className="font-semibold text-lg text-ink">{formatBDT(price)}</p>
        <div className="mt-auto flex flex-wrap gap-2">
          {sizes.map((size) => (
            <span
              key={size}
              className="inline-flex h-8 items-center justify-center rounded-full border border-line-strong px-3 text-xs font-medium text-ink transition-colors duration-200"
            >
              {size}
            </span>
          ))}
        </div>
        {onQuickAdd ? (
          <Button
            variant="secondary"
            size="sm"
            className="jv-press w-full"
            onClick={onQuickAdd}
          >
            Quick Add
          </Button>
        ) : null}
      </div>
    </article>
  );
}

export default ProductCard;