import Image from "next/image";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/ButtonLink";
import { KineticHeadline } from "@/components/motion/KineticHeadline";
import { FadeUp } from "@/components/motion/FadeUp";
import { SectionDash } from "@/components/motion/SectionDash";
import { HeroSlideDots } from "@/components/motion/HeroSlideDots";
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

/** Number of real hero slides. The current hero is a single static slide —
    the decorative pagination dots only render when this is greater than 1. */
const HERO_SLIDE_COUNT = 1;

/**
 * SECTION 01 — HERO CAMPAIGN
 * ---------------------------------------------------------------------------
 * Headline: WEAR YOUR IDENTITY.
 * Supporting text: Represent your colours. Own your game.
 * Buttons: EXPLORE COLLECTION / DISCOVER YOUR JERSEY
 * Design: Cinematic night football stadium, large footballer positioned on the
 * right wearing an abstract custom Jersey Valley kit, seamlessly blended into
 * the dark Storm Green stadium atmosphere with cyan stadium lighting.
 */
export function Hero({
  cms = DEFAULT_SITE_SETTINGS.homepage,
}: {
  cms?: SiteSettingsConfig["homepage"];
}) {
  const heroImageSrc = cms.heroImageUrl || "/images/hero-player.jpg";
  return (
    <section
      aria-labelledby="hero-heading"
      className="relative isolate overflow-hidden bg-[#061317] text-white"
    >
      {/* Seamless full-bleed dark storm-green stadium canvas (#061317 / #09181C) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(80% 90% at 72% 36%, rgba(2,239,240,0.14) 0%, rgba(9,24,28,0.92) 48%, #061317 85%)",
          }}
        />
        {/* Subtle static cyan stadium depth behind the copy & floodlights (zero ambient motion) */}
        <div
          className="absolute -right-16 -top-24 h-[540px] w-[720px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(2,239,240,0.18) 0%, rgba(9,24,28,0) 70%)",
          }}
        />
        <div
          className="absolute left-[10%] top-[26%] h-[360px] w-[440px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(2,239,240,0.06) 0%, rgba(6,19,23,0) 72%)",
          }}
        />
      </div>

      {/* Desktop: Static full-height hero visual matched to natural 560x534 aspect ratio so head, JERSEY VALLEY print, and football are never cropped */}
      <div
        aria-hidden="true"
        data-hero-visual="desktop"
        className="pointer-events-none absolute inset-y-0 right-0 hidden aspect-[560/534] h-full max-w-[60vw] lg:block"
        style={{
          maskImage:
            "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.38) 14%, rgba(0,0,0,0.86) 28%, #000 42%)",
          WebkitMaskImage:
            "linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.38) 14%, rgba(0,0,0,0.86) 28%, #000 42%)",
        }}
      >
        <div className="absolute inset-0">
          <Image
            src={heroImageSrc}
            alt="Footballer wearing a Jersey Valley football jersey in a night stadium"
            fill
            priority
            quality={90}
            sizes="(min-width: 1280px) 755px, 60vw"
            className="object-contain object-right-bottom"
            {...imageBlurProps(heroImageSrc, "dark")}
          />
        </div>
        {/* Subtle bottom atmospheric feathering into dark base (#061317) */}
        <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#061317]/80 via-[#061317]/20 to-transparent" />
      </div>

      {/* Seamless top header (#07181E) to hero canvas blend across full width */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-[#07181E] via-[#07181E]/45 to-transparent"
      />

      {/* Full-width left-to-right readability scrim so headline & CTAs stay crisp with zero box boundary */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden lg:block"
        style={{
          background:
            "linear-gradient(90deg, rgba(6,19,23,0.92) 0%, rgba(6,19,23,0.72) 34%, rgba(6,19,23,0.22) 54%, rgba(6,19,23,0) 70%)",
        }}
      />

      <Container className="relative z-10">
        <div className="grid grid-cols-1 items-center lg:min-h-[680px] lg:grid-cols-12 xl:min-h-[720px]">
          {/* Left column: Hero campaign display typography & CTAs */}
          <div className="flex flex-col items-start pt-10 pb-4 sm:pt-12 sm:pb-6 lg:col-span-7 lg:py-20 xl:col-span-6">
            <SectionDash
              className="mb-5 h-1.5 w-16 sm:mb-6 sm:w-20"
              size="md"
            />

            <KineticHeadline
              as="h1"
              id="hero-heading"
              className="font-display text-[clamp(3.6rem,9.2vw,7.6rem)] uppercase leading-[0.88] tracking-[-0.02em] text-white -skew-x-6"
              lines={[
                { text: cms.heroHeadlineLine1 },
                { text: cms.heroHeadlineLine2, className: "text-cyan" },
              ]}
              delay={0.08}
              stagger={0.1}
            />

            <FadeUp delay={0.26} className="w-full">
              <p className="mt-5 max-w-xl text-lg font-normal leading-relaxed text-white/90 sm:mt-6 sm:text-2xl">
                Represent your colours. Own your game.
              </p>
              <p
                data-sps-key="homepage.heroSubtitle"
                data-sps-label="Hero Subtitle"
                className="mt-2.5 max-w-lg text-sm leading-relaxed text-white/75 sm:text-base"
              >
                {cms.heroSubtitle}
              </p>
            </FadeUp>

            <FadeUp delay={0.38} y={20} className="w-full">
              <div className="mt-8 flex w-full flex-col gap-3.5 sm:mt-10 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
                {/* Primary CTA: hover sheen sweep (fine pointers, CSS-gated) */}
                <span className="jv-sheen block w-full rounded-lg shadow-[0_0_24px_rgba(2,239,240,0.28)] sm:w-auto">
                  <ButtonLink
                    href="/shop"
                    variant="primary"
                    size="lg"
                    className="h-13 w-full px-8 text-sm font-bold uppercase tracking-[0.08em] sm:w-auto sm:text-base"
                  >
                    <span
                      data-sps-key="homepage.heroPrimaryCta"
                      data-sps-label="Hero Primary CTA"
                    >
                      {cms.heroPrimaryCta}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </ButtonLink>
                  <span aria-hidden="true" className="jv-sheen__beam" />
                </span>
                <ButtonLink
                  href="#shop-by-category"
                  variant="outline-light"
                  size="lg"
                  className="h-13 w-full border-white/40 bg-[#07181E]/75 px-8 text-sm font-bold uppercase tracking-[0.08em] text-white backdrop-blur-xs hover:border-cyan/70 hover:bg-[#0D2730]/90 hover:text-white sm:w-auto sm:text-base"
                >
                  <span
                    data-sps-key="homepage.heroSecondaryCta"
                    data-sps-label="Hero Secondary CTA"
                  >
                    {cms.heroSecondaryCta}
                  </span>
                </ButtonLink>
              </div>
            </FadeUp>
          </div>

          {/* Desktop right column spacer (visual handled by full-bleed background layer) */}
          <div className="hidden lg:col-span-5 lg:block xl:col-span-6" />
        </div>
      </Container>

      {/* Tablet & Mobile: Static uncropped stadium & footballer showcase matching natural 560x534 aspect ratio */}
      <div className="relative -mt-4 w-full lg:hidden">
        <div
          data-hero-visual="mobile"
          className="relative mx-auto aspect-[560/534] w-full max-w-[560px]"
          style={{
            maskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.5) 10%, #000 22%, #000 100%)",
            WebkitMaskImage:
              "linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.5) 10%, #000 22%, #000 100%)",
          }}
        >
          <div className="absolute inset-0">
            <Image
              src={heroImageSrc}
              alt="Footballer wearing an abstract custom Jersey Valley kit in a night stadium illuminated by cyan floodlights"
              fill
              priority
              quality={90}
              sizes="(max-width: 560px) 100vw, 560px"
              className="object-contain object-bottom"
              {...imageBlurProps(heroImageSrc, "dark")}
            />
          </div>
          {/* Subtle edge feathering into #061317 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#061317]/80 via-[#061317]/20 to-transparent"
          />
        </div>
      </div>

      {/* Bottom slide indicator dots — rendered ONLY when the hero actually
          has more than one slide. The current hero is a single static slide,
          so the decorative dots stay hidden (honest indicators). */}
      {HERO_SLIDE_COUNT > 1 ? <HeroSlideDots /> : null}
    </section>
  );
}

export default Hero;
