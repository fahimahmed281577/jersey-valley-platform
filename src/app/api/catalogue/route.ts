import { NextResponse } from "next/server";
import { fetchCatalogue } from "@/lib/server/catalogue-service";
import { formatBDT } from "@/lib/money";

/**
 * GET /api/catalogue — public, read-only catalogue feed for storefront
 * client-side search (see `src/components/search/SearchOverlay.tsx`).
 * - Reads the exact same server-side catalogue service as every page
 *   (Supabase live rows, or the local demo catalogue when opted in locally).
 * - No secrets, no PII — this data is already fully public on /shop.
 * - No caching: price/stock must always reflect the live catalogue.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const catalogue = await fetchCatalogue();

  if (!catalogue.ok) {
    return NextResponse.json(
      { ok: false, error: catalogue.error },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      products: catalogue.products.map((product) => ({
        id: product.id,
        slug: product.slug,
        name: product.name,
        club: product.club,
        country: product.country,
        season: product.season,
        category: product.category,
        categoryLabel: product.categoryLabel,
        badge: product.badge,
        priceBDT: product.priceBDT,
        priceLabel: formatBDT(product.priceBDT),
        imageUrl: product.imageUrl,
        isFeatured: product.isFeatured,
        isNewArrival: product.isNewArrival,
        isConceptual: product.isConceptual,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
