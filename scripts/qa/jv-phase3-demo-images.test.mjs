import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  DEMO_CATALOGUE_PRODUCTS,
  DEMO_FEATURED_PRODUCTS,
  DEMO_NEW_ARRIVAL_PRODUCTS,
} from "@/lib/demo-catalogue";
import { buildSitemapEntries } from "@/app/sitemap";
import {
  buildProductBreadcrumbJsonLd,
  buildProductJsonLd,
} from "@/lib/structured-data";

test("Phase 3 Demo Catalogue: all 7 WebP product image assets exist and are non-empty", () => {
  assert.equal(DEMO_FEATURED_PRODUCTS.length, 4);
  assert.equal(DEMO_NEW_ARRIVAL_PRODUCTS.length, 3);
  assert.equal(DEMO_CATALOGUE_PRODUCTS.length, 7);

  for (const product of DEMO_CATALOGUE_PRODUCTS) {
    assert.equal(product.isDemo, true);
    assert.equal(product.category, "club");
    assert.equal(product.categoryLabel, "Club Jerseys");
    assert.equal(product.priceLabel, "Price TBA (Demo)");
    assert.equal(product.availabilityLabel, "Demo Preview · Stock TBA");
    assert.ok(product.imageSrc.startsWith("/images/products/"));
    assert.ok(product.imageSrc.endsWith(".webp"));
    assert.ok(product.imageAlt.length > 10);
    assert.equal(/official|authentic|licensed|\$|89\.00/i.test(product.imageAlt), false);

    const diskPath = path.join(process.cwd(), "public", product.imageSrc.slice(1));
    assert.ok(existsSync(diskPath), `Missing WebP asset: ${diskPath}`);
    assert.ok(statSync(diskPath).size > 1024, `Asset unexpectedly small: ${diskPath}`);
  }
});

test("Phase 3 Demo Catalogue: completely excluded from sitemap.xml, Product/Offer JSON-LD, and checkout/cart", async () => {
  const sitemapSource = readFileSync(
    path.join(process.cwd(), "src/app/sitemap.ts"),
    "utf8",
  );
  assert.equal(sitemapSource.includes("demo-catalogue"), false);

  const entries = await buildSitemapEntries({
    rawUrl: "https://store.jerseyvalley.bd",
    fetchCatalogueFn: async () => ({ ok: true, products: [] }),
  });
  assert.deepEqual(
    entries.map((e) => e.url),
    ["https://store.jerseyvalley.bd/", "https://store.jerseyvalley.bd/shop"],
  );

  // Even if someone attempted to pass a demo object into JSON-LD builders, fail closed
  const demoAsProduct = {
    ...DEMO_CATALOGUE_PRODUCTS[0],
    slug: "demo-fake",
    isConceptual: true,
    priceBDT: Number.NaN,
    sizes: [],
    availability: "sold_out",
    description: "",
    season: "",
  };
  assert.equal(
    buildProductJsonLd(demoAsProduct, {
      rawUrl: "https://store.jerseyvalley.bd",
    }),
    null,
  );
  assert.equal(
    buildProductBreadcrumbJsonLd(demoAsProduct, {
      rawUrl: "https://store.jerseyvalley.bd",
    }),
    null,
  );

  // DemoProductTile must not link to /products/ or wire CartProvider
  const tileSrc = readFileSync(
    path.join(process.cwd(), "src/components/home/DemoProductTile.tsx"),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(tileSrc.includes("/products/"), false);
  assert.equal(tileSrc.includes("useCart"), false);
  assert.ok(tileSrc.includes("disabled"));
  assert.ok(tileSrc.includes("DEMO PREVIEW ONLY"));
});
