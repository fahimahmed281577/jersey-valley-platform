/**
 * Shop route loading skeleton — obsidian filter pills + 8-card 1:1 jersey grid.
 * Matches the loaded shop layout so there is zero layout shift.
 */
export default function ShopLoading() {
  return (
    <div className="bg-[#070B0E] min-h-screen text-white">
      <div className="container mx-auto px-5 sm:px-8 lg:px-12 py-10">
        <div className="mb-10">
          <div className="flex flex-wrap gap-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-10 px-4 rounded-full bg-[#101920] border border-[#16222B]/50 jv-shimmer"
              />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div
              key={i}
              className="rounded-2xl border border-[#16222B]/60 bg-[#0D1318] overflow-hidden jv-shimmer"
            >
              <div className="aspect-square bg-[#101920]" />
              <div className="p-4">
                <div className="h-4 w-2/3 rounded bg-[#101920] mb-3 jv-shimmer" />
                <div className="h-3 w-full rounded bg-[#101920] mb-2 jv-shimmer" />
                <div className="h-3 w-1/2 rounded bg-[#101920] jv-shimmer" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
