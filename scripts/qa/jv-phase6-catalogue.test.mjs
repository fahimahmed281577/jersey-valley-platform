/**
 * PHASE 6 — Live Database Catalogue Integration
 *
 * Verifies the catalogue layer that turns live Supabase `products` +
 * `product_variants` rows into the storefront model, and the read-only,
 * fail-closed behaviour of every loader used by /shop and /products/[slug].
 *
 * No network, no database, no writes: global fetch is mocked and every
 * request is asserted to be a GET under /rest/v1/.
 */
import assert from "node:assert/strict";
import {
  assertNoMutation,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
  jsonResponse,
} from "./harness.mjs";

const {
  fetchCatalogue,
  fetchCatalogueProductBySlug,
  fetchRelatedCatalogueProducts,
  mapCatalogueRows,
  mapProductRow,
  CATALOGUE_ERROR_NOT_CONFIGURED,
  CATALOGUE_ERROR_UNAVAILABLE,
} = await import("@/lib/server/catalogue-service");

const {
  availabilityLabel,
  productAvailabilityLabel,
  productMetaLine,
  totalStock,
  NEUTRAL_CATALOGUE_COLOURWAY,
  LOW_STOCK_THRESHOLD,
} = await import("@/types/catalogue");

const { run, summary } = (() => {
  const runner = createRunner();
  return { run: runner.test, summary: () => runner.summary("Phase 6 catalogue") };
})();

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const ENV = { url: "https://example.supabase.co", key: FAKE_KEY };

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

function productRow(overrides = {}) {
  return {
    id: P1,
    slug: "manchester-united-2025-26-home",
    name: "Manchester United 2025/26 Home",
    club: "Manchester United",
    country: "England",
    season: "2025/26",
    category: "club",
    description: "Home kit.",
    price_bdt: 2490,
    badge: null,
    image_url: null,
    is_featured: true,
    is_new_arrival: false,
    ...overrides,
  };
}

function variantRow(overrides = {}) {
  return {
    product_id: P1,
    size: "M",
    stock_quantity: 7,
    is_available: true,
    ...overrides,
  };
}

function routeProducts(rows) {
  return {
    match: (url, method) => method === "GET" && /\/rest\/v1\/products\?/.test(url),
    respond: () => ({ status: 200, body: rows }),
  };
}

function routeVariants(rows, respond) {
  return {
    match: (url, method) =>
      method === "GET" && /\/rest\/v1\/product_variants\?/.test(url),
    respond: respond ?? (() => ({ status: 200, body: rows })),
  };
}

// ---------------------------------------------------------------------------
// 1. Row → storefront model mapping
// ---------------------------------------------------------------------------

await run("maps a product row into the storefront model with real price", async () => {
  const product = mapProductRow(
    productRow(),
    [variantRow({ size: "M", stock_quantity: 7 })],
  );
  assert.ok(product, "row should map");
  assert.equal(product.id, P1);
  assert.equal(product.slug, "manchester-united-2025-26-home");
  assert.equal(product.priceBDT, 2490);
  assert.equal(product.category, "club");
  assert.equal(product.categoryLabel, "Club Jerseys");
  assert.equal(product.isConceptual, false);
  assert.equal(product.country, "England");
  assert.deepEqual(product.colourway, NEUTRAL_CATALOGUE_COLOURWAY);
});

await run("derives sellable sizes from variants in S→XXXL order", async () => {
  const product = mapProductRow(productRow(), [
    variantRow({ size: "XL", stock_quantity: 2 }),
    variantRow({ size: "S", stock_quantity: 4 }),
    variantRow({ size: "M", stock_quantity: 1 }),
  ]);
  assert.deepEqual([...product.sizes], ["S", "M", "XL"]);
  assert.deepEqual(product.stockBySize, { S: 4, M: 1, XL: 2 });
  assert.equal(totalStock(product), 7);
});

await run("excludes unavailable variants and flags zero-stock sizes as sold out", async () => {
  const product = mapProductRow(productRow(), [
    variantRow({ size: "M", stock_quantity: 3 }),
    variantRow({ size: "L", stock_quantity: 0 }),
    variantRow({ size: "XXL", stock_quantity: 9, is_available: false }),
  ]);
  assert.deepEqual([...product.sizes], ["M"], "only available + stocked sizes");
  assert.deepEqual([...product.soldOutSizes], ["L"], "available but empty");
  assert.equal(
    Object.prototype.hasOwnProperty.call(product.stockBySize, "XXL"),
    false,
    "unavailable variant must not leak into stock map",
  );
});

