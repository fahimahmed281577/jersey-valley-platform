import Image from "next/image";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { CurtainReveal } from "@/components/motion/CurtainReveal";
import { Parallax } from "@/components/motion/Parallax";
import { FadeUp } from "@/components/motion/FadeUp";
import { RetroWatermark } from "@/components/home/RetroWatermark";
import {
  DEFAULT_SITE_SETTINGS,
  type SiteSettingsConfig,
} from "@/lib/site-settings-defaults";
import { imageBlurProps } from "@/lib/image-blur";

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
 * SECTION 05 — RETRO COLLECTION SPOTLIGHT
 * ---------------------------------------------------------------------------
 * Headline: LEGENDS NEVER FADE.
 * Supporting concept: Iconic jerseys from football's golden eras.
 * CTA: EXPLORE RETRO COLLECTION
 * Design: Vintage football editorial styling with heritage-inspired imagery.
 */
export function RetroSpotlight({
  cms = DEFAULT_SITE_SETTINGS.homepage,
}: {
  cms?: SiteSettingsConfig["homepage"];
}) {
  const retroImageSrc = cms.retroImageUrl || "/images/retro-showcase.jpg";
  return (
    <section
      id="retro-collection"
      aria-labelledby="retro-heading"
      className="scroll-mt-20 jv-grain relative isolate overflow-hidden bg-ink-deep py-16 text-white sm:py-20 lg:py-24 content-visibility-auto"
    >
      {/* Vintage editorial atmosphere & subtle heritage glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(85% 75% at 25% 40%, rgba(2,239,240,0.16), rgba(8,32,38,0) 65%), radial-gradient(80% 70% at 80% 60%, rgba(15,40,47,0.9), rgba(8,32,38,1) 100%)",
        }}
      />

      {/* Subtle archival scanline texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.05]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, #FFFFFF 0px, #FFFFFF 1px, transparent 1px, transparent 4px)",
        }}
      />

      {/* Giant heritage watermark drifting against the scroll (desktop only). */}
      <RetroWatermark />

      <Container className="relative">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Left column: Vintage football editorial copy & CTA (tight fade-up stagger) */}
          <div className="flex flex-col items-start lg:col-span-5">
            <FadeUp delay={0}>
              <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.26em] text-white/90">
                <span aria-hidden="true" className="h-0.5 w-6 bg-cyan" />
                <span
                  data-sps-key="homepage.retroEyebrow"
                  data-sps-label="Retro Eyebrow"
                >
                  {cms.retroEyebrow}
                </span>
                <span aria-hidden="true" className="h-0.5 w-6 bg-cyan" />
              </p>
            </FadeUp>

            <FadeUp delay={0.08}>
              <h2
                id="retro-heading"
                className="mt-4 font-display text-[clamp(3rem,6.5vw,5.4rem)] uppercase leading-[0.88] tracking-[-0.02em] text-white -skew-x-6"
              >
                <span
                  data-sps-key="homepage.retroHeadlineLine1"
                  data-sps-label="Retro Headline Line 1"
                  className="block"
                >
                  {cms.retroHeadlineLine1}
                </span>
                <span
                  data-sps-key="homepage.retroHeadlineLine2"
                  data-sps-label="Retro Headline Line 2"
                  className="mt-1 block text-cyan"
                >
                  {cms.retroHeadlineLine2}
                </span>
              </h2>
            </FadeUp>

            <FadeUp delay={0.16}>
              <p
                data-sps-key="homepage.retroDescription"
                data-sps-label="Retro Description"
                className="mt-5 max-w-md text-base leading-relaxed text-white/85 sm:text-lg"
              >
                {cms.retroDescription}
              </p>
            </FadeUp>

            <FadeUp delay={0.24} className="w-full">
              <div className="mt-8 w-full sm:w-auto">
                <ButtonLink
                  href="/shop?category=retro"
                  variant="primary"
                  size="lg"
                  className="w-full font-bold uppercase tracking-[0.06em] sm:w-auto"
                >
                  <span
                    data-sps-key="homepage.retroCtaText"
                    data-sps-label="Retro CTA"
                  >
                    {cms.retroCtaText}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </ButtonLink>
              </div>
            </FadeUp>
          </div>

          {/* Right column: Heritage wooden rack with vintage jerseys, leather football & archival photos.
              Curtained open on first reveal; the framed image drifts against the scroll for editorial depth. */}
          <div className="relative lg:col-span-7">
            <CurtainReveal className="relative aspect-[608/523] w-full overflow-hidden rounded-2xl border border-white/15 bg-storm shadow-2xl">
              <div
                data-sps-key="homepage.retroImageUrl"
                data-sps-type="image"
                data-sps-label="Retro Showcase Image"
                data-sps-image={retroImageSrc}
                className="absolute inset-0"
              >
                <Parallax offset={-30} className="absolute -inset-y-8 inset-x-0">
                  <Image
                    src={retroImageSrc}
                    alt="Heritage football jerseys hanging on a wooden rack alongside archival black-and-white match photographs and a vintage leather football"
                    fill
                    sizes="(max-width: 1024px) 92vw, 680px"
                    className="jv-img-reveal object-cover object-center"
                    {...imageBlurProps(retroImageSrc, "dark")}
                  />
                </Parallax>
              </div>
              {/* Soft edge vignette blending into the dark Storm Green plate */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-ink-deep/80 to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-ink-deep/65 to-transparent"
              />
            </CurtainReveal>
          </div>
        </div>
      </Container>
    </section>
  );
}

export default RetroSpotlight;
