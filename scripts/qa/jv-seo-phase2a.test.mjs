import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildProductionAssetUrl,
  buildProductionCanonicalUrl,
  resolveMetadataBase,
  resolveProductionSiteUrl,
} from "@/lib/site-url";
import {
  buildHomepageMetadata,
  buildProductMetadata,
  buildShopMetadata,
} from "@/lib/seo-metadata";
import { buildRobotsConfig } from "@/app/robots";
import { buildSitemapEntries } from "@/app/sitemap";

const PROD_ORIGIN = "https://store.jerseyvalley.bd";

const REAL_PRODUCT_FIXTURE = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "sylhet-home-2025",
  name: "Sylhet Home Kit",
  club: "Sylhet United",
  country: "Bangladesh",
  season: "2025/26",
  category: "club",
  categoryLabel: "Club Jerseys",
  description: "Breathable match-day home shirt.",
  badge: "Featured",
  priceBDT: 1850,
  imageUrl: "/images/hero-player.jpg",
  isFeatured: true,
  isNewArrival: false,
  sizes: ["M", "L"],
  soldOutSizes: [],
  stockBySize: { M: 5, L: 3 },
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

function withSiteUrlEnv(value, fn) {
  const prev = process.env.NEXT_PUBLIC_SITE_URL;
  if (value === undefined) {
    delete process.env.NEXT_PUBLIC_SITE_URL;
  } else {
    process.env.NEXT_PUBLIC_SITE_URL = value;
  }
  try {
    return fn();
  } finally {
    if (prev === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = prev;
    }
  }
}

test("Site URL helper: accepts valid HTTPS production origin and fails closed on invalid/dev hosts", () => {
  assert.equal(resolveProductionSiteUrl(PROD_ORIGIN)?.origin, PROD_ORIGIN);
  assert.equal(resolveProductionSiteUrl(`${PROD_ORIGIN}/`)?.origin, PROD_ORIGIN);

  const rejected = [
    "",
    "   ",
    "http://localhost:3000",
    "https://localhost:3000",
    "http://127.0.0.1:3000",
    "https://127.0.0.1",
    "https://192.168.1.10",
    "https://10.0.0.5",
    "https://[::1]",
    "https://shop.local",
    "https://shop.internal",
    "https://shop.invalid",
    "https://example.com",
    "http://store.jerseyvalley.bd",
    "ftp://store.jerseyvalley.bd",
    "javascript:alert(1)",
    "not-a-url",
    "https://user:pass@store.jerseyvalley.bd",
    "https://store.jerseyvalley.bd/subpath",
    "https://store.jerseyvalley.bd?foo=bar",
    "https://intranet",
  ];

  for (const candidate of rejected) {
    assert.equal(
      resolveProductionSiteUrl(candidate),
      null,
      `Expected production URL helper to reject: ${candidate}`,
    );
    assert.equal(
      buildProductionCanonicalUrl("/shop", { rawUrl: candidate }),
      undefined,
      `Expected canonical URL to fail closed for: ${candidate}`,
    );
  }
});

test("Site URL helper: metadataBase allows localhost in development only and fails closed in production", () => {
  assert.equal(
    resolveMetadataBase({
      rawUrl: "http://localhost:3000",
      nodeEnv: "development",
    })?.origin,
    "http://localhost:3000",
  );
  assert.equal(
    resolveMetadataBase({
      rawUrl: "http://localhost:3000",
      nodeEnv: "production",
    }),
    undefined,
  );
  assert.equal(
    resolveMetadataBase({
      rawUrl: "",
      nodeEnv: "production",
    }),
    undefined,
  );
  assert.equal(
    resolveMetadataBase({
      rawUrl: PROD_ORIGIN,
      nodeEnv: "production",
    })?.origin,
    PROD_ORIGIN,
  );
  assert.equal(
    buildProductionAssetUrl("/images/hero-player.jpg", { rawUrl: PROD_ORIGIN }),
    `${PROD_ORIGIN}/images/hero-player.jpg`,
  );
  assert.equal(
    buildProductionAssetUrl("/images/hero-player.jpg", {
      rawUrl: "http://localhost:3000",
    }),
    undefined,
  );
});

