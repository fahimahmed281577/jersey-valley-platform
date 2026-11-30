import { Suspense } from "react";
import type { Metadata } from "next";
import { ShopClient } from "@/components/shop/ShopClient";
import { CatalogueUnavailablePanel } from "@/components/shop/CatalogueUnavailablePanel";
import { fetchCatalogue } from "@/lib/server/catalogue-service";
import { buildShopMetadata } from "@/lib/seo-metadata";

export const revalidate = 300;

export function generateMetadata(): Metadata {
  return buildShopMetadata();
}

export default async function ShopPage() {
  const catalogue = await fetchCatalogue();

  if (!catalogue.ok) {
    return <CatalogueUnavailablePanel />;
  }

  return (
    <Suspense fallback={<div className="min-h-[60vh] bg-white" />}>
      <ShopClient products={catalogue.products} />
    </Suspense>
  );
}
