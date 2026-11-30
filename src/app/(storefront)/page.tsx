import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Reveal } from "@/components/motion/Reveal";
import { ProductGridSkeleton } from "@/components/motion/ProductGridSkeleton";
import { Hero } from "@/components/home/Hero";
import { KineticMarquee } from "@/components/home/KineticMarquee";
import { CategorySection } from "@/components/home/CategorySection";
import { FeaturedSection } from "@/components/home/FeaturedSection";
import { NewArrivalsSection } from "@/components/home/NewArrivalsSection";
import { RetroSpotlight } from "@/components/home/RetroSpotlight";
import { WhySection } from "@/components/home/WhySection";
import { JsonLd } from "@/components/seo/JsonLd";
import { buildHomepageMetadata } from "@/lib/seo-metadata";
import { fetchSiteSettings } from "@/lib/server/site-settings-service";
import type { HomepageSectionId } from "@/lib/site-settings-defaults";
import {
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
} from "@/lib/structured-data";

/**
 * JERSEY VALLEY — HOMEPAGE
 * ---------------------------------------------------------------------------
 * Six approved sections, dynamically ordered & toggleable via SPS-CMS
 * (`public.site_settings`). Product sections read the live Supabase catalogue.
 */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildHomepageMetadata();
}

export default async function HomePage() {
  const siteSettings = await fetchSiteSettings();
  const hidden = new Set(siteSettings.sections.hidden);

  const sectionMap: Record<HomepageSectionId, ReactNode> = {
    hero: (
      <>
        <Hero cms={siteSettings.homepage} />
        <KineticMarquee
          items={[
            "Player Grade Fabric",
            "Custom Name & Number",
            "Flat ৳499",
            "Cash on Delivery",
            "Nationwide Delivery",
          ]}
        />
      </>
    ),
    categories: <CategorySection />,
    featured: (
      <Suspense fallback={<ProductGridSkeleton className="mt-10" />}>
        <FeaturedSection />
      </Suspense>
    ),
    newArrivals: (
      <Suspense fallback={<ProductGridSkeleton className="mt-10" />}>
        <NewArrivalsSection />
      </Suspense>
    ),
    retro: <RetroSpotlight cms={siteSettings.homepage} />,
    why: <WhySection />,
  };

  const orderedSections = siteSettings.sections.order.filter(
    (id) => !hidden.has(id),
  );

  return (
    <>
      <JsonLd data={buildOrganizationJsonLd()} />
      <JsonLd data={buildWebSiteJsonLd()} />
      {orderedSections.map((sectionId, idx) => (
        <Reveal key={sectionId} delay={idx * 80}>
          {sectionMap[sectionId]}
        </Reveal>
      ))}
    </>
  );
}