test("robots.ts: disallows private/transactional routes and omits sitemap without verified production domain", () => {
  const noDomain = buildRobotsConfig({ rawUrl: "" });
  assert.equal(noDomain.sitemap, undefined);
  assert.deepEqual(noDomain.rules, [
    {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api", "/cart", "/checkout", "/track-order"],
    },
  ]);

  const localhostConfig = buildRobotsConfig({
    rawUrl: "http://localhost:3000",
  });
  assert.equal(localhostConfig.sitemap, undefined);

  const prodConfig = buildRobotsConfig({ rawUrl: PROD_ORIGIN });
  assert.equal(prodConfig.sitemap, `${PROD_ORIGIN}/sitemap.xml`);
});

test("sitemap.ts: fails closed when domain is missing, localhost, or invalid", async () => {
  const mockFetch = async () => ({ ok: true, products: [REAL_PRODUCT_FIXTURE] });

  assert.deepEqual(
    await buildSitemapEntries({ rawUrl: "", fetchCatalogueFn: mockFetch }),
    [],
  );
  assert.deepEqual(
    await buildSitemapEntries({
      rawUrl: "http://localhost:3000",
      fetchCatalogueFn: mockFetch,
    }),
    [],
  );
  assert.deepEqual(
    await buildSitemapEntries({
      rawUrl: "not-a-valid-url",
      fetchCatalogueFn: mockFetch,
    }),
    [],
  );
});

test("sitemap.ts: handles zero active products, real product fixture, deduplication, and conceptual exclusion", async () => {
  const zeroProducts = await buildSitemapEntries({
    rawUrl: PROD_ORIGIN,
    fetchCatalogueFn: async () => ({ ok: true, products: [] }),
  });
  assert.deepEqual(
    zeroProducts.map((e) => e.url),
    [`${PROD_ORIGIN}/`, `${PROD_ORIGIN}/shop`],
  );

  const conceptualFake = {
    ...REAL_PRODUCT_FIXTURE,
    slug: "conceptual-demo-kit",
    isConceptual: true,
  };
  const withFixtures = await buildSitemapEntries({
    rawUrl: PROD_ORIGIN,
    fetchCatalogueFn: async () => ({
      ok: true,
      products: [
        REAL_PRODUCT_FIXTURE,
        REAL_PRODUCT_FIXTURE, // duplicate slug must be deduped
        conceptualFake, // conceptual must be excluded
      ],
    }),
  });
  assert.deepEqual(
    withFixtures.map((e) => e.url),
    [
      `${PROD_ORIGIN}/`,
      `${PROD_ORIGIN}/shop`,
      `${PROD_ORIGIN}/products/sylhet-home-2025`,
    ],
  );

  // Static guard: sitemap.ts must never import src/lib/concepts.ts
  const sitemapSource = readFileSync(
    path.join(process.cwd(), "src/app/sitemap.ts"),
    "utf8",
  );
  assert.equal(sitemapSource.includes("concepts"), false);
});

