import { cn } from "@/lib/cn";

/**
 * Pulsing shimmer skeleton for the homepage catalogue grids, shown by
 * `<Suspense>` while the async server sections await the live Supabase
 * catalogue. Pure CSS (`jv-shimmer` sweep in globals.css) — GPU-friendly
 * background animation, no client JS, honours reduced-motion via media query.
 * Mirrors the real ProductGrid layout so the swap causes no layout jump.
 */
export function ProductGridSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4",
        className,
      )}
    >
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          className="overflow-hidden rounded-2xl border border-line/50 bg-white shadow-sm"
        >
          <div className="jv-shimmer aspect-[4/3.8] w-full bg-bone" />
          <div className="flex flex-col gap-3 p-5">
            <div className="jv-shimmer h-4 w-3/4 rounded-md bg-bone" />
            <div className="jv-shimmer h-3 w-1/2 rounded-md bg-bone" />
            <div className="mt-1 flex items-center justify-between">
              <div className="jv-shimmer h-6 w-24 rounded-md bg-bone" />
              <div className="jv-shimmer h-6 w-14 rounded-md bg-bone" />
            </div>
            <div className="jv-shimmer mt-2 h-11 w-full rounded-lg bg-bone" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default ProductGridSkeleton;
