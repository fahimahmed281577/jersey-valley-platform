import Image from "next/image";
import { imageBlurProps } from "@/lib/image-blur";
import { Container } from "@/components/ui/Container";
import { SectionHeading } from "@/components/home/SectionHeading";
import { StaggerGroup, StaggerItem } from "@/components/motion/StaggerGroup";
import { HoverLift } from "@/components/motion/HoverLift";

type FeatureKind = "player" | "print" | "camera" | "delivery";

const FEATURES: readonly {
  id: FeatureKind;
  title: string;
  copy: string;
  imageSrc: string;
  imageAlt: string;
}[] = [
  {
    id: "player",
    title: "PLAYER VERSION JERSEYS",
    copy: "Match-style fits and performance fabrics.",
    imageSrc: "/images/why-player.jpg",
    imageAlt: "Close-up of breathable player version jersey fabric and woven label",
  },
  {
    id: "print",
    title: "CUSTOM NAME & NUMBER",
    copy: "Personalize your jersey with your name and number.",
    imageSrc: "/images/why-custom.jpg",
    imageAlt: "Back of a white football jersey printed with custom name and number 10",
  },
  {
    id: "camera",
    title: "REAL PRODUCT PHOTOGRAPHY",
    copy: "See the actual jersey before you order.",
    imageSrc: "/images/why-photo.jpg",
    imageAlt: "Studio DSLR camera shooting a Jersey Valley kit under softbox lighting",
  },
  {
    id: "delivery",
    title: "NATIONWIDE HOME DELIVERY",
    copy: "Cash on Delivery across Bangladesh — ৳70 inside Sylhet and ৳120 outside Sylhet.",
    imageSrc: "/images/why-delivery.jpg",
    imageAlt: "Jersey Valley football jersey parcel prepared for Cash on Delivery shipping in Bangladesh",
  },
];

function FeatureIcon({ kind }: { kind: FeatureKind }) {
  const common = {
    "aria-hidden": "true" as const,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "h-7 w-7 shrink-0 text-accent-text",
  };

  switch (kind) {
    case "player":
      return (
        <svg {...common}>
          <path d="M9 3.5 5 5.5 3 9.5l3 1.5V20h12v-9l3-1.5-2-4-4-2-3 2-3-2Z" />
          <path d="M9 3.5c0 1.7 1.3 3 3 3s3-1.3 3-3" />
        </svg>
      );
    case "print":
      return (
        <svg {...common}>
          <path d="M9 3.5 5 5.5 3 9.5l3 1.5V20h12v-9l3-1.5-2-4-4-2-3 2-3-2Z" />
          <path d="m13.5 11.5 3 3-4.5 4.5H9v-3l4.5-4.5Z" />
        </svg>
      );
    case "camera":
      return (
        <svg {...common}>
          <path d="M4 8.5h3l1.8-2.8h6.4L17 8.5h3v11H4z" />
          <circle cx="12" cy="13.5" r="3.5" />
        </svg>
      );
    case "delivery":
      return (
        <svg {...common}>
          <path d="M4 6.5h9.5v10H4z" />
          <path d="M13.5 9.5h4l3 3.5v3.5h-7" />
          <circle cx="7.5" cy="17.5" r="1.8" />
          <circle cx="17" cy="17.5" r="1.8" />
          <path d="M1.5 9.5h2.5M1 12.5h3" />
        </svg>
      );
  }
}

/**
 * SECTION 06 — WHY JERSEY VALLEY?
 * ---------------------------------------------------------------------------
 * Headline: MORE THAN A JERSEY SHOP
 * Four feature cards:
 * 1. PLAYER VERSION JERSEYS
 * 2. CUSTOM NAME & NUMBER
 * 3. REAL PRODUCT PHOTOGRAPHY
 * 4. NATIONWIDE HOME DELIVERY
 */
export function WhySection() {
  return (
    <section
      id="why-jersey-valley"
      aria-labelledby="why-heading"
      className="scroll-mt-20 relative isolate overflow-hidden border-t border-line/30 bg-white pt-12 pb-8 sm:pt-16 sm:pb-10 lg:pt-18 lg:pb-12 content-visibility-auto"
    >
      {/* Subtle top-right cyan accent wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-12 h-40 w-64 -rotate-12 bg-gradient-to-bl from-cyan/20 via-accent-text/10 to-transparent blur-2xl"
      />

      <Container className="relative">
        <SectionHeading
          headingId="why-heading"
          align="center"
          scale="secondary"
          eyebrow="WHY JERSEY VALLEY?"
          title="MORE THAN A"
          accentTitle="JERSEY SHOP"
          description="Football jersey shopping in Bangladesh with real product photography, custom name & number printing, and nationwide Cash on Delivery."
        />

        <StaggerGroup className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4" stagger={0.08}>
          {FEATURES.map((feature) => (
            <StaggerItem key={feature.id} className="h-full">
              <HoverLift lift={6} className="h-full">
                <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line/40 bg-white shadow-sm transition-shadow duration-300 hover:shadow-md">
                  {/* Meaningful editorial imagery top half (zooms gently on hover) */}
                  <div className="relative aspect-[232/182] w-full overflow-hidden bg-gradient-to-br from-bone via-bone/70 to-line/30">
                    <Image
                      src={feature.imageSrc}
                      alt={feature.imageAlt}
                      fill
                      loading="eager"
                      decoding="async"
                      sizes="(max-width: 640px) 92vw, (max-width: 1024px) 45vw, 280px"
                      className="jv-img-reveal object-cover object-center transition-transform duration-500 ease-out group-hover:scale-105"
                      {...imageBlurProps(feature.imageSrc, "light")}
                    />
                  </div>

                  {/* Clean editorial card body */}
                  <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                    <div>
                      <div className="flex items-start gap-3">
                        <FeatureIcon kind={feature.id} />
                        <h3 className="jv-heading-card text-lg text-ink sm:text-xl">
                          {feature.title}
                        </h3>
                      </div>
                      <p className="mt-3 text-sm leading-relaxed text-muted">
                        {feature.copy}
                      </p>
                    </div>

                    <span
                      aria-hidden="true"
                      className="mt-5 block h-1 w-10 rounded-full bg-cyan transition-all duration-300 group-hover:w-16"
                    />
                  </div>
                </article>
              </HoverLift>
            </StaggerItem>
          ))}
        </StaggerGroup>
      </Container>
    </section>
  );
}

export default WhySection;
