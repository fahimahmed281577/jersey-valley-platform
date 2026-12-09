import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildHomepageMetadata,
  buildProductImageAlt,
  buildProductMetadata,
  buildShopMetadata,
  HOME_DESCRIPTION,
  HOME_TITLE,
  SHOP_DESCRIPTION,
  SHOP_TITLE,
} from "@/lib/seo-metadata";

const REAL_PRODUCT = {
  id: "22222222-2222-4222-8222-222222222222",
  slug: "dhaka-away-2025",
  name: "Dhaka Away Jersey",
  club: "Dhaka Athletic",
  country: "Bangladesh",
  season: "2025/26",
  category: "club",
  categoryLabel: "Club Jerseys",
  description: "",
  badge: "New Arrival",
  priceBDT: 1950,
  imageUrl: "/images/cat-club.jpg",
  isFeatured: false,
  isNewArrival: true,
  sizes: ["M", "L", "XL"],
  soldOutSizes: [],
  stockBySize: { M: 4, L: 2, XL: 1 },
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

test("Phase 2B: Homepage & Shop metadata align with Bangladesh-only search intent and concise length", () => {
  assert.ok(HOME_TITLE.includes("Bangladesh"));
  assert.ok(HOME_TITLE.length <= 65);
  assert.ok(HOME_DESCRIPTION.includes("Bangladesh"));
  assert.ok(HOME_DESCRIPTION.includes("Cash on Delivery"));
  assert.ok(HOME_DESCRIPTION.length <= 165);

  assert.ok(SHOP_TITLE.includes("Club"));
  assert.ok(SHOP_TITLE.includes("National Team"));
  assert.ok(SHOP_TITLE.includes("Retro"));
  assert.ok(SHOP_TITLE.includes("Jersey Valley"));
  assert.ok(SHOP_DESCRIPTION.includes("Bangladesh"));
  assert.ok(SHOP_DESCRIPTION.includes("Cash on Delivery"));

  // No international currency or shipping claims
  for (const text of [HOME_TITLE, HOME_DESCRIPTION, SHOP_TITLE, SHOP_DESCRIPTION]) {
    assert.equal(/\b(USD|GBP|AUD|international shipping|worldwide shipping)\b/i.test(text), false);
  }

  const home = buildHomepageMetadata({ rawUrl: "" });
  const shop = buildShopMetadata({ rawUrl: "" });
  assert.notEqual(home.openGraph?.title, shop.openGraph?.title);
  assert.notEqual(home.openGraph?.description, shop.openGraph?.description);
});

test("Phase 2B: Product image alt text and metadata use strictly real product data", () => {
  assert.equal(
    buildProductImageAlt(REAL_PRODUCT),
    "Dhaka Away Jersey Football Jersey - Jersey Valley Bangladesh",
  );
  assert.equal(
    buildProductImageAlt({
      name: "Classic 98 Kit",
      club: "",
      season: "",
      categoryLabel: "Retro Jerseys",
    }),
    "Classic 98 Kit Football Jersey - Jersey Valley Bangladesh",
  );

  const meta = buildProductMetadata(REAL_PRODUCT, {
    rawUrl: "https://store.jerseyvalley.bd",
  });
  assert.equal(meta.title, "Dhaka Away Jersey (2025/26) · ৳1950");
  assert.ok(String(meta.description).includes("Dhaka Away Jersey"));
  assert.ok(String(meta.description).includes("Dhaka Athletic"));
  assert.ok(String(meta.description).includes("Bangladesh"));
  assert.equal(
    meta.alternates?.canonical,
    "https://store.jerseyvalley.bd/products/dhaka-away-2025",
  );
});

test("Phase 2B: Homepage and Shop internal links and image references are valid", () => {
  const hero = readFileSync(
    path.join(process.cwd(), "src/components/home/Hero.tsx"),
    "utf8",
  );
  const featured = readFileSync(
    path.join(process.cwd(), "src/components/home/FeaturedSection.tsx"),
    "utf8",
  );
  const shop = readFileSync(
    path.join(process.cwd(), "src/components/shop/ShopClient.tsx"),
    "utf8",
  );

  assert.ok(hero.includes('href="/shop"'));
  assert.ok(hero.includes("quality={90}"));
  assert.equal(hero.includes("quality={92}"), false);
  // Phase 2: the homepage catalogue fallback delegates to the shared
  // CatalogFallbackCard, which links straight into the three collections.
  assert.ok(featured.includes("CatalogFallbackCard"));
  const fallback = readFileSync(
    path.join(process.cwd(), "src/components/home/CatalogFallbackCard.tsx"),
    "utf8",
  );
  assert.ok(fallback.includes('"/shop?category=club"'));
  assert.ok(fallback.includes('"/shop?category=national"'));
  assert.ok(fallback.includes('"/shop?category=retro"'));
  assert.ok(shop.includes('href="/"'));
  assert.ok(shop.includes('href="/track-order"'));

  // Verify every /images/... asset referenced in Hero, CategorySection, RetroSpotlight, WhySection exists in public/
  const filesToCheck = [
    "src/components/home/Hero.tsx",
    "src/components/home/RetroSpotlight.tsx",
    "src/components/home/WhySection.tsx",
    "src/lib/concepts.ts",
  ];
  for (const rel of filesToCheck) {
    const src = readFileSync(path.join(process.cwd(), rel), "utf8");
    const matches = src.match(/\/images\/[a-z0-9-]+\.(?:jpg|jpeg|png|webp|avif)/gi) ?? [];
    for (const imgPath of matches) {
      const full = path.join(process.cwd(), "public", imgPath.slice(1));
      assert.ok(existsSync(full), `Missing image asset referenced in ${rel}: ${imgPath}`);
    }
  }
});
