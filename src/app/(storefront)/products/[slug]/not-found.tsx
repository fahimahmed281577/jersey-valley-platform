import Link from "next/link";
import { Container } from "@/components/ui/Container";

/**
 * Brand-consistent "product not found" state.
 * Reached when a slug is unknown or the product is inactive in the catalogue.
 */
export default function ProductNotFound() {
  return (
    <div className="bg-white py-16 sm:py-24">
      <Container>
        <div className="mx-auto flex max-w-2xl flex-col items-center rounded-2xl border border-line/50 bg-bone/30 px-6 py-16 text-center">
          <span className="inline-flex min-h-10 items-center rounded-md bg-storm px-3 text-[11px] font-bold uppercase tracking-[0.08em] text-cyan">
            404 — Jersey not found
          </span>
          <h1 className="mt-4 font-display text-[clamp(2rem,4.5vw,3rem)] uppercase leading-[0.95] tracking-tight text-ink -skew-x-6">
            This jersey is not in the shop
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
            The jersey you are looking for may have sold out, been renamed, or
            never existed. Browse the live catalogue to find your colours.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/shop"
              className="inline-flex h-11 items-center justify-center rounded-lg bg-cyan px-5 text-xs font-bold uppercase tracking-[0.08em] text-storm hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text focus-visible:ring-offset-2"
            >
              Shop all jerseys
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
