import type { Metadata } from "next";
import { Reveal } from "@/components/motion/Reveal";
import { Hero } from "@/components/home/Hero";
import { CategorySection } from "@/components/home/CategorySection";
import { FeaturedSection } from "@/components/home/FeaturedSection";
import { NewArrivalsSection } from "@/components/home/NewArrivalsSection";
import { RetroSpotlight } from "@/components/home/RetroSpotlight";
import { WhySection } from "@/components/home/WhySection";
import { JsonLd } from "@/components/seo/JsonLd";
import { buildHomepageMetadata } from "@/lib/seo-metadata";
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

export default function HomePage() {
  return (
    <>
      <JsonLd data={buildOrganizationJsonLd()} />
      <JsonLd data={buildWebSiteJsonLd()} />
      <Reveal><Hero /></Reveal>
      <Reveal delay={80}><CategorySection /></Reveal>
      <Reveal delay={160}><FeaturedSection /></Reveal>
      <Reveal delay={240}><NewArrivalsSection /></Reveal>
      <Reveal delay={320}><RetroSpotlight /></Reveal>
      <Reveal delay={400}><WhySection /></Reveal>
    </>
  );
}
