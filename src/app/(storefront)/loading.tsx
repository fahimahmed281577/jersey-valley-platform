import Image from "next/image";
import { imageBlurProps } from "@/lib/image-blur";

/**
 * Root storefront loading skeleton.
 * ---------------------------------------------------------------------------
 * Editorial not raw: the hero is approximated with a softly blurred photograph
 * under an ink/cyan shimmer wash (never a solid teal slab), and the catalogue
 * band uses bone-tinted plates so the swap to real content causes no layout
 * shift and feels finished rather than unfinished.
 */
export default function RootLoading() {
  return (
    <div className="bg-white">
      {/* Cinematic hero approximation */}
      <section
        aria-hidden="true"
        className="relative isolate overflow-hidden bg-ink-deep"
      >
        <Image
          src="/images/hero-player.jpg"
          alt=""
          fill
          priority
          sizes="100vw"
          className="scale-105 object-cover object-[70%_top] opacity-45 blur-md"
          {...imageBlurProps("/images/hero-player.jpg", "dark")}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(75% 85% at 74% 38%, rgba(2,239,240,0.18) 0%, rgba(15,40,47,0.9) 50%, rgba(8,32,38,1) 84%)",
          }}
        />
        <div className="relative mx-auto w-full max-w-[var(--layout-max)] px-5 pb-16 pt-14 sm:px-8 sm:pb-20 sm:pt-16 lg:px-12 lg:pb-24 lg:pt-20">
          <div className="jv-skeleton-dark h-1.5 w-16 rounded-full sm:w-20" />
          <div className="mt-6 flex flex-col gap-3">
            <div className="jv-skeleton-dark h-12 w-[86%] rounded-lg sm:h-16 sm:w-[70%] lg:h-20" />
            <div className="jv-skeleton-dark h-12 w-[62%] rounded-lg sm:h-16 sm:w-[48%] lg:h-20" />
          </div>
          <div className="mt-6 flex flex-col gap-2.5">
            <div className="jv-skeleton-dark h-4 w-[72%] max-w-md rounded-full" />
            <div className="jv-skeleton-dark h-3.5 w-[56%] max-w-sm rounded-full" />
          </div>
          <div className="mt-8 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:gap-4">
            <div className="jv-skeleton-dark h-13 w-full rounded-lg sm:w-52" />
            <div className="jv-skeleton-dark h-13 w-full rounded-lg sm:w-60" />
          </div>
        </div>
      </section>

      {/* Catalogue band approximation */}
      <section className="border-t border-line/30 py-14 sm:py-16 lg:py-20">
        <div className="mx-auto w-full max-w-[var(--layout-max)] px-5 sm:px-8 lg:px-12">
          <div className="flex flex-col items-center gap-3">
            <div className="jv-skeleton h-3 w-28 rounded-full" />
            <div className="jv-skeleton h-9 w-64 rounded-lg sm:h-10 sm:w-80" />
            <div className="jv-skeleton h-3.5 w-56 rounded-full sm:w-72" />
          </div>
          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="overflow-hidden rounded-2xl border border-line/40 bg-white shadow-sm"
              >
                <div className="jv-skeleton jv-skeleton-media aspect-[4/3.8] w-full" />
                <div className="flex flex-col gap-3 p-5">
                  <div className="jv-skeleton h-4 w-3/4 rounded-md" />
                  <div className="jv-skeleton h-3 w-1/2 rounded-md" />
                  <div className="jv-skeleton mt-1 h-6 w-24 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
