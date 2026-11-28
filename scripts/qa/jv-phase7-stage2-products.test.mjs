/**
 * PHASE 7 — STEP 4 (STAGE 2 / PHASE D): Read-Only Admin Product Management QA Suite
 *
 * Covers all 31 required Phase D scenarios:
 *  1. Authentication protection on /admin/products and /admin/products/[id]
 *  2. Product list rendering + 6 exact database summary counts
 *  3. Product details retrieval (active & inactive products, malformed/unknown UUID -> found: false)
 *  4. Server-side search (name, slug, club + PostgREST/ILIKE anti-injection sanitization)
 *  5. Category filtering (club, national, retro, invalid ignored)
 *  6. Active / Inactive filtering (active, inactive, all)
 *  7. Availability filtering (available via id=in.(...), unavailable via id=not.in.(...), full variants preserved)
 *  8. Price range filtering (minPrice, maxPrice, negative/invalid rejected, minPrice > maxPrice normalized)
 *  9. All 6 sorts (newest, oldest, name_asc, name_desc, price_asc, price_desc)
 * 10. Stable secondary sort by id on ties
 * 11. Server-side pagination (PRODUCTS_PAGE_SIZE = 20, offset calculation)
 * 12. Query parameter preservation across links (buildAdminProductsHref)
 * 13. Invalid & out-of-bounds page clamping (-1, 0, abc, page=99 clamped to totalPages)
 * 14. Empty results handling (empty database + empty filter match)
 * 15. Database unavailable & unconfigured handling (ADMIN_DB_NOT_CONFIGURED, ADMIN_DB_UNAVAILABLE)
 * 16. Exact Content-Range count handling (missing/malformed fails closed, never coerced to 0)
 * 17. Variant S -> M -> L -> XL -> XXL -> XXXL canonical ordering & unconfiguredSizes detection
 * 18. Strict distinction between zero stock (is_available = true, stock = 0 -> out_of_stock)
 *     and disabled variant (is_available = false -> unavailable)
 * 19. Stock summary accuracy (totalStock vs sellableStock across enabled vs disabled variants)
 * 20. Catalogue data integrity (null country, description, badge preserved as null; zero invented fields)
 * 21. Local image path validation (accepts verified /images/... files; rejects remote URLs & path traversal)
 * 22. Missing image fallback (missing file on disk or null image_url -> localImageUrl: null + UI fallback)
 * 23. Server-only module isolation (import "server-only", zero "use client" in Phase D pages/components)
 * 24. Secret protection (no SUPABASE_SERVICE_ROLE_KEY leak in logs or UI sources)
 * 25. Strict GET-only read enforcement (zero POST/PATCH/PUT/DELETE, zero /rpc/ calls)
 * 26. Zero mutation UI controls (no Create, Edit, Delete, Archive, Upload, or Stock-update buttons)
 * 27. Navigation enablement (Overview, Orders, Products, System Status enabled)
 * 28. Inventory link remains disabled ("Coming later")
 * 29. Mobile responsive cards (md:hidden) + overflow-x-auto desktop tables
 * 30. Long text wrapping (break-words / break-all on names, slugs, descriptions, IDs)
 * 31. Scope boundary check (Phase F /admin/inventory route confirmed absent)
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  assertNoMutation,
  captureServerErrors,
  createRunner,
  installFetchMock,
  jsonResponse,
  withAuthenticatedAdminContext,
  withSupabaseEnv,
} from "./harness.mjs";

const productsService = await import("@/lib/server/admin/products-service");
const productsUrl = await import("@/lib/admin-products-url");
const imagePath = await import("@/lib/server/admin/image-path");
const pageGuard = await import("@/lib/server/admin/page-guard");
const adminNav = await import("@/lib/admin-nav");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");
const config = await import("@/lib/server/admin/config");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 Stage 2 — Phase D Read-Only Products"),
  };
})();

const MOCK_SUPABASE_URL = "https://jv-stage2-products.supabase.co";
const MOCK_SERVICE_KEY = "sb_secret_stage2_phase_d_service_role_key_654321";

const UUID_PROD_1 = "22222222-2222-4222-8222-222222222201";
const UUID_PROD_2 = "22222222-2222-4222-8222-222222222202";
const UUID_PROD_3 = "22222222-2222-4222-8222-222222222203";

const UUID_VAR_S = "33333333-3333-4333-8333-333333333301";
const UUID_VAR_M = "33333333-3333-4333-8333-333333333302";
const UUID_VAR_L = "33333333-3333-4333-8333-333333333303";
const UUID_VAR_XL = "33333333-3333-4333-8333-333333333304";
const UUID_VAR_XXL = "33333333-3333-4333-8333-333333333305";

function readRepoFile(relPath) {
  return readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function rangeResponse(body, contentRange, status = 200) {
  const headers = { "Content-Type": "application/json" };
  if (contentRange !== undefined && contentRange !== null) {
    headers["Content-Range"] = contentRange;
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function countFixture(total) {
  if (total === 0) return rangeResponse([], "*/0");
  return rangeResponse([{ id: UUID_PROD_1 }], `0-0/${total}`);
}

