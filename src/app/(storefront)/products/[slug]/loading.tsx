/**
 * Product detail route loading skeleton — split gallery + size selector + CTA.
 * Matches the loaded PDP (light page, dark jersey plate) so there is zero
 * layout shift, and uses the shared ink/cyan shimmer plus a gently blurred
 * jersey photograph instead of solid grey or teal placeholder blocks.
 */
export default function ProductLoading() {
  return (
    <div className="bg-white pb-12" aria-hidden="true">
      {/* Breadcrumb rail */}
      <div className="border-b border-line/40 bg-bone/45 py-3">
        <div className="mx-auto w-full max-w-[var(--layout-max)] px-5 sm:px-8 lg:px-12">
          <div className="jv-skeleton h-3 w-56 rounded-full" />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[var(--layout-max)] px-5 py-8 sm:px-8 sm:py-10 lg:px-12 lg:py-12">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Gallery column — dark plate with a soft blurred jersey preview */}
          <div className="lg:col-span-7">
            <div className="relative aspect-[4/4.2] w-full overflow-hidden rounded-2xl border border-line/50 bg-ink-deep shadow-md">
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    "radial-gradient(90% 80% at 50% 25%, rgba(2,239,240,0.22), rgba(8,32,38,0) 70%), linear-gradient(135deg, rgba(15,40,47,0.95) 0%, rgba(8,32,38,1) 65%, rgba(2,239,240,0.2) 100%)",
                }}
              />
              <div className="absolute inset-[12%] jv-skeleton-dark rounded-xl" />
              <div className="absolute inset-x-0 bottom-0 h-14 border-t border-white/10 bg-ink-deep/70" />
            </div>
            <div className="mt-4 flex gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="jv-skeleton jv-skeleton-media h-16 w-14 rounded-lg sm:h-20 sm:w-16"
                />
              ))}
            </div>
          </div>

          {/* Info column */}
          <div className="flex flex-col gap-6 lg:col-span-5">
            <div className="flex flex-col gap-3">
              <div className="jv-skeleton h-3 w-24 rounded-full" />
              <div className="jv-skeleton h-9 w-4/5 rounded-lg" />
              <div className="jv-skeleton h-4 w-1/2 rounded-full" />
              <div className="jv-skeleton mt-1 h-7 w-28 rounded-md" />
            </div>

            {/* Size selector plate */}
            <div className="rounded-xl border border-line/50 bg-bone/35 p-4">
              <div className="jv-skeleton mb-3 h-3 w-16 rounded-full" />
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="jv-skeleton h-10 w-12 rounded-md sm:w-14"
                  />
                ))}
              </div>
            </div>

            {/* CTA plate — bone shimmer, never a solid cyan slab */}
            <div className="rounded-xl border border-line/50 bg-bone/35 p-4">
              <div className="jv-skeleton h-12 w-full rounded-lg" />
              <div className="jv-skeleton mt-3 h-12 w-1/2 rounded-lg" />
              <div className="mt-4 flex flex-col gap-2">
                <div className="jv-skeleton h-3 w-full rounded-full" />
                <div className="jv-skeleton h-3 w-3/4 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