test("Metadata inheritance: homepage, shop, and layout never leak localhost or homepage OG onto child routes", () => {
  const layoutSource = readFileSync(
    path.join(process.cwd(), "src/app/(storefront)/layout.tsx"),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(layoutSource.includes("http://localhost:3000"), false);
  assert.equal(layoutSource.includes("openGraph:"), false);

  const homeNoDomain = buildHomepageMetadata({ rawUrl: "" });
  const shopNoDomain = buildShopMetadata({ rawUrl: "" });
  assert.equal(homeNoDomain.alternates, undefined);
  assert.equal(homeNoDomain.openGraph?.url, undefined);
  assert.equal(homeNoDomain.openGraph?.images, undefined);
  assert.equal(shopNoDomain.alternates, undefined);
  assert.equal(shopNoDomain.openGraph?.url, undefined);
  assert.equal(shopNoDomain.openGraph?.images, undefined);
  assert.notEqual(shopNoDomain.openGraph?.title, homeNoDomain.openGraph?.title);
  assert.notEqual(
    shopNoDomain.openGraph?.description,
    homeNoDomain.openGraph?.description,
  );

  const homeProd = buildHomepageMetadata({ rawUrl: PROD_ORIGIN });
  const shopProd = buildShopMetadata({ rawUrl: PROD_ORIGIN });
  assert.equal(homeProd.alternates?.canonical, `${PROD_ORIGIN}/`);
  assert.equal(homeProd.openGraph?.url, `${PROD_ORIGIN}/`);
  assert.equal(shopProd.alternates?.canonical, `${PROD_ORIGIN}/shop`);
  assert.equal(shopProd.openGraph?.url, `${PROD_ORIGIN}/shop`);
});

test("Product metadata: uses real product info, omits invented OG images, and returns noindex for missing products", () => {
  const missing = buildProductMetadata(null, { rawUrl: PROD_ORIGIN });
  assert.equal(missing.title, "Product Not Found");
  assert.deepEqual(missing.robots, { index: false, follow: false });

  const prodNoDomain = buildProductMetadata(REAL_PRODUCT_FIXTURE, {
    rawUrl: "",
  });
  assert.equal(prodNoDomain.title, "Sylhet Home Kit (2025/26) · ৳1850");
  assert.equal(prodNoDomain.alternates, undefined);
  assert.equal(prodNoDomain.openGraph?.url, undefined);
  assert.equal(prodNoDomain.openGraph?.images, undefined);
  assert.equal(prodNoDomain.twitter?.card, "summary");

  const prodWithDomain = buildProductMetadata(REAL_PRODUCT_FIXTURE, {
    rawUrl: PROD_ORIGIN,
  });
  assert.equal(
    prodWithDomain.alternates?.canonical,
    `${PROD_ORIGIN}/products/sylhet-home-2025`,
  );
  assert.equal(
    prodWithDomain.openGraph?.url,
    `${PROD_ORIGIN}/products/sylhet-home-2025`,
  );
  assert.deepEqual(prodWithDomain.openGraph?.images, [
    {
      url: `${PROD_ORIGIN}/images/hero-player.jpg`,
      alt: "Sylhet Home Kit Football Jersey - Jersey Valley Bangladesh",
    },
  ]);
  assert.equal(prodWithDomain.twitter?.card, "summary_large_image");

  const prodNoImage = buildProductMetadata(
    { ...REAL_PRODUCT_FIXTURE, imageUrl: null },
    { rawUrl: PROD_ORIGIN },
  );
  assert.equal(prodNoImage.openGraph?.images, undefined);
  assert.equal(prodNoImage.twitter?.card, "summary");
});

test("Transactional routes declare explicit noindex, nofollow metadata", () => {
  const transactionalFiles = [
    "src/app/(storefront)/cart/page.tsx",
    "src/app/(storefront)/checkout/page.tsx",
    "src/app/(storefront)/checkout/success/page.tsx",
    "src/app/(storefront)/track-order/page.tsx",
  ];
  for (const relPath of transactionalFiles) {
    const src = readFileSync(path.join(process.cwd(), relPath), "utf8");
    assert.ok(
      src.includes("robots: { index: false, follow: false }"),
      `Expected ${relPath} to declare robots: { index: false, follow: false }`,
    );
  }
});

test("Existing Admin and API indexing protections remain intact", () => {
  const adminLayoutSource = readFileSync(
    path.join(process.cwd(), "src/app/admin/layout.tsx"),
    "utf8",
  );
  assert.ok(adminLayoutSource.includes("index: false"));
  assert.ok(adminLayoutSource.includes("follow: false"));

  const nextConfigSource = readFileSync(
    path.join(process.cwd(), "next.config.ts"),
    "utf8",
  );
  assert.ok(nextConfigSource.includes('source: "/admin/:path*"'));
  assert.ok(nextConfigSource.includes('source: "/api/:path*"'));
  assert.ok(nextConfigSource.includes('key: "X-Robots-Tag", value: "noindex, nofollow"'));
});
