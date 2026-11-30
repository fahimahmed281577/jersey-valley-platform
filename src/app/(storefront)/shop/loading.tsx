/**
 * Shop route loading skeleton — obsidian editorial banner + bone filter rail +
 * 8-card jersey grid. Uses the shared `.jv-skeleton` ink/cyan shimmer so the
 * loading state reads as editorial rather than raw grey placeholder boxes.
 */
export default function ShopLoading() {
  return (
    <div className="bg-white pb-14" aria-hidden="true">
      {/* Dark Storm Green banner approximation */}
      <section className="relative isolate overflow-hidden bg-ink-deep py-12 sm:py-16 lg:py-20">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(70% 80% at 78% 30%, rgba(2,239,240,0.18) 0%, rgba(15,40,47,0.86) 55%, rgba(8,32,38,1) 100%)",
          }}
        />
        <div className="relative mx-auto w-full max-w-[var(--layout-max)] px-5 sm:px-8 lg:px-12">
          <div className="jv-skeleton-dark mb-4 h-1.5 w-14 rounded-full" />
          <div className="jv-skeleton-dark h-12 w-72 rounded-lg sm:h-14 sm:w-96" />
          <div className="jv-skeleton-dark mt-4 h-4 w-full max-w-2xl rounded-full" />
          <div className="jv-skeleton-dark mt-2 h-3 w-64 rounded-full" />
          <div className="mt-8 flex flex-wrap gap-2 sm:gap-3">
            {[0, 1, 2, 3, 4].map((index) => (
              <div
                key={index}
                className="jv-skeleton-dark h-11 w-24 rounded-lg sm:w-28"
              />
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[var(--layout-max)] px-5 pt-8 sm:px-8 sm:pt-10 lg:px-12 lg:pt-12">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Filter rail */}
          <div className="hidden rounded-2xl border border-line/50 bg-bone/35 p-6 lg:col-span-3 lg:block">
            <div className="mb-5 flex items-center justify-between border-b border-line/40 pb-4">
              <div className="jv-skeleton h-5 w-24 rounded-md" />
              <div className="jv-skeleton h-5 w-6 rounded-full" />
            </div>
            <div className="flex flex-col gap-5">
              {[0, 1, 2, 3].map((group) => (
                <div key={group} className="flex flex-col gap-2.5">
                  <div className="jv-skeleton h-3 w-20 rounded-full" />
                  <div className="jv-skeleton h-3.5 w-full rounded-full" />
                  <div className="jv-skeleton h-3.5 w-4/5 rounded-full" />
                  <div className="jv-skeleton h-3.5 w-3/5 rounded-full" />
                </div>
              ))}
            </div>
          </div>

          {/* Product grid */}
          <div className="lg:col-span-9">
            <div className="mb-5 flex items-center justify-between">
              <div className="jv-skeleton h-3.5 w-40 rounded-full" />
              <div className="jv-skeleton h-9 w-32 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 xl:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
                <div
                  key={index}
                  className="overflow-hidden rounded-2xl border border-line/40 bg-white shadow-sm"
                >
                  <div className="jv-skeleton jv-skeleton-media aspect-[4/4.2] w-full" />
                  <div className="flex flex-col gap-2.5 p-3 sm:p-5">
                    <div className="jv-skeleton h-3.5 w-4/5 rounded-md" />
                    <div className="jv-skeleton h-3 w-1/2 rounded-md" />
                    <div className="jv-skeleton mt-1 h-5 w-20 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