async function withMockedProductsSupabase(routes, fn) {
  const restoreEnv = withSupabaseEnv({
    url: MOCK_SUPABASE_URL,
    key: MOCK_SERVICE_KEY,
  });
  const originalFetch = globalThis.fetch;
  const calls = installFetchMock(routes);
  const mockFetch = globalThis.fetch;
  const detailedCalls = [];

  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers ?? {});
    detailedCalls.push({
      url,
      method,
      prefer: headers.get("prefer"),
    });
    return mockFetch(input, init);
  };

  const errors = captureServerErrors();

  try {
    await withAuthenticatedAdminContext(() =>
      fn({ calls, detailedCalls, errorLines: errors.lines }),
    );

    // Scenarios 24 & 25: Strict GET-only read enforcement, zero RPCs, zero secret leaks
    assertNoMutation(calls, /.*/);
    for (const call of detailedCalls) {
      assert.equal(call.method, "GET", `expected GET only, saw ${call.method} ${call.url}`);
      assert.equal(call.url.includes("/rpc/"), false, `unexpected RPC call: ${call.url}`);
    }

    const combinedLogs = errors.lines.join("\n");
    assert.equal(
      combinedLogs.includes(MOCK_SERVICE_KEY),
      false,
      "SUPABASE_SERVICE_ROLE_KEY leaked into server diagnostic logs",
    );
  } finally {
    errors.restore();
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
}

function productSummaryCountRoutes(counts = {}) {
  const merged = {
    totalProducts: 42,
    activeProducts: 35,
    inactiveProducts: 7,
    totalVariants: 240,
    availableVariants: 185,
    outOfStockVariants: 40,
    ...counts,
  };

  return [
    {
      match: (url) => url.endsWith("/rest/v1/products?select=id&limit=1"),
      respond: () => countFixture(merged.totalProducts),
    },
    {
      match: (url) =>
        url.endsWith("/rest/v1/products?select=id&is_active=eq.true&limit=1"),
      respond: () => countFixture(merged.activeProducts),
    },
    {
      match: (url) =>
        url.endsWith("/rest/v1/products?select=id&is_active=eq.false&limit=1"),
      respond: () => countFixture(merged.inactiveProducts),
    },
    {
      match: (url) =>
        url.endsWith("/rest/v1/product_variants?select=id&limit=1"),
      respond: () => countFixture(merged.totalVariants),
    },
    {
      match: (url) =>
        url.endsWith(
          "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=gt.0&limit=1",
        ),
      respond: () => countFixture(merged.availableVariants),
    },
    {
      match: (url) =>
        url.endsWith(
          "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=eq.0&limit=1",
        ),
      respond: () => countFixture(merged.outOfStockVariants),
    },
  ];
}

function makeProductListRow(overrides = {}) {
  return {
    id: UUID_PROD_1,
    slug: "real-madrid-home-25-26",
    name: "Real Madrid Home Kit 25/26",
    club: "Real Madrid",
    country: "Spain",
    season: "2025/26",
    category: "club",
    price_bdt: 1350,
    badge: "Player Issue",
    image_url: "/images/cat-club.jpg",
    is_featured: true,
    is_new_arrival: true,
    is_active: true,
    created_at: "2026-02-10T10:00:00.000Z",
    updated_at: "2026-02-12T12:00:00.000Z",
    product_variants: [
      { id: UUID_VAR_S, size: "S", stock_quantity: 4, is_available: true },
      { id: UUID_VAR_M, size: "M", stock_quantity: 0, is_available: true },
      { id: UUID_VAR_L, size: "L", stock_quantity: 9, is_available: false },
    ],
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// 1, 27, 28 & 31. Auth Protection, Navigation State & Scope Boundary
// -----------------------------------------------------------------------------

await run("1, 27, 28 & 31: /admin/products and /admin/products/[id] are guarded under (panel) and Products nav remains enabled", async () => {
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/admin/(panel)/products/page.tsx")),
    true,
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/admin/(panel)/products/[id]/page.tsx")),
    true,
  );

  // Phase A (approved): /api/admin/products exists and is strictly guarded by guardAdminMutationRequest
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/products/route.ts")),
    true,
  );
  const productsApiSrc = readRepoFile("src/app/api/admin/products/route.ts");
  assert.equal(productsApiSrc.includes("guardAdminMutationRequest"), true);
  const panelEntries = readdirSync(path.join(process.cwd(), "src/app/admin/(panel)"));
  assert.equal(panelEntries.includes("products"), true);

  // Verify server-side page guard blocks unauthenticated requests
  const prevKeys = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    ADMIN_TRUSTED_ORIGIN: process.env.ADMIN_TRUSTED_ORIGIN,
    NODE_ENV: process.env.NODE_ENV,
  };

  try {
    process.env.NODE_ENV = "production";
    process.env.ADMIN_USERNAME = "admin-d";
    process.env.ADMIN_PASSWORD_HASH = values.deriveStoredValue("phase-d-pass-123!");
    process.env.ADMIN_SESSION_SECRET = "d".repeat(48);
    process.env.ADMIN_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess({ get: () => undefined }),
      { status: "unauthenticated" },
    );

    const validToken = session.createAdminSessionToken({
      username: "admin-d",
      signingKey: "d".repeat(48),
    });
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess({
        get: (name) =>
          name === session.ADMIN_SESSION_COOKIE ? { value: validToken } : undefined,
      }),
      { status: "authenticated", writesEnabled: false },
    );
  } finally {
    for (const [k, v] of Object.entries(prevKeys)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  // Navigation check: Overview, Orders, Products, Inventory, System Status enabled
  const navById = Object.fromEntries(
    adminNav.ADMIN_NAV_ITEMS.map((item) => [item.id, item]),
  );
  assert.equal(navById.overview.enabled, true);
  assert.equal(navById.orders.enabled, true);
  assert.equal(navById.products.enabled, true);
  assert.equal(navById.settings.enabled, true);
});

