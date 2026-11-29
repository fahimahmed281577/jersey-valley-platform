import type { Metadata } from "next";
import { Suspense } from "react";
import { Reveal } from "@/components/motion/Reveal";
import { ProductGridSkeleton } from "@/components/motion/ProductGridSkeleton";
import { Hero } from "@/components/home/Hero";
import { CategorySection } from "@/components/home/CategorySection";
import { FeaturedSection } from "@/components/home/FeaturedSection";
import { NewArrivalsSection } from "@/components/home/NewArrivalsSection";
import { RetroSpotlight } from "@/components/home/RetroSpotlight";
import { WhySection } from "@/components/home/WhySection";
import { JsonLd } from "@/components/seo/JsonLd";
import { buildHomepageMetadata } from "@/lib/seo-metadata";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
} from "@/lib/structured-data";

/**
 * JERSEY VALLEY — HOMEPAGE
 * ---------------------------------------------------------------------------
 * Six approved sections, in order. Section 07 is intentionally not built.
 * Product sections read the live Supabase catalogue per request.
 */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildHomepageMetadata();
}

export default async function HomePage() {
  const siteSettings = await fetchSiteSettings();

  return (
    <>
      <JsonLd data={buildOrganizationJsonLd()} />
      <JsonLd data={buildWebSiteJsonLd()} />
      <Reveal><Hero cms={siteSettings.homepage} /></Reveal>
      <Reveal delay={80}><CategorySection /></Reveal>
      {/* Catalogue sections stream in over a pulsing shimmer skeleton while
          the live Supabase query resolves. */}
      <Reveal delay={160}>
        <Suspense fallback={<ProductGridSkeleton className="mt-10" />}>
          <FeaturedSection />
        </Suspense>
      </Reveal>
      <Reveal delay={240}>
        <Suspense fallback={<ProductGridSkeleton className="mt-10" />}>
          <NewArrivalsSection />
        </Suspense>
      </Reveal>
      <Reveal delay={320}><RetroSpotlight cms={siteSettings.homepage} /></Reveal>
      <Reveal delay={400}><WhySection /></Reveal>
    </>
  );
}
