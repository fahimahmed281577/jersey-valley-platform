import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildOrganizationJsonLd,
  buildProductBreadcrumbJsonLd,
  buildProductJsonLd,
  buildWebSiteJsonLd,
  serializeJsonLd,
} from "@/lib/structured-data";

const PROD_ORIGIN = "https://store.jerseyvalley.bd";

const REAL_PRODUCT = {
  id: "33333333-3333-4333-8333-333333333333",
  slug: "sylhet-third-2025",
  name: "Sylhet Third Jersey",
  club: "Sylhet United",
  country: "Bangladesh",
  season: "2025/26",
  category: "club",
  categoryLabel: "Club Jerseys",
  description: "Lightweight third shirt with breathable mesh panels.",
  badge: "Featured",
  priceBDT: 2100,
  imageUrl: "/images/cat-club.jpg",
  isFeatured: true,
  isNewArrival: false,
  sizes: ["M", "L"],
  soldOutSizes: ["S"],
  stockBySize: { M: 6, L: 4 },
  availability: "in_stock",
  isConceptual: false,
  colourway: {
    body: "#0F282F",
    accent: "#02EFF0",
    trim: "#FFFFFF",
    outline: "#0F282F",
    pattern: "plain",
  },
};

test("Phase 2C Domain Safety: Organization & WebSite fail closed on missing, localhost, HTTP, or invalid domains", () => {
  const disallowed = [
    "",
    "http://localhost:3000",
    "https://localhost:3000",
    "http://store.jerseyvalley.bd",
    "not-a-valid-url",
    "https://example.com",
  ];
  for (const rawUrl of disallowed) {
    assert.equal(buildOrganizationJsonLd({ rawUrl }), null);
    assert.equal(buildWebSiteJsonLd({ rawUrl }), null);
    assert.equal(buildProductBreadcrumbJsonLd(REAL_PRODUCT, { rawUrl }), null);
    assert.equal(buildProductJsonLd(REAL_PRODUCT, { rawUrl }), null);
  }
});

test("Phase 2C Organization: emits only verified fields with no fabricated logo, address, phone, or social links", () => {
  const org = buildOrganizationJsonLd({ rawUrl: PROD_ORIGIN });
  assert.ok(org);
  assert.equal(org["@context"], "https://schema.org");
  assert.equal(org["@type"], "Organization");
  assert.equal(org.name, "Jersey Valley");
  assert.equal(org.url, PROD_ORIGIN);
  assert.equal(typeof org.description, "string");
  assert.equal(org.logo, undefined);
  assert.equal(org.address, undefined);
  assert.equal(org.telephone, undefined);
  assert.equal(org.sameAs, undefined);
});

test("Phase 2C WebSite: emits verified origin and SearchAction", () => {
  const site = buildWebSiteJsonLd({ rawUrl: PROD_ORIGIN });
  assert.ok(site);
  assert.equal(site["@context"], "https://schema.org");
  assert.equal(site["@type"], "WebSite");
  assert.equal(site.name, "Jersey Valley");
  assert.equal(site.url, PROD_ORIGIN);
  assert.equal(site.inLanguage, "en");
  assert.deepEqual(site.potentialAction, {
    "@type": "SearchAction",
    target: `${PROD_ORIGIN}/shop?q={search_term_string}`,
    "query-input": "required name=search_term_string",
  });
});

test("Phase 2C BreadcrumbList: matches visible UI hierarchy and fails closed on missing/conceptual products", () => {
  assert.equal(buildProductBreadcrumbJsonLd(null, { rawUrl: PROD_ORIGIN }), null);
  assert.equal(
    buildProductBreadcrumbJsonLd(
      { ...REAL_PRODUCT, isConceptual: true },
      { rawUrl: PROD_ORIGIN },
    ),
    null,
  );

  const crumbs = buildProductBreadcrumbJsonLd(REAL_PRODUCT, {
    rawUrl: PROD_ORIGIN,
  });
  assert.ok(crumbs);
  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement, [
    {
      "@type": "ListItem",
      position: 1,
      name: "Home",
      item: `${PROD_ORIGIN}/`,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Shop",
      item: `${PROD_ORIGIN}/shop`,
    },
    {
      "@type": "ListItem",
      position: 3,
      name: "Club Jerseys",
      item: `${PROD_ORIGIN}/shop?category=club`,
    },
    {
      "@type": "ListItem",
      position: 4,
      name: "Sylhet Third Jersey",
      item: `${PROD_ORIGIN}/products/sylhet-third-2025`,
    },
  ]);
});

