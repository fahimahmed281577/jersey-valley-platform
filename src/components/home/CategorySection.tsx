import Image from "next/image";
import Link from "next/link";
import { CATEGORY_CONCEPTS } from "@/lib/concepts";
import { cn } from "@/lib/cn";
import { imageBlurProps } from "@/lib/image-blur";
import { Container } from "@/components/ui/Container";
import { SectionHeading } from "@/components/home/SectionHeading";
import { StaggerGroup, StaggerItem } from "@/components/motion/StaggerGroup";

function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * SECTION 02 — SHOP BY CATEGORY
 * ---------------------------------------------------------------------------
 * Three category cards on a white-background editorial layout:
 * 1. CLUB JERSEYS
 * 2. NATIONAL TEAM JERSEYS
 * 3. RETRO JERSEYS
 */
export function CategorySection() {
  return (
    <section
      id="shop-by-category"
      aria-labelledby="category-heading"
      className="relative scroll-mt-20 bg-white pt-12 pb-14 sm:pt-14 sm:pb-16 lg:pt-16 lg:pb-20 content-visibility-auto"
    >
      {/* Seam accent: a 2px cyan rule that ties the dark hero plate to the white
          section. It dims to 30% at both edges rather than fading to nothing, so
          the line reads as a deliberate full-width divider. Pure decoration —
          aria-hidden, no extra layout height. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(2,239,240,0.30) 0%, rgba(2,239,240,0.95) 22%, rgba(2,239,240,0.95) 78%, rgba(2,239,240,0.30) 100%)",
        }}
      />
      <Container>
        <SectionHeading
          headingId="category-heading"
          align="center"
          scale="secondary"
          eyebrow="SHOP BY CATEGORY"
          title="EXPLORE OUR"
          accentTitle="JERSEY COLLECTIONS"
          description="Explore club football jerseys, national team jerseys, and retro football jerseys — ready for home delivery across Bangladesh."
        />

        <StaggerGroup className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" stagger={0.07}>
          {CATEGORY_CONCEPTS.map((category, i) => {
            const isLast = i === CATEGORY_CONCEPTS.length - 1;
            return (
              <StaggerItem
                key={category.id}
                className={cn(
                  "h-full",
                  isLast && "sm:col-span-2 lg:col-span-1",
                )}
              >
                <Link
                  href={category.href}
                  className="group relative flex h-full min-h-[300px] overflow-hidden rounded-2xl border border-line/40 bg-ink-deep text-white shadow-sm transition-transform duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2 sm:min-h-[320px]"
                >
                  {/* Right-side hanging jersey photograph (zooms to 1.07 on hover) */}
                  <div className="pointer-events-none absolute inset-y-0 right-0 w-[56%] sm:w-[58%]">
                    <Image
                      src={category.imageSrc}
                      alt={`${category.title} collection at Jersey Valley Bangladesh`}
                      fill
                      sizes="(max-width: 640px) 58vw, (max-width: 1024px) 45vw, 280px"
                      className="jv-img-reveal object-cover object-right transition-transform duration-500 ease-out group-hover:scale-[1.07]"
                      {...imageBlurProps(category.imageSrc, "dark")}
                    />
                    {/* Smooth directional gradient into Storm Green card plate (brightens on hover) */}
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-ink-deep via-ink-deep/80 to-transparent transition-[filter] duration-500 ease-out group-hover:brightness-110"
                    />
                  </div>

                {/* Subtle cyan stadium highlight on top-left */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-10 -top-10 h-44 w-44 rounded-full blur-2xl"
                  style={{
                    background:
                      "radial-gradient(circle, rgba(2,239,240,0.18) 0%, rgba(15,40,47,0) 70%)",
                  }}
                />

                {/* Left-side editorial typography and CTA */}
                <div className="relative z-10 flex w-[66%] flex-col justify-between p-5 sm:w-[62%] sm:p-7">
                  <div>
                    <span className="font-display text-xs uppercase tracking-[0.18em] text-cyan">
                      {category.index}
                    </span>
                    <h3 className="jv-heading-card mt-2 text-[clamp(1.55rem,2.4vw,2rem)] text-white">
                      {category.title}
                    </h3>
                    <span
                      aria-hidden="true"
                      className="mt-3 block h-0.5 w-8 rounded-full bg-cyan"
                    />
                    <p className="mt-3 text-xs leading-relaxed text-white/85 sm:text-sm">
                      {category.description}
                    </p>
                  </div>

                  <div className="mt-6">
                    <span className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-cyan px-3.5 text-[11px] font-bold uppercase tracking-[0.05em] text-storm transition-all group-hover:brightness-95 sm:gap-2 sm:px-4 sm:text-xs">
                      <span>{category.ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                    </span>
                  </div>
                </div>
              </Link>
            </StaggerItem>
          );
        })}
        </StaggerGroup>
      </Container>
    </section>
  );
}

export default CategorySection;
