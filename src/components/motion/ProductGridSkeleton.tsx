import { cn } from "@/lib/cn";

/**
 * Editorial shimmer skeleton for the homepage catalogue grids, shown by
 * `<Suspense>` while the async server sections await the live Supabase
 * catalogue. Pure CSS (`.jv-skeleton` ink/cyan sweep in globals.css) —
 * GPU-friendly background animation, no client JS, honours reduced-motion via
 * media query. Mirrors the real ProductGrid layout so the swap causes no jump.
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
          className="overflow-hidden rounded-2xl border border-line/40 bg-white shadow-sm"
        >
          <div className="jv-skeleton jv-skeleton-media aspect-[4/3.8] w-full" />
          <div className="flex flex-col gap-3 p-5">
            <div className="jv-skeleton h-4 w-3/4 rounded-md" />
            <div className="jv-skeleton h-3 w-1/2 rounded-md" />
            <div className="mt-1 flex items-center justify-between">
              <div className="jv-skeleton h-6 w-24 rounded-md" />
              <div className="jv-skeleton h-6 w-14 rounded-md" />
            </div>
            <div className="jv-skeleton mt-2 h-11 w-full rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default ProductGridSkeleton;
