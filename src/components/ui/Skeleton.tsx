import { cn } from "@/lib/cn";

type SkeletonProps = {
  className?: string;
  /**
   * "plate" (default) → bone-tinted ink/cyan sweep surface.
   * "media"           → deeper image-shaped plate.
   * Kept as a thin wrapper so every inline skeleton shares one visual voice
   * (see `.jv-skeleton` / `.jv-skeleton-media` in globals.css).
   */
  tone?: "plate" | "media";
};

export function Skeleton({ className, tone = "plate" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "rounded-md",
        tone === "media" ? "jv-skeleton jv-skeleton-media" : "jv-skeleton",
        className,
      )}
    />
  );
}

export default Skeleton;
