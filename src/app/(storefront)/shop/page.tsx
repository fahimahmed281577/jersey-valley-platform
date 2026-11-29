import { Suspense } from "react";
import type { Metadata } from "next";
import { ShopClient } from "@/components/shop/ShopClient";
import { CatalogueUnavailablePanel } from "@/components/shop/CatalogueUnavailablePanel";
import { Container } from "@/components/ui/Container";
import { fetchCatalogue } from "@/lib/server/catalogue-service";
import { buildShopMetadata } from "@/lib/seo-metadata";
import { parseShopFilterParams } from "@/lib/shop-filters";

/**
 * Catalogue data is read per request from Supabase so stock and pricing are
 * always live. Nothing is statically prerendered from a build-time snapshot.
 */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildShopMetadata();
}

type ShopPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const [catalogue, resolvedSearchParams] = await Promise.all([
    fetchCatalogue(),
    searchParams ?? Promise.resolve({}),
  ]);

  if (!catalogue.ok) {
    return <CatalogueUnavailablePanel />;
  }

  const initialFilters = parseShopFilterParams(resolvedSearchParams);

  return (
    <Suspense
      fallback={
        <div className="py-16">
          <Container>
            <p className="font-display text-2xl uppercase text-ink">
              Loading Shop...
            </p>
          </Container>
        </div>
      }
    >
      <ShopClient
        products={catalogue.products}
        initialFilters={initialFilters}
      />
    </Suspense>
  );
}
