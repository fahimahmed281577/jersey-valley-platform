import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { ProductGrid } from "@/components/home/ProductTile";
import { SectionHeading } from "@/components/home/SectionHeading";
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
      className="scroll-mt-20 border-t border-line/30 bg-white py-16 sm:py-20 lg:py-24"
    >
      <Container>
        <SectionHeading
          headingId="featured-heading"
          align="center"
          title="FEATURED"
          accentTitle="JERSEYS"
          description="Top picks from the world's biggest clubs. Modern kits, iconic designs."
        />

        {shown.length > 0 ? (
          <ProductGrid products={shown} variant="featured" className="mt-10" />
        ) : (
          <div className="mt-10 rounded-2xl border border-line/50 bg-bone/30 px-6 py-14 text-center">
            <p className="font-display text-2xl uppercase tracking-tight text-ink -skew-x-6">
              {catalogue.ok
                ? "Featured jerseys coming soon"
                : "Catalogue temporarily unavailable"}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              {catalogue.ok
                ? "New featured football jerseys will appear here as soon as they are published in the live catalogue."
                : "We could not load the live catalogue just now. Please check the shop again in a moment."}
            </p>
            <div className="mt-6">
              <ButtonLink
                href="/shop"
                variant="secondary"
                size="md"
                className="bg-white font-bold uppercase tracking-[0.06em]"
              >
                Browse Shop Catalogue
              </ButtonLink>
            </div>
          </div>
        )}
      </Container>
    </section>
  );
}

export default FeaturedSection;
