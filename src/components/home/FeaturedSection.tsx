import { Container } from "@/components/ui/Container";
import { ProductGrid } from "@/components/home/ProductTile";
import { SectionHeading } from "@/components/home/SectionHeading";
import { CatalogFallbackCard } from "@/components/home/CatalogFallbackCard";
import { fetchCatalogue } from "@/lib/server/catalogue-service";

/**
 * SECTION 03 — FEATURED JERSEYS
 * ---------------------------------------------------------------------------
 * Four-column desktop product grid (two-column tablet, one-column mobile).
 * Products come from the live Supabase catalogue; the section never falls back
 * to conceptual placeholder data.
 */
export async function FeaturedSection() {
  const catalogue = await fetchCatalogue();
  const products = catalogue.ok
    ? catalogue.products
    : [];
  const featured = products.filter((product) => product.isFeatured);
  const shown = (featured.length > 0 ? featured : products).slice(0, 4);

  return (
    <section
      id="featured-jerseys"
      aria-labelledby="featured-heading"
      className="scroll-mt-20 border-t border-line/30 bg-white py-18 sm:py-22 lg:py-26 content-visibility-auto"
    >
      <Container>
        <SectionHeading
          headingId="featured-heading"
          align="center"
          scale="primary"
          eyebrow="CURATED PICKS"
          title="FEATURED"
          accentTitle="JERSEYS"
          description="Top picks from the world's biggest clubs. Modern kits, iconic designs."
        />

        {shown.length > 0 ? (
          <ProductGrid products={shown} variant="featured" className="mt-10" staggerReveal />
        ) : (
          <CatalogFallbackCard
            title={
              catalogue.ok
                ? "Featured jerseys coming soon"
                : "Catalogue temporarily unavailable"
            }
            description={
              catalogue.ok
                ? "New featured football jerseys will appear here as soon as they are published in the live catalogue."
                : "We could not load the live catalogue just now. Please check the shop again in a moment."
            }
          />
        )}
      </Container>
    </section>
  );
}

export default FeaturedSection;
