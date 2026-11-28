import { ButtonLink } from "@/components/ui/ButtonLink";
import { Container } from "@/components/ui/Container";
import { ProductGrid } from "@/components/home/ProductTile";
import { SectionHeading } from "@/components/home/SectionHeading";
import { fetchCatalogue } from "@/lib/server/catalogue-service";

function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * SECTION 04 — NEW ARRIVALS
 * ---------------------------------------------------------------------------
 * Four live catalogue cards flagged `is_new_arrival`, with quick-cart buttons.
 * Falls back to the newest active products when nothing is flagged yet.
 */
export async function NewArrivalsSection() {
  const catalogue = await fetchCatalogue();
  const products = catalogue.ok ? catalogue.products : [];
  const newArrivals = products.filter((product) => product.isNewArrival);
  const shown = (newArrivals.length > 0 ? newArrivals : products).slice(0, 4);

  return (
    <section
      id="new-arrivals"
      aria-labelledby="new-arrivals-heading"
      className="scroll-mt-20 relative isolate overflow-hidden bg-bone/60 py-16 sm:py-20 lg:py-24"
    >
      {/* Subtle diagonal cyan brushstroke accent in top-right and bottom-left */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-48 w-72 -rotate-12 bg-gradient-to-br from-cyan/20 via-accent-text/10 to-transparent blur-2xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-16 h-48 w-72 -rotate-12 bg-gradient-to-tr from-cyan/20 via-accent-text/10 to-transparent blur-2xl"
      />

      <Container className="relative">
        <SectionHeading
          headingId="new-arrivals-heading"
          align="left"
          eyebrow="NEW ARRIVALS"
          title="FRESH ON"
          accentTitle="THE PITCH"
          description="The latest jerseys, just in. Stay ahead of the game."
          action={
            <ButtonLink
              href="/shop?sort=newest"
              variant="secondary"
              size="md"
              className="w-full border-ink/40 bg-white font-bold uppercase tracking-[0.06em] text-ink hover:border-ink sm:w-auto"
            >
              <span>VIEW ALL NEW ARRIVALS</span>
              <ArrowRight className="h-4 w-4" />
            </ButtonLink>
          }
        />

        {shown.length > 0 ? (
          <ProductGrid products={shown} variant="quick" className="mt-10" />
        ) : (
          <div className="mt-10 rounded-2xl border border-line/50 bg-white px-6 py-14 text-center">
            <p className="font-display text-2xl uppercase tracking-tight text-ink -skew-x-6">
              {catalogue.ok
                ? "New arrivals coming soon"
                : "Catalogue temporarily unavailable"}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              {catalogue.ok
                ? "Fresh football jerseys will be listed here the moment they are published in the live catalogue."
                : "We could not load the live catalogue just now. Please try again in a moment."}
            </p>
          </div>
        )}
      </Container>
    </section>
  );
}

export default NewArrivalsSection;