test("Phase 2C Product & Offer: strict real data, BDT currency, stock mapping, no ratings, no internal IDs", () => {
  assert.equal(buildProductJsonLd(null, { rawUrl: PROD_ORIGIN }), null);
  assert.equal(
    buildProductJsonLd(
      { ...REAL_PRODUCT, isConceptual: true },
      { rawUrl: PROD_ORIGIN },
    ),
    null,
  );
  assert.equal(
    buildProductJsonLd(
      { ...REAL_PRODUCT, priceBDT: Number.NaN },
      { rawUrl: PROD_ORIGIN },
    ),
    null,
  );
  assert.equal(
    buildProductJsonLd(
      { ...REAL_PRODUCT, priceBDT: -100 },
      { rawUrl: PROD_ORIGIN },
    ),
    null,
  );

  const inStock = buildProductJsonLd(REAL_PRODUCT, { rawUrl: PROD_ORIGIN });
  assert.ok(inStock);
  assert.equal(inStock["@type"], "Product");
  assert.equal(inStock.name, "Sylhet Third Jersey");
  assert.deepEqual(inStock.image, [`${PROD_ORIGIN}/images/cat-club.jpg`]);
  assert.equal(inStock.aggregateRating, undefined);
  assert.equal(inStock.review, undefined);
  assert.equal(inStock.sku, "sylhet-third-2025");
  assert.equal(JSON.stringify(inStock).includes(REAL_PRODUCT.id), false);
  assert.deepEqual(inStock.offers, {
    "@type": "Offer",
    url: `${PROD_ORIGIN}/products/sylhet-third-2025`,
    priceCurrency: "BDT",
    price: 2100,
    availability: "https://schema.org/InStock",
  });

  const noImage = buildProductJsonLd(
    { ...REAL_PRODUCT, imageUrl: null },
    { rawUrl: PROD_ORIGIN },
  );
  assert.equal(noImage?.image, undefined);

  const lowStock = buildProductJsonLd(
    { ...REAL_PRODUCT, availability: "low_stock" },
    { rawUrl: PROD_ORIGIN },
  );
  assert.equal(
    lowStock?.offers?.availability,
    "https://schema.org/LimitedAvailability",
  );

  const soldOut = buildProductJsonLd(
    { ...REAL_PRODUCT, availability: "sold_out", sizes: [] },
    { rawUrl: PROD_ORIGIN },
  );
  assert.equal(soldOut?.offers?.availability, "https://schema.org/OutOfStock");
});

test("Phase 2C Security & Placement: neutralizes script breakout and avoids duplicate schema in layout", () => {
  const malicious = {
    ...REAL_PRODUCT,
    name: 'Kit </script><script>alert("xss")</script>',
    description: "<!-- comment --> & \u2028\u2029",
  };
  const schema = buildProductJsonLd(malicious, { rawUrl: PROD_ORIGIN });
  assert.ok(schema);
  const serialized = serializeJsonLd(schema);
  assert.equal(serialized.includes("</script>"), false);
  assert.equal(serialized.includes("<script>"), false);
  assert.equal(serialized.includes("<!--"), false);
  assert.equal(serialized.includes("\u2028"), false);
  assert.equal(serialized.includes("\u2029"), false);
  assert.deepEqual(JSON.parse(serialized), schema);

  // Placement guard: storefront layout must NOT render JsonLd (avoids duplication)
  const layoutSrc = readFileSync(
    path.join(process.cwd(), "src/app/(storefront)/layout.tsx"),
    "utf8",
  );
  assert.equal(layoutSrc.includes("JsonLd"), false);
  assert.equal(layoutSrc.includes("application/ld+json"), false);

  const jsonLdSrc = readFileSync(
    path.join(process.cwd(), "src/components/seo/JsonLd.tsx"),
    "utf8",
  );
  assert.equal(jsonLdSrc.includes('"use client"'), false);
  assert.ok(jsonLdSrc.includes('type="application/ld+json"'));
});
