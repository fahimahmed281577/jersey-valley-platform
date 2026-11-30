/**
 * Root storefront loading skeleton — obsidian with top cyan progress bar.
 * Shown while the home route streams; zero layout shift when hero lands.
 */
export default function RootLoading() {
  return (
    <div className="bg-[#070B0E] min-h-screen text-white">
      <div className="fixed top-0 left-0 right-0 h-[2px] bg-[#06B6D4]/60 z-50">
        <span className="absolute inset-y-0 left-0 h-full bg-[#06B6D4] origin-left scale-x-0 jv-shimmer" />
      </div>
      <div className="container mx-auto px-5 sm:px-8 lg:px-12 pt-32">
        <div className="max-w-3xl">
          <div className="h-20 w-full rounded-full bg-[#101920] mb-6 jv-shimmer" />
          <div className="h-12 w-3/4 rounded-full bg-[#101920] mb-8 jv-shimmer" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="aspect-square rounded-2xl border border-[#16222B]/60 bg-[#0D1318] jv-shimmer"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
