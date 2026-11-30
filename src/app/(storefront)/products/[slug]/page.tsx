import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductDetailsClient } from "@/components/product/ProductDetailsClient";
import { ProductReviewsSection } from "@/components/product/ProductReviewsSection";
import { JsonLd } from "@/components/seo/JsonLd";
import { CatalogueUnavailablePanel } from "@/components/shop/CatalogueUnavailablePanel";
import { fetchApprovedProductReviews } from "@/lib/reviews-service";
import {
  buildProductMetadata,
  buildProductUnavailableMetadata,
} from "@/lib/seo-metadata";
import {
  buildProductBreadcrumbJsonLd,
  buildProductJsonLd,
} from "@/lib/structured-data";
import {
  fetchCatalogue,
  fetchCatalogueProductBySlug,
  fetchRelatedCatalogueProducts,
} from "@/lib/server/catalogue-service";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

export const revalidate = 300;

export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  try {
    const catalogue = await fetchCatalogue();
    if (!catalogue.ok) return [];
    return catalogue.products.map((product) => ({ slug: product.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await fetchCatalogueProductBySlug(slug);
  if (!result.ok) {
    return buildProductUnavailableMetadata();
  }
  if (!result.product) {
    return buildProductMetadata(null);
  }
  return buildProductMetadata(result.product);
}

export default async function ProductDetailsPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const result = await fetchCatalogueProductBySlug(slug);

  if (!result.ok) {
    return <CatalogueUnavailablePanel heading="This jersey cannot be loaded" />;
  }

  if (!result.product) {
    notFound();
  }

  const [related, approvedReviews] = await Promise.all([
    fetchRelatedCatalogueProducts(result.product, 4),
    fetchApprovedProductReviews(result.product.id),
  ]);

  return (
    <>
      <JsonLd data={buildProductBreadcrumbJsonLd(result.product)} />
      <JsonLd
        data={buildProductJsonLd(result.product, { reviews: approvedReviews })}
      />
      <ProductDetailsClient
        product={result.product}
        relatedProducts={related.ok ? related.products : []}
      />
      <ProductReviewsSection
        productId={result.product.id}
        productName={result.product.name}
        initialReviews={approvedReviews}
      />
    </>
  );
}
