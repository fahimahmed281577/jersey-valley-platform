import Link from "next/link";
import { Container } from "@/components/ui/Container";

/**
 * Shown when the catalogue cannot be read from Supabase.
 * Deliberately distinct from "no products yet": the visitor is told the shop
 * is temporarily unavailable rather than seeing an empty catalogue.
 */
export function CatalogueUnavailablePanel({
  heading = "The shop is temporarily unavailable",
}: {
  heading?: string;
}) {
  return (
    <div className="bg-white py-16 sm:py-20">
      <Container>
        <div className="mx-auto flex max-w-2xl flex-col items-center rounded-2xl border border-line/50 bg-bone/30 px-6 py-14 text-center">
          <span className="inline-flex min-h-10 items-center rounded-md bg-storm px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
            Catalogue offline
          </span>
          <h1 className="mt-4 font-display text-[clamp(1.9rem,4vw,2.75rem)] uppercase leading-[0.95] tracking-tight text-ink -skew-x-6">
            {heading}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
            We could not load the live jersey catalogue just now. Please refresh
            in a moment, or head back to the homepage.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/shop"
              className="inline-flex h-11 items-center justify-center rounded-lg bg-cyan px-5 text-xs font-bold uppercase tracking-[0.08em] text-storm hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
            >
              Try again
            </Link>
            <Link
              href="/"
              className="inline-flex h-11 items-center justify-center rounded-lg border border-line-strong bg-white px-5 text-xs font-bold uppercase tracking-[0.08em] text-ink hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text"
            >
              Back to home
            </Link>
          </div>
        </div>
      </Container>
    </div>
  );
}

export default CatalogueUnavailablePanel;
