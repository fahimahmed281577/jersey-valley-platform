/**
 * Product detail route loading skeleton — split gallery + size selector + CTA.
 * Matches the loaded PDP layout so there is zero layout shift.
 */
export default function ProductLoading() {
  return (
    <div className="bg-[#070B0E] min-h-screen text-white">
      <div className="container mx-auto px-5 sm:px-8 lg:px-12 py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Gallery column */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[#16222B]/60 bg-[#0D1318] overflow-hidden jv-shimmer aspect-[4/5]">
              <div className="h-full w-full bg-[#101920]" />
            </div>
            <div className="mt-4 flex gap-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl border border-[#16222B]/50 bg-[#101920] jv-shimmer"
                />
              ))}
            </div>
          </div>

          {/* Info column */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="jv-shimmer">
              <div className="h-10 w-1/3 rounded bg-[#101920] mb-3" />
              <div className="h-6 w-full rounded bg-[#101920] mb-2" />
              <div className="h-4 w-1/2 rounded bg-[#101920]" />
            </div>

            {/* Size selector skeleton */}
            <div className="rounded-xl border border-[#16222B]/50 bg-[#0D1318] p-4 jv-shimmer">
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
              <div className="h-8 w-16 rounded-md border border-[#16222B]/60 bg-[#101920]" />
            </div>

            {/* CTA skeleton */}
            <div className="rounded-xl border border-[#16222B]/50 bg-[#0D1318] p-4 jv-shimmer">
              <div className="h-12 w-full rounded-lg bg-[#06B6D4]/20" />
              <div className="mt-4 h-12 w-1/2 rounded-lg bg-[#06B6D4]/20" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