await run("computes in_stock / low_stock / sold_out availability", async () => {
  const many = mapProductRow(productRow(), [
    variantRow({ size: "M", stock_quantity: LOW_STOCK_THRESHOLD + 1 }),
  ]);
  const few = mapProductRow(productRow(), [
    variantRow({ size: "M", stock_quantity: LOW_STOCK_THRESHOLD }),
  ]);
  const none = mapProductRow(productRow(), []);
  assert.equal(many.availability, "in_stock");
  assert.equal(few.availability, "low_stock");
  assert.equal(none.availability, "sold_out");
  assert.equal(productAvailabilityLabel(many), "In Stock");
  assert.equal(productAvailabilityLabel(few), "Low Stock");
  assert.equal(productAvailabilityLabel(none), "Sold Out");
  assert.equal(availabilityLabel("sold_out"), "Sold Out");
});

await run("treats empty image_url / country / description as absent", async () => {
  const product = mapProductRow(
    productRow({ image_url: "   ", country: "", description: null }),
  );
  assert.equal(product.imageUrl, null);
  assert.equal(product.country, "");
  assert.equal(product.description, "");
  assert.equal(productMetaLine(product), "Manchester United · 2025/26");
});

await run("keeps root-relative image paths untouched", async () => {
  const product = mapProductRow(
    productRow({ image_url: "/images/products/example.webp" }),
  );
  assert.equal(product.imageUrl, "/images/products/example.webp");
});

await run("derives a badge from real flags when the column is empty", async () => {
  const newArrival = mapProductRow(
    productRow({ badge: null, is_new_arrival: true, is_featured: false }),
  );
  const featured = mapProductRow(productRow({ badge: null, is_featured: true }));
  const plain = mapProductRow(
    productRow({ badge: null, is_featured: false, is_new_arrival: false }),
  );
  const explicit = mapProductRow(productRow({ badge: "Retro Drop" }));
  assert.equal(newArrival.badge, "New Arrival");
  assert.equal(featured.badge, "Featured");
  assert.equal(plain.badge, "Club Jerseys");
  assert.equal(explicit.badge, "Retro Drop");
});

await run("rejects malformed rows instead of inventing data", async () => {
  const invalid = [
    productRow({ id: "" }),
    productRow({ slug: "" }),
    productRow({ name: "" }),
    productRow({ club: "" }),
    productRow({ category: "training" }),
    productRow({ price_bdt: null }),
    productRow({ price_bdt: -1 }),
    productRow({ price_bdt: "abc" }),
  ];
  for (const row of invalid) {
    assert.equal(mapProductRow(row), null, `row should be rejected: ${JSON.stringify(row.id + row.price_bdt)}`);
  }
  assert.equal(mapCatalogueRows(invalid).length, 0);
});

await run("ignores variants belonging to other products", async () => {
  const product = mapProductRow(productRow(), [
    variantRow({ product_id: P1, size: "M", stock_quantity: 5 }),
    variantRow({ product_id: P2, size: "L", stock_quantity: 50 }),
  ]);
  assert.deepEqual([...product.sizes], ["M"]);
  assert.equal(totalStock(product), 5);
});

// ---------------------------------------------------------------------------
// 2. Loader behaviour: live reads only, empty vs failure separation
// ---------------------------------------------------------------------------

await run("fetchCatalogue reads only active products and their variants", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    const calls = installFetchMock([
      routeProducts([
        productRow(),
        productRow({ id: P2, slug: "b", name: "B", is_featured: false }),
      ]),
      routeVariants([variantRow({ size: "M", stock_quantity: 5 })]),
    ]);
    const result = await fetchCatalogue();
    assert.equal(result.ok, true);
    assert.equal(result.products.length, 2);
    assert.equal(calls.length, 2, "one products read + one variants read");
    assert.match(calls[0].url, /is_active=eq\.true/);
    assert.match(calls[0].url, /order=is_featured\.desc/);
    assert.match(calls[1].url, /product_id=in\.\(/);
    assertNoMutation(calls);
  } finally {
    restore();
  }
});

await run("fetchCatalogue returns an empty list without inventing products", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    const calls = installFetchMock([routeProducts([])]);
    const result = await fetchCatalogue();
    assert.deepEqual(result, { ok: true, products: [] });
    assert.equal(calls.length, 1, "no variants request for an empty catalogue");
  } finally {
    restore();
  }
});

await run("fetchCatalogue reports failure separately from an empty catalogue", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    installFetchMock([
      {
        match: (url, method) => method === "GET" && /\/products\?/.test(url),
        respond: () => ({ status: 500, body: { code: "42P01", message: "boom" } }),
      },
    ]);
    const result = await fetchCatalogue();
    assert.deepEqual(result, { ok: false, error: CATALOGUE_ERROR_UNAVAILABLE });
  } finally {
    restore();
  }
});

await run("variant read failure fails the whole catalogue (no partial data)", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    installFetchMock([
      routeProducts([productRow()]),
      routeVariants(null, () => ({ status: 503, body: { message: "down" } })),
    ]);
    const result = await fetchCatalogue();
    assert.deepEqual(result, { ok: false, error: CATALOGUE_ERROR_UNAVAILABLE });
  } finally {
    restore();
  }
});