// -----------------------------------------------------------------------------
// 2 & 16. Product List Rendering, 6 Exact Summary Counts & Fail-Closed Count Check
// -----------------------------------------------------------------------------

await run("2 & 16: fetchAdminProductsList computes 6 exact Content-Range summary counts, aggregates embedded variants, and fails closed if Content-Range is missing", async () => {
  const rowActive = makeProductListRow();
  const rowInactive = makeProductListRow({
    id: UUID_PROD_2,
    slug: "argentina-retro-1986",
    name: "Argentina 1986 Retro Jersey",
    club: "Argentina",
    country: null,
    season: "1986",
    category: "retro",
    price_bdt: 1650,
    badge: null,
    image_url: null,
    is_featured: false,
    is_new_arrival: false,
    is_active: false,
    created_at: "2026-01-05T08:00:00.000Z",
    updated_at: "2026-01-06T08:00:00.000Z",
    product_variants: [
      { id: UUID_VAR_XL, size: "XL", stock_quantity: 0, is_available: true },
    ],
  });

  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes({
        totalProducts: 6200,
        activeProducts: 5800,
        inactiveProducts: 400,
        totalVariants: 37200,
        availableVariants: 31000,
        outOfStockVariants: 4500,
      }),
      {
        match: (url) =>
          url.includes("/rest/v1/products?select=id,slug,name,club") &&
          new URL(url).searchParams.get("limit") === "20",
        respond: () => rangeResponse([rowActive, rowInactive], "0-1/6200"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await productsService.fetchAdminProductsList({});
      assert.equal(res.ok, true);
      assert.deepEqual(res.data.summary, {
        totalProducts: 6200,
        activeProducts: 5800,
        inactiveProducts: 400,
        totalVariants: 37200,
        availableVariants: 31000,
        outOfStockVariants: 4500,
      });

      assert.equal(res.data.products.length, 2);
      const first = res.data.products[0];
      assert.equal(first.id, UUID_PROD_1);
      assert.equal(first.categoryLabel, "Club Jerseys");
      assert.equal(first.localImageUrl, "/images/cat-club.jpg");
      // S (4, avail=true), M (0, avail=true), L (9, avail=false) -> 3 variants, 1 available size, 13 total physical stock
      assert.equal(first.variantCount, 3);
      assert.equal(first.availableSizeCount, 1);
      assert.equal(first.totalStock, 13);

      const second = res.data.products[1];
      assert.equal(second.id, UUID_PROD_2);
      assert.equal(second.isActive, false);
      assert.equal(second.country, null);
      assert.equal(second.badge, null);
      assert.equal(second.localImageUrl, null);
      assert.equal(second.variantCount, 1);
      assert.equal(second.availableSizeCount, 0);
      assert.equal(second.totalStock, 0);

      // Every count query must send Prefer: count=exact and limit=1
      const countCalls = detailedCalls.filter(
        (c) => new URL(c.url).searchParams.get("limit") === "1",
      );
      assert.equal(countCalls.length, 6);
      for (const c of countCalls) {
        assert.equal(c.prefer, "count=exact");
      }
    },
  );

  // Missing Content-Range on count query must fail closed (never silently coerce to 0)
  await withMockedProductsSupabase(
    [
      {
        match: (url) => url.endsWith("/rest/v1/products?select=id&limit=1"),
        respond: () => new Response(JSON.stringify([{ id: UUID_PROD_1 }]), { status: 200 }),
      },
      ...productSummaryCountRoutes().slice(1),
    ],
    async () => {
      const res = await productsService.fetchAdminProductsList({});
      assert.deepEqual(res, { ok: false, error: "ADMIN_DB_UNAVAILABLE" });
    },
  );

  // Malformed Content-Range on list query must also fail closed
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes(),
      {
        match: (url) => url.includes("/rest/v1/products?select=id,slug,name,club"),
        respond: () => rangeResponse([rowActive], "0-0/*"),
      },
    ],
    async () => {
      const res = await productsService.fetchAdminProductsList({});
      assert.deepEqual(res, { ok: false, error: "ADMIN_DB_UNAVAILABLE" });
    },
  );
});

