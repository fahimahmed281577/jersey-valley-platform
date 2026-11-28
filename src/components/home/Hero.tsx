import Image from "next/image";
import { Container } from "@/components/ui/Container";
import { ButtonLink } from "@/components/ui/ButtonLink";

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
 * SECTION 01 — HERO CAMPAIGN
 * ---------------------------------------------------------------------------
 * Headline: WEAR YOUR IDENTITY.
 * Supporting text: Represent your colours. Own your game.
 * Buttons: EXPLORE COLLECTION / DISCOVER YOUR JERSEY
 * Design: Cinematic night football stadium, large footballer positioned on the
 * right wearing an abstract custom Jersey Valley kit, seamlessly blended into
 * the dark Storm Green stadium atmosphere with cyan stadium lighting.
 */
export function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="relative isolate overflow-hidden bg-ink-deep text-white"
    >
      {/* Base atmospheric stadium lighting & deep Storm Green gradients */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(75% 85% at 74% 38%, rgba(2,239,240,0.22) 0%, rgba(15,40,47,0.88) 48%, rgba(8,32,38,1) 82%)",
          }}
        />
        {/* Ambient cyan floodlight bloom on left & top-right */}
        <div
          className="absolute -right-20 -top-20 h-[560px] w-[740px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(2,239,240,0.28) 0%, rgba(15,40,47,0) 70%)",
          }}
        />
        <div
          className="absolute left-[14%] top-[28%] h-[360px] w-[420px] rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgba(2,239,240,0.09) 0%, rgba(8,32,38,0) 72%)",
          }}
        />
      </div>

      {/* Desktop: Full-bleed right-side footballer seamlessly integrated into the stadium */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[64%] lg:block xl:w-[62%]"
      >
        <Image
          src="/images/hero-player.jpg"
          alt=""
          fill
          priority
          quality={90}
          sizes="64vw"
          className="object-cover object-[center_top]"
        />
        {/* Multi-stop horizontal blend so the stadium image dissolves naturally into the left copy zone with zero visible seam */}
        <div
          className="absolute inset-y-0 -left-1 w-[58%]"
          style={{
            background:
              "linear-gradient(90deg, #082026 0%, #082026 16%, rgba(8,32,38,0.92) 38%, rgba(8,32,38,0.48) 68%, rgba(8,32,38,0) 100%)",
          }}
        />
        {/* Top and bottom atmospheric feathering */}
        <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-ink-deep/65 via-ink-deep/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-ink-deep via-ink-deep/45 to-transparent" />
      </div>

      <Container className="relative z-10">
        <div className="grid grid-cols-1 items-center lg:min-h-[680px] lg:grid-cols-12 xl:min-h-[720px]">
          {/* Left column: Hero campaign display typography & CTAs */}
          <div className="flex flex-col items-start pt-10 pb-4 sm:pt-12 sm:pb-6 lg:col-span-7 lg:py-20 xl:col-span-6">
            <span
              aria-hidden="true"
              className="mb-5 block h-1.5 w-16 rounded-full bg-cyan sm:mb-6 sm:w-20"
            />

            <h1
              id="hero-heading"
              className="font-display text-[clamp(3.6rem,9.2vw,7.6rem)] uppercase leading-[0.88] tracking-[-0.02em] text-white -skew-x-6"
            >
              <span className="block">WEAR YOUR</span>
              <span className="mt-1 block text-cyan">IDENTITY.</span>
            </h1>

            <p className="mt-5 max-w-xl text-lg font-normal leading-relaxed text-white/90 sm:mt-6 sm:text-2xl">
              Represent your colours. Own your game.
            </p>
            <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-white/75 sm:text-base">
              Football jerseys in Bangladesh — club football jerseys, national team jerseys, and retro football kits with Cash on Delivery nationwide.
            </p>

            <div className="mt-8 flex w-full flex-col gap-3.5 sm:mt-10 sm:w-auto sm:flex-row sm:items-center sm:gap-4">
              <ButtonLink
                href="/shop"
                variant="primary"
                size="lg"
                className="h-13 w-full px-8 text-sm font-bold uppercase tracking-[0.08em] shadow-[0_0_24px_rgba(2,239,240,0.28)] sm:w-auto sm:text-base"
              >
                <span>EXPLORE COLLECTION</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </ButtonLink>
              <ButtonLink
                href="#shop-by-category"
                variant="outline-light"
                size="lg"
                className="h-13 w-full border-white/60 px-8 text-sm font-bold uppercase tracking-[0.08em] sm:w-auto sm:text-base"
              >
                DISCOVER YOUR JERSEY
              </ButtonLink>
            </div>
          </div>

          {/* Desktop right column spacer (visual handled by full-bleed background layer) */}
          <div className="hidden lg:col-span-5 lg:block xl:col-span-6" />
        </div>
      </Container>

      {/* Tablet & Mobile: Full-bleed integrated stadium & footballer showcase (no isolated box border) */}
      <div className="relative -mt-2 w-full lg:hidden">
        <div className="relative aspect-[16/13] w-full sm:aspect-[16/11]">
          <Image
            src="/images/hero-player.jpg"
            alt="Footballer wearing an abstract custom Jersey Valley kit in a night stadium illuminated by cyan floodlights"
            fill
            priority
            quality={90}
            sizes="100vw"
            className="object-cover object-[center_6%]"
          />
          {/* Seamless top, side, and bottom blending into the dark Storm Green hero canvas */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-ink-deep via-ink-deep/60 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-ink-deep via-ink-deep/35 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-ink-deep/65 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-ink-deep via-ink-deep/65 to-transparent"
          />
        </div>
      </div>

      {/* Bottom slide indicator dots */}
      <div
        aria-hidden="true"
        className="relative z-10 flex items-center justify-center gap-2.5 pb-6 pt-2 lg:pt-0"
      >
        <span className="h-2.5 w-2.5 rounded-full bg-cyan shadow-[0_0_8px_#02EFF0]" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/75" />
        <span className="h-2.5 w-2.5 rounded-full bg-white/30" />
      </div>
    </section>
  );
}

export default Hero;