await run("unconfigured Supabase reports not_configured, never concepts", async () => {
  const restore = withSupabaseEnv(null);
  try {
    const calls = installFetchMock([]);
    const result = await fetchCatalogue();
    assert.deepEqual(result, {
      ok: false,
      error: CATALOGUE_ERROR_NOT_CONFIGURED,
    });
    assert.equal(calls.length, 0, "no request without credentials");
  } finally {
    restore();
  }
});

await run("network failure is reported as unavailable", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    globalThis.fetch = async () => {
      throw new Error("ECONNREFUSED");
    };
    const errors = captureServerErrors();
    try {
      const result = await fetchCatalogue();
      assert.deepEqual(result, {
        ok: false,
        error: CATALOGUE_ERROR_UNAVAILABLE,
      });
      const logged = errors.lines.join(" | ");
      assert.equal(logged.includes(FAKE_KEY), false, "key must never be logged");
    } finally {
      errors.restore();
    }
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 3. Single product lookup
// ---------------------------------------------------------------------------

await run("fetchCatalogueProductBySlug returns the mapped product", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    const calls = installFetchMock([
      routeProducts([productRow()]),
      routeVariants([variantRow({ size: "L", stock_quantity: 2 })]),
    ]);
    const result = await fetchCatalogueProductBySlug("Manchester-United-2025-26-HOME");
    assert.equal(result.ok, true);
    assert.equal(result.product.slug, "manchester-united-2025-26-home");
    assert.deepEqual([...result.product.sizes], ["L"]);
    assert.match(calls[0].url, /slug=eq\.manchester-united-2025-26-home/);
    assert.match(calls[0].url, /is_active=eq\.true/, "inactive slugs are not readable");
    assert.match(calls[0].url, /limit=1/);
    assertNoMutation(calls);
  } finally {
    restore();
  }
});

await run("unknown or inactive slug returns null without throwing", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    installFetchMock([routeProducts([])]);
    const result = await fetchCatalogueProductBySlug("does-not-exist");
    assert.deepEqual(result, { ok: true, product: null });
  } finally {
    restore();
  }
});

await run("rejects unsafe or malformed slugs before any query", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    const calls = installFetchMock([]);
    for (const slug of ["", " ", "*", "../etc/passwd", "a/b", "UPPER CASE!", "x".repeat(200)]) {
      const result = await fetchCatalogueProductBySlug(slug);
      assert.deepEqual(result, { ok: true, product: null }, `slug rejected: ${slug}`);
    }
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

await run("slug lookup failure is surfaced as an error, not a 404", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    installFetchMock([
      {
        match: (url, method) => method === "GET" && /\/products\?/.test(url),
        respond: () => jsonResponse(500, { message: "boom" }),
      },
    ]);
    const result = await fetchCatalogueProductBySlug("some-jersey");
    assert.deepEqual(result, { ok: false, error: CATALOGUE_ERROR_UNAVAILABLE });
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 4. Related products
// ---------------------------------------------------------------------------

await run("related products exclude the current item and prefer same category", async () => {
  const restore = withSupabaseEnv(ENV);
  try {
    const rows = [
      productRow({ id: P1, slug: "current", name: "Current", category: "club" }),
      productRow({ id: P2, slug: "club-two", name: "Club Two", category: "club" }),
      productRow({
        id: "33333333-3333-4333-8333-333333333333",
        slug: "retro-one",
        name: "Retro One",
        category: "retro",
      }),
    ];
    installFetchMock([
      routeProducts(rows),
      routeVariants([variantRow({ size: "M", stock_quantity: 4 })]),
    ]);
    const current = mapProductRow(rows[0], [
      variantRow({ size: "M", stock_quantity: 4 }),
    ]);
    const related = await fetchRelatedCatalogueProducts(current, 4);
    assert.equal(related.ok, true);
    assert.equal(related.products.length, 2);
    assert.equal(
      related.products[0].category,
      "club",
      "same-category product comes first",
    );
    assert.equal(
      related.products.some((p) => p.id === current.id),
      false,
      "current product excluded",
    );
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 5. Sanitisation
// ---------------------------------------------------------------------------

await run("database errors never leak credentials into server logs", async () => {
  const restore = withSupabaseEnv(ENV);
  const errors = captureServerErrors();
  try {
    installFetchMock([
      {
        match: (url, method) => method === "GET" && /\/products\?/.test(url),
        respond: () =>
          jsonResponse(400, {
            code: "42703",
            message: "column products.secret does not exist",
          }),
      },
    ]);
    await fetchCatalogue();
    const logged = errors.lines.join(" | ");
    assert.equal(logged.includes(FAKE_KEY), false, "service key must never be logged");
    assert.equal(logged.includes("Bearer"), false, "auth header must never be logged");
  } finally {
    errors.restore();
    restore();
  }
});

summary();