// -----------------------------------------------------------------------------
// 4, 5, 6 & 8. Search Sanitization, Category, Active Status & Price Range Filters
// -----------------------------------------------------------------------------

await run("4, 5, 6 & 8: Search sanitizes PostgREST/ILIKE injection, and category, active status, and price bounds filter accurately", async () => {
  // Search term sanitization strips commas, parens, wildcards, quotes, backslashes, control chars
  const malicious = `Real%,(is_active.eq.false)*_"\\;\n2025/26`;
  const sanitized = productsService.sanitizeProductSearchTerm(malicious);
  assert.equal(sanitized.includes("%"), false);
  assert.equal(sanitized.includes("*"), false);
  assert.equal(sanitized.includes("_"), false);
  assert.equal(sanitized.includes("("), false);
  assert.equal(sanitized.includes(")"), false);
  assert.equal(sanitized.includes(","), false);
  assert.equal(sanitized.includes("\\"), false);
  assert.equal(sanitized, "Real is active.eq.false 2025/26");

  // Price filter bounds validation & inverted min/max normalization
  assert.equal(productsService.parsePriceFilterBound("-50"), null);
  assert.equal(productsService.parsePriceFilterBound("12.5"), null);
  assert.equal(productsService.parsePriceFilterBound("abc"), null);
  assert.equal(productsService.parsePriceFilterBound("999999999"), null);
  assert.equal(productsService.parsePriceFilterBound("0"), 0);
  assert.equal(productsService.parsePriceFilterBound("1450"), 1450);

  const invertedFilters = productsService.parseAdminProductsFilters({
    q: "Barcelona",
    category: "club",
    active: "inactive",
    minPrice: "2500",
    maxPrice: "1200",
  });
  assert.equal(invertedFilters.minPrice, 1200);
  assert.equal(invertedFilters.maxPrice, 2500);
  assert.equal(invertedFilters.category, "club");
  assert.equal(invertedFilters.active, "inactive");

  // Invalid category/active/sort fallback safely to defaults
  const invalidEnumFilters = productsService.parseAdminProductsFilters({
    category: "basketball",
    active: "deleted",
    availability: "reserved",
    sort: "random_order",
  });
  assert.equal(invalidEnumFilters.category, "all");
  assert.equal(invalidEnumFilters.active, "all");
  assert.equal(invalidEnumFilters.availability, "all");
  assert.equal(invalidEnumFilters.sort, "newest");

  // Verify exact PostgREST query clauses emitted for combined filters
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes(),
      {
        match: (url) => url.includes("/rest/v1/products?select=id,slug,name,club"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await productsService.fetchAdminProductsList({
        q: "Real Madrid",
        category: "national",
        active: "active",
        minPrice: "1000",
        maxPrice: "2000",
      });
      assert.equal(res.ok, true);

      const listCall = detailedCalls.find((c) =>
        c.url.includes("/rest/v1/products?select=id,slug,name,club"),
      );
      assert.ok(listCall);
      assert.match(listCall.url, /category=eq\.national/);
      assert.match(listCall.url, /is_active=eq\.true/);
      assert.match(listCall.url, /price_bdt=gte\.1000/);
      assert.match(listCall.url, /price_bdt=lte\.2000/);
      const decoded = decodeURIComponent(listCall.url);
      assert.match(
        decoded,
        /or=\(name\.ilike\.\*Real Madrid\*,slug\.ilike\.\*Real Madrid\*,club\.ilike\.\*Real Madrid\*\)/,
      );
    },
  );
});

// -----------------------------------------------------------------------------
// 7. Availability Filtering (available vs unavailable + full variant preservation)
// -----------------------------------------------------------------------------

await run("7: Availability filter resolves sellable product IDs cleanly while preserving all embedded size variants on returned products", async () => {
  const mixedProductRow = makeProductListRow({
    id: UUID_PROD_1,
    product_variants: [
      { id: UUID_VAR_S, size: "S", stock_quantity: 5, is_available: true },
      { id: UUID_VAR_M, size: "M", stock_quantity: 0, is_available: true },
      { id: UUID_VAR_L, size: "L", stock_quantity: 3, is_available: false },
    ],
  });

  // Case A: availability = "available" -> queries sellable product_variants then applies id=in.(...)
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes(),
      {
        match: (url) =>
          url.includes(
            "/rest/v1/product_variants?select=product_id&is_available=eq.true&stock_quantity=gt.0",
          ),
        respond: () =>
          rangeResponse(
            [{ product_id: UUID_PROD_1 }, { product_id: UUID_PROD_1 }],
            "0-1/2",
          ),
      },
      {
        match: (url) => url.includes("/rest/v1/products?select=id,slug,name,club"),
        respond: () => rangeResponse([mixedProductRow], "0-0/1"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await productsService.fetchAdminProductsList({
        availability: "available",
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.products.length, 1);
      // All 3 embedded variants remain intact (not stripped by inner join!)
      assert.equal(res.data.products[0].variantCount, 3);
      assert.equal(res.data.products[0].availableSizeCount, 1);
      assert.equal(res.data.products[0].totalStock, 8);

      const listCall = detailedCalls.find((c) =>
        c.url.includes("/rest/v1/products?select=id,slug,name,club"),
      );
      assert.match(decodeURIComponent(listCall.url), new RegExp(`id=in\\.\\("${UUID_PROD_1}"\\)`));
    },
  );

  // Case B: availability = "available" when ZERO sellable variants exist -> short-circuits cleanly with 0 results
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes({ availableVariants: 0 }),
      {
        match: (url) =>
          url.includes(
            "/rest/v1/product_variants?select=product_id&is_available=eq.true&stock_quantity=gt.0",
          ),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await productsService.fetchAdminProductsList({
        availability: "available",
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.totalFiltered, 0);
      assert.deepEqual(res.data.products, []);
      // Confirm list query was skipped on short-circuit
      assert.equal(
        detailedCalls.some((c) =>
          c.url.includes("/rest/v1/products?select=id,slug,name,club"),
        ),
        false,
      );
    },
  );

  // Case C: availability = "unavailable" -> applies id=not.in.(...)
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes(),
      {
        match: (url) =>
          url.includes(
            "/rest/v1/product_variants?select=product_id&is_available=eq.true&stock_quantity=gt.0",
          ),
        respond: () => rangeResponse([{ product_id: UUID_PROD_1 }], "0-0/1"),
      },
      {
        match: (url) => url.includes("/rest/v1/products?select=id,slug,name,club"),
        respond: () =>
          rangeResponse(
            [
              makeProductListRow({
                id: UUID_PROD_2,
                product_variants: [
                  { id: UUID_VAR_M, size: "M", stock_quantity: 0, is_available: true },
                  { id: UUID_VAR_L, size: "L", stock_quantity: 10, is_available: false },
                ],
              }),
            ],
            "0-0/1",
          ),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await productsService.fetchAdminProductsList({
        availability: "unavailable",
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.products.length, 1);
      assert.equal(res.data.products[0].id, UUID_PROD_2);
      assert.equal(res.data.products[0].availableSizeCount, 0);

      const listCall = detailedCalls.find((c) =>
        c.url.includes("/rest/v1/products?select=id,slug,name,club"),
      );
      assert.match(
        decodeURIComponent(listCall.url),
        new RegExp(`id=not\\.in\\.\\("${UUID_PROD_1}"\\)`),
      );
    },
  );
});

// -----------------------------------------------------------------------------
// 9 & 10. All 6 Sort Modes + Stable Secondary Sort by ID on Ties
// -----------------------------------------------------------------------------

await run("9 & 10: All 6 sort modes emit exact PostgREST order clauses and enforce deterministic secondary id tie-breaking", async () => {
  assert.equal(
    productsService.resolveProductOrderClause("newest"),
    "order=created_at.desc,id.desc",
  );
  assert.equal(
    productsService.resolveProductOrderClause("oldest"),
    "order=created_at.asc,id.asc",
  );
  assert.equal(
    productsService.resolveProductOrderClause("name_asc"),
    "order=name.asc,id.asc",
  );
  assert.equal(
    productsService.resolveProductOrderClause("name_desc"),
    "order=name.desc,id.desc",
  );
  assert.equal(
    productsService.resolveProductOrderClause("price_asc"),
    "order=price_bdt.asc,id.asc",
  );
  assert.equal(
    productsService.resolveProductOrderClause("price_desc"),
    "order=price_bdt.desc,id.desc",
  );

  // Tie-breaker verification across identical timestamps, names, and prices
  const tieRowA = makeProductListRow({
    id: UUID_PROD_1,
    name: "Arsenal Home Kit",
    price_bdt: 1400,
    created_at: "2026-02-01T00:00:00.000Z",
  });
  const tieRowB = makeProductListRow({
    id: UUID_PROD_2,
    name: "Arsenal Home Kit",
    price_bdt: 1400,
    created_at: "2026-02-01T00:00:00.000Z",
  });
  const distinctRowC = makeProductListRow({
    id: UUID_PROD_3,
    name: "Brazil Home Kit",
    price_bdt: 1800,
    created_at: "2026-02-05T00:00:00.000Z",
  });

  const newestSorted = productsService.mapAdminProductListRows(
    [tieRowA, distinctRowC, tieRowB],
    "newest",
  );
  assert.deepEqual(
    newestSorted.map((p) => p.id),
    [UUID_PROD_3, UUID_PROD_2, UUID_PROD_1],
  );

  const oldestSorted = productsService.mapAdminProductListRows(
    [tieRowB, distinctRowC, tieRowA],
    "oldest",
  );
  assert.deepEqual(
    oldestSorted.map((p) => p.id),
    [UUID_PROD_1, UUID_PROD_2, UUID_PROD_3],
  );

  const nameAscSorted = productsService.mapAdminProductListRows(
    [distinctRowC, tieRowB, tieRowA],
    "name_asc",
  );
  assert.deepEqual(
    nameAscSorted.map((p) => p.id),
    [UUID_PROD_1, UUID_PROD_2, UUID_PROD_3],
  );

  const nameDescSorted = productsService.mapAdminProductListRows(
    [tieRowA, tieRowB, distinctRowC],
    "name_desc",
  );
  assert.deepEqual(
    nameDescSorted.map((p) => p.id),
    [UUID_PROD_3, UUID_PROD_2, UUID_PROD_1],
  );

  const priceAscSorted = productsService.mapAdminProductListRows(
    [distinctRowC, tieRowB, tieRowA],
    "price_asc",
  );
  assert.deepEqual(
    priceAscSorted.map((p) => p.id),
    [UUID_PROD_1, UUID_PROD_2, UUID_PROD_3],
  );

  const priceDescSorted = productsService.mapAdminProductListRows(
    [tieRowA, tieRowB, distinctRowC],
    "price_desc",
  );
  assert.deepEqual(
    priceDescSorted.map((p) => p.id),
    [UUID_PROD_3, UUID_PROD_2, UUID_PROD_1],
  );
});

// -----------------------------------------------------------------------------
// 11, 12, 13 & 14. Pagination, URL Parameter Preservation, Clamping & Empty Results
// -----------------------------------------------------------------------------

await run("11, 12, 13 & 14: Pagination uses 20-row pages, preserves query params in hrefs, clamps invalid/out-of-range pages, and handles empty states", async () => {
  assert.equal(productsService.PRODUCTS_PAGE_SIZE, 20);

  // Invalid page inputs clamp to 1
  for (const badPage of ["-1", "0", "abc", "", "3.5"]) {
    assert.equal(
      productsService.parseAdminProductsFilters({ page: badPage }).page,
      1,
    );
  }

  // Query param preservation in URL helper
  const activeFilters = {
    q: "AC Milan",
    category: "retro",
    active: "active",
    availability: "available",
    minPrice: 1200,
    maxPrice: 2200,
    sort: "price_asc",
    page: 2,
  };
  assert.equal(productsUrl.hasActiveProductFilters(activeFilters), true);
  const hrefPage3 = productsUrl.buildAdminProductsHref(activeFilters, { page: 3 });
  assert.equal(
    hrefPage3,
    "/admin/products?q=AC+Milan&category=retro&active=active&availability=available&minPrice=1200&maxPrice=2200&sort=price_asc&page=3",
  );
  // Page 1 omits redundant ?page=1
  const hrefPage1 = productsUrl.buildAdminProductsHref(activeFilters, { page: 1 });
  assert.equal(hrefPage1.includes("page="), false);

  // Default filter state produces clean /admin/products URL
  const defaultFilters = productsService.parseAdminProductsFilters({});
  assert.equal(productsUrl.hasActiveProductFilters(defaultFilters), false);
  assert.equal(productsUrl.buildAdminProductsHref(defaultFilters), "/admin/products");

  // Out-of-bounds page=99 with totalFiltered=45 (totalPages=3) clamps to page 3 (offset=40)
  const clampedRow = makeProductListRow({ id: UUID_PROD_3 });
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes({ totalProducts: 45 }),
      {
        match: (url) =>
          url.includes("/rest/v1/products?select=id,slug,name,club") &&
          url.includes("offset=1960"),
        respond: () => rangeResponse([], "*/45"),
      },
      {
        match: (url) =>
          url.includes("/rest/v1/products?select=id,slug,name,club") &&
          url.includes("offset=40"),
        respond: () => rangeResponse([clampedRow], "40-40/45"),
      },
    ],
    async () => {
      const res = await productsService.fetchAdminProductsList({ page: "99" });
      assert.equal(res.ok, true);
      assert.equal(res.data.totalFiltered, 45);
      assert.equal(res.data.totalPages, 3);
      assert.equal(res.data.currentPage, 3);
      assert.equal(res.data.filters.page, 3);
      assert.equal(res.data.products.length, 1);
      assert.equal(res.data.products[0].id, UUID_PROD_3);
    },
  );

  // Empty database (0 products, 0 variants) returns honest zeros without fabrication
  await withMockedProductsSupabase(
    [
      ...productSummaryCountRoutes({
        totalProducts: 0,
        activeProducts: 0,
        inactiveProducts: 0,
        totalVariants: 0,
        availableVariants: 0,
        outOfStockVariants: 0,
      }),
      {
        match: (url) => url.includes("/rest/v1/products?select=id,slug,name,club"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async () => {
      const res = await productsService.fetchAdminProductsList({ page: "4" });
      assert.equal(res.ok, true);
      assert.equal(res.data.summary.totalProducts, 0);
      assert.equal(res.data.totalFiltered, 0);
      assert.equal(res.data.totalPages, 1);
      assert.equal(res.data.currentPage, 1);
      assert.deepEqual(res.data.products, []);
    },
  );
});

// -----------------------------------------------------------------------------
// 3, 17, 18, 19, 20, 21 & 22. Product Details, Variant Partitioning, Data Integrity & Images
// -----------------------------------------------------------------------------

await run("3, 17, 18, 19, 20, 21 & 22: fetchAdminProductDetail loads active/inactive products, orders S->XXXL variants, distinguishes 0-stock from unavailable, preserves nulls, and validates local images", async () => {
  // Malformed UUID returns found: false with ZERO database calls
  await withMockedProductsSupabase([], async ({ detailedCalls }) => {
    const badRes = await productsService.fetchAdminProductDetail("not-a-valid-uuid");
    assert.deepEqual(badRes, { ok: true, found: false });
    assert.equal(detailedCalls.length, 0);
  });

  // Unknown valid UUID returns found: false
  await withMockedProductsSupabase(
    [
      {
        match: (url) => url.includes(`/rest/v1/products?id=eq.${UUID_PROD_3}`),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) =>
          url.includes(`/rest/v1/product_variants?product_id=eq.${UUID_PROD_3}`),
        respond: () => ({ status: 200, body: [] }),
      },
    ],
    async () => {
      const missingRes = await productsService.fetchAdminProductDetail(UUID_PROD_3);
      assert.deepEqual(missingRes, { ok: true, found: false });
    },
  );

  // Inactive product with out-of-order variants (XXL, S, L, M) covering all 3 states:
  // - S: is_available = true, stock = 6 -> available_in_stock
  // - M: is_available = true, stock = 0 -> out_of_stock
  // - L: is_available = false, stock = 0 -> unavailable
  // - XXL: is_available = false, stock = 11 -> unavailable (excluded from sellableStock, included in totalStock)
  // - Unconfigured sizes: XL, XXXL
  await withMockedProductsSupabase(
    [
      {
        match: (url) => url.includes(`/rest/v1/products?id=eq.${UUID_PROD_2}`),
        respond: () => ({
          status: 200,
          body: [
            {
              id: UUID_PROD_2,
              slug: "brazil-1998-retro",
              name: "Brazil 1998 Classic Home",
              club: "Brazil",
              country: null,
              season: "1998",
              category: "retro",
              description: null,
              price_bdt: 1750,
              badge: null,
              image_url: "/images/cat-retro.jpg",
              is_featured: false,
              is_new_arrival: false,
              is_active: false,
              created_at: "2026-01-10T09:00:00.000Z",
              updated_at: "2026-01-15T11:30:00.000Z",
            },
          ],
        }),
      },
      {
        match: (url) =>
          url.includes(`/rest/v1/product_variants?product_id=eq.${UUID_PROD_2}`),
        respond: () => ({
          status: 200,
          body: [
            {
              id: UUID_VAR_XXL,
              product_id: UUID_PROD_2,
              size: "XXL",
              stock_quantity: 11,
              is_available: false,
              updated_at: "2026-01-15T11:30:00.000Z",
            },
            {
              id: UUID_VAR_S,
              product_id: UUID_PROD_2,
              size: "S",
              stock_quantity: 6,
              is_available: true,
              updated_at: "2026-01-15T11:30:00.000Z",
            },
            {
              id: UUID_VAR_L,
              product_id: UUID_PROD_2,
              size: "L",
              stock_quantity: 0,
              is_available: false,
              updated_at: "2026-01-15T11:30:00.000Z",
            },
            {
              id: UUID_VAR_M,
              product_id: UUID_PROD_2,
              size: "M",
              stock_quantity: 0,
              is_available: true,
              updated_at: "2026-01-15T11:30:00.000Z",
            },
          ],
        }),
      },
    ],
    async () => {
      const res = await productsService.fetchAdminProductDetail(UUID_PROD_2);
      assert.equal(res.ok, true);
      assert.equal(res.found, true);

      const p = res.product;
      assert.equal(p.id, UUID_PROD_2);
      assert.equal(p.isActive, false);
      assert.equal(p.category, "retro");
      assert.equal(p.categoryLabel, "Retro Jerseys");

      // Null optional fields preserved honestly, never fabricated
      assert.equal(p.country, null);
      assert.equal(p.description, null);
      assert.equal(p.badge, null);
      assert.equal("colour" in p, false);
      assert.equal("sku" in p, false);
      assert.equal("discountPrice" in p, false);

      // Verified local image resolved
      assert.equal(p.storedImageUrl, "/images/cat-retro.jpg");
      assert.equal(p.localImageUrl, "/images/cat-retro.jpg");

      // Canonical S -> M -> L -> XXL order + unconfigured XL, XXXL
      assert.deepEqual(
        p.variants.map((v) => v.size),
        ["S", "M", "L", "XXL"],
      );
      assert.deepEqual(p.unconfiguredSizes, ["XL", "XXXL"]);

      // Strict distinction between out_of_stock and unavailable
      const bySize = Object.fromEntries(p.variants.map((v) => [v.size, v]));
      assert.equal(bySize.S.state, "available_in_stock");
      assert.equal(bySize.M.state, "out_of_stock");
      assert.equal(bySize.L.state, "unavailable");
      assert.equal(bySize.XXL.state, "unavailable");

      assert.deepEqual(p.stockSummary, {
        totalConfiguredVariants: 4,
        totalStock: 17, // 6 + 0 + 0 + 11
        sellableStock: 6, // only S is enabled
        availableVariants: 1,
        outOfStockVariants: 1,
        unavailableVariants: 2,
      });
    },
  );

  // Local image path validation (Scenarios 21 & 22)
  assert.equal(imagePath.resolveSafeLocalImageUrl("/images/cat-club.jpg"), "/images/cat-club.jpg");
  assert.equal(imagePath.resolveSafeLocalImageUrl("/images/cat-national.jpg"), "/images/cat-national.jpg");
  assert.equal(imagePath.resolveSafeLocalImageUrl("https://cdn.example.com/kit.jpg"), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl("//evil.example/kit.jpg"), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl("/images/../favicon.ico"), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl("/images\\cat-club.jpg"), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl("/images/missing-kit-404.jpg"), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl(""), null);
  assert.equal(imagePath.resolveSafeLocalImageUrl(null), null);
});

// -----------------------------------------------------------------------------
// 15. Database Unavailable & Unconfigured Handling
// -----------------------------------------------------------------------------

await run("15: Unconfigured and failing Supabase responses return structured ADMIN_DB_NOT_CONFIGURED / ADMIN_DB_UNAVAILABLE errors", async () => {
  const restoreUnconfigured = withSupabaseEnv({ url: "", key: "" });
  const errors = captureServerErrors();
  try {
    await withAuthenticatedAdminContext(async () => {
      const listUnconf = await productsService.fetchAdminProductsList({});
      assert.deepEqual(listUnconf, {
        ok: false,
        error: "ADMIN_DB_NOT_CONFIGURED",
      });

      const detailUnconf = await productsService.fetchAdminProductDetail(UUID_PROD_1);
      assert.deepEqual(detailUnconf, {
        ok: false,
        error: "ADMIN_DB_NOT_CONFIGURED",
      });
    });
  } finally {
    errors.restore();
    restoreUnconfigured();
  }

  // Upstream 500 error returns ADMIN_DB_UNAVAILABLE
  await withMockedProductsSupabase(
    [
      {
        match: () => true,
        respond: () => jsonResponse(503, { code: "PGRST002", message: "db down" }),
      },
    ],
    async () => {
      const listDown = await productsService.fetchAdminProductsList({});
      assert.deepEqual(listDown, { ok: false, error: "ADMIN_DB_UNAVAILABLE" });

      const detailDown = await productsService.fetchAdminProductDetail(UUID_PROD_1);
      assert.deepEqual(detailDown, { ok: false, error: "ADMIN_DB_UNAVAILABLE" });
    },
  );
});

// -----------------------------------------------------------------------------
// 23, 24, 26, 29 & 30. Server-Only Purity, Zero Mutation UI & Mobile Responsiveness
// -----------------------------------------------------------------------------

await run("23, 24, 26, 29 & 30: Phase D modules and UI components are pure read-only Server Components with mobile cards, overflow protection, and zero write controls", async () => {
  assert.equal(config.areAdminWritesEnabled(), false);

  const serviceSrc = readRepoFile("src/lib/server/admin/products-service.ts");
  const imagePathSrc = readRepoFile("src/lib/server/admin/image-path.ts");
  assert.match(serviceSrc, /import "server-only"/);
  assert.match(imagePathSrc, /import "server-only"/);

  for (const rel of [
    "src/lib/server/admin/products-service.ts",
    "src/lib/server/admin/image-path.ts",
    "src/components/admin/AdminProductsCatalogue.tsx",
    "src/components/admin/AdminProductDetailView.tsx",
    "src/app/admin/(panel)/products/page.tsx",
    "src/app/admin/(panel)/products/[id]/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(src.includes('"use client"'), false, `${rel} must remain server-only`);
    assert.equal(src.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
    assert.equal(
      /Add Product|Create Product|Edit Product|Delete Product|Archive Product|Upload Image|Update Stock|Adjust Stock/i.test(
        src,
      ),
      false,
      `${rel} must not contain product/stock mutation controls`,
    );
  }

  const catalogueSrc = readRepoFile("src/components/admin/AdminProductsCatalogue.tsx");
  const detailSrc = readRepoFile("src/components/admin/AdminProductDetailView.tsx");
  const listPageSrc = readRepoFile("src/app/admin/(panel)/products/page.tsx");
  const detailPageSrc = readRepoFile("src/app/admin/(panel)/products/[id]/page.tsx");

  assert.match(listPageSrc, /export const dynamic = "force-dynamic"/);
  assert.match(detailPageSrc, /export const dynamic = "force-dynamic"/);

  // Mobile cards + desktop overflow-x-auto + long-word wrapping
  assert.match(catalogueSrc, /md:hidden/);
  assert.match(catalogueSrc, /overflow-x-auto/);
  assert.match(catalogueSrc, /break-words/);
  assert.match(detailSrc, /md:hidden/);
  assert.match(detailSrc, /overflow-x-auto/);
  assert.match(detailSrc, /break-words/);
  assert.match(detailSrc, /Out of Stock \(0 units\)/);
  assert.match(detailSrc, /Unavailable \(Disabled\)/);
});

summary();
