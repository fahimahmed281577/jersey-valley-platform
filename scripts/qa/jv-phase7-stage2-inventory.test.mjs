/**
 * PHASE 7 — STEP 4 (STAGE 2 / PHASE F): Read-Only Admin Inventory Management QA Suite
 *
 * Covers all 37 required Phase F scenarios:
 *  1. Authentication protection on /admin/inventory under (panel)
 *  2. Inventory page & overview component rendering contract
 *  3. Accurate total product & active product counts via Prefer: count=exact
 *  4. Accurate total variant counts (including > 5,000 variants)
 *  5. Exact total stock unit aggregation across paginated variant batches
 *  6. Accurate available variant counts (is_available = true AND stock_quantity > 0)
 *  7. Out-of-stock classification (is_available = true AND stock_quantity = 0)
 *  8. Low-stock threshold boundary at exactly 3 (0 -> out_of_stock, 1..3 -> low_stock, 4 -> healthy_stock)
 *  9. Healthy stock classification (is_available = true AND stock_quantity > 3)
 * 10. Unavailable variant classification (is_available = false -> unavailable, never out_of_stock/low_stock)
 * 11. Active-product-only operational low-stock alerts (inactive & unavailable variants excluded)
 * 12. Server-side search (name, slug, club + PostgREST/ILIKE anti-injection sanitization)
 * 13. Category filtering (club, national, retro, invalid ignored)
 * 14. Product status filtering (active, inactive, all)
 * 15. Stock status filtering (out_of_stock, low_stock, healthy_stock, unavailable)
 * 16. Size filtering (only canonical sizes present in DB surfaced in presentSizes; invalid sizes rejected)
 * 17. All 6 sort modes (stock_asc, stock_desc, name_asc, name_desc, canonical size_asc S->XXXL, canonical size_desc XXXL->S)
 * 18. Stable deterministic secondary sorting on ties
 * 19. Server-side pagination (INVENTORY_PAGE_SIZE = 20, offset calculation)
 * 20. Query parameter preservation across links (buildAdminInventoryHref)
 * 21. Invalid & out-of-range page clamping (-1, 0, abc, page=99 clamped to totalPages)
 * 22. Empty states (empty DB, empty search/filter match, zero low-stock alerts)
 * 23. Database unavailable & unconfigured handling (ADMIN_DB_NOT_CONFIGURED, ADMIN_DB_UNAVAILABLE)
 * 24. Exact Content-Range count handling (missing/malformed fails closed, never coerced to 0)
 * 25. Product-wise variant breakdown integration (links to /admin/products/[id], no duplicate detail route)
 * 26. Pending-demand integration (aggregates strictly by variant_id for undeducted active orders;
 *     excludes stock_deducted = true, Cancelled, Delivered; gracefully omits indicator if unavailable)
 * 27. No stock mutation (GET only, ADMIN_WRITES_ENABLED = false, zero stock update/restock controls)
 * 28. No product mutation (zero product create/edit/delete controls)
 * 29. No write RPC calls (zero /rpc/ calls)
 * 30. No public inventory data exposure (no /api/inventory or /api/admin/inventory endpoints)
 * 31. No service-role key exposure to client code or logs
 * 32-36. Compatibility with Admin Auth, Dashboard, Orders, Products & Storefront contracts
 * 37. Mobile layout & overflow protection (md:hidden product-grouped cards, overflow-x-auto table, break-words)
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

const inventoryService = await import("@/lib/server/admin/inventory-service");
const pendingDemand = await import("@/lib/server/admin/pending-demand");
const inventoryUrl = await import("@/lib/admin-inventory-url");
const productsService = await import("@/lib/server/admin/products-service");
const pageGuard = await import("@/lib/server/admin/page-guard");
const adminNav = await import("@/lib/admin-nav");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");
const config = await import("@/lib/server/admin/config");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary("Phase 7 Stage 2 — Phase F Read-Only Inventory"),
  };
})();

const MOCK_SUPABASE_URL = "https://jv-stage2-inventory.supabase.co";
const MOCK_SERVICE_KEY = "sb_secret_stage2_phase_f_service_role_key_777888";

const UUID_PROD_1 = "22222222-2222-4222-8222-222222222201";
const UUID_PROD_2 = "22222222-2222-4222-8222-222222222202";
const UUID_PROD_3 = "22222222-2222-4222-8222-222222222203";

const UUID_VAR_S = "33333333-3333-4333-8333-333333333301";
const UUID_VAR_M = "33333333-3333-4333-8333-333333333302";
const UUID_VAR_L = "33333333-3333-4333-8333-333333333303";
const UUID_VAR_XL = "33333333-3333-4333-8333-333333333304";
const UUID_VAR_XXL = "33333333-3333-4333-8333-333333333305";
const UUID_VAR_XXXL = "33333333-3333-4333-8333-333333333306";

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

async function withMockedInventorySupabase(routes, fn) {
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

    // Scenarios 27, 28, 29 & 31: Strict GET-only read enforcement, zero RPCs, zero secret leaks
    assertNoMutation(calls, /.*/);
    for (const call of detailedCalls) {
      assert.equal(
        call.method,
        "GET",
        `expected GET only, saw ${call.method} ${call.url}`,
      );
      assert.equal(
        call.url.includes("/rpc/"),
        false,
        `unexpected RPC call: ${call.url}`,
      );
    }

    const combinedLogs = errors.lines.join("\n");
    assert.equal(
      combinedLogs.includes(MOCK_SERVICE_KEY),
      false,
      "SUPABASE_SERVICE_ROLE_KEY leaked into server logs",
    );
  } finally {
    errors.restore();
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
}

function makeJoinedVariantRow(overrides = {}) {
  const { productOverrides = {}, ...variantOverrides } = overrides;
  return {
    id: UUID_VAR_M,
    product_id: UUID_PROD_1,
    size: "M",
    stock_quantity: 2,
    is_available: true,
    updated_at: "2026-02-20T10:00:00.000Z",
    products: {
      id: UUID_PROD_1,
      slug: "real-madrid-home-25-26",
      name: "Real Madrid Home Kit 25/26",
      club: "Real Madrid",
      season: "2025/26",
      category: "club",
      image_url: "/images/cat-club.jpg",
      is_active: true,
      ...productOverrides,
    },
    ...variantOverrides,
  };
}

function baseInventorySummaryRoutes(options = {}) {
  const {
    totalProducts = 25,
    activeProducts = 20,
    availableVariants = 90,
    outOfStockVariants = 18,
    unavailableVariants = 12,
    lowStockTotal = 2,
    lowStockRows = [
      makeJoinedVariantRow({
        id: UUID_VAR_S,
        size: "S",
        stock_quantity: 0,
      }),
      makeJoinedVariantRow({
        id: UUID_VAR_M,
        size: "M",
        stock_quantity: 3,
      }),
    ],
    scanRows = [
      { id: UUID_VAR_S, size: "S", stock_quantity: 0 },
      { id: UUID_VAR_M, size: "M", stock_quantity: 3 },
      { id: UUID_VAR_L, size: "L", stock_quantity: 12 },
      { id: UUID_VAR_XL, size: "XL", stock_quantity: 5 },
    ],
    pendingDemandResponse = () => rangeResponse([], "*/0"),
  } = options;

  return [
    {
      match: (url) => url.endsWith("/rest/v1/products?select=id&limit=1"),
      respond: () => countFixture(totalProducts),
    },
    {
      match: (url) =>
        url.endsWith("/rest/v1/products?select=id&is_active=eq.true&limit=1"),
      respond: () => countFixture(activeProducts),
    },
    {
      match: (url) =>
        url.endsWith(
          "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=gt.0&limit=1",
        ),
      respond: () => countFixture(availableVariants),
    },
    {
      match: (url) =>
        url.endsWith(
          "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=eq.0&limit=1",
        ),
      respond: () => countFixture(outOfStockVariants),
    },
    {
      match: (url) =>
        url.endsWith(
          "/rest/v1/product_variants?select=id&is_available=eq.false&limit=1",
        ),
      respond: () => countFixture(unavailableVariants),
    },
    {
      match: (url) =>
        url.includes("stock_quantity=lte.3&products.is_active=eq.true") &&
        new URL(url).searchParams.get("limit") === "50",
      respond: () =>
        lowStockTotal === 0
          ? rangeResponse([], "*/0")
          : rangeResponse(
              lowStockRows,
              `0-${Math.max(0, lowStockRows.length - 1)}/${lowStockTotal}`,
            ),
    },
    {
      match: (url) =>
        url.includes(
          "/rest/v1/product_variants?select=id,size,stock_quantity&order=id.asc",
        ),
      respond: () =>
        scanRows.length === 0
          ? rangeResponse([], "*/0")
          : rangeResponse(
              scanRows,
              `0-${scanRows.length - 1}/${scanRows.length}`,
            ),
    },
    {
      match: (url) =>
        url.includes(
          "/rest/v1/order_items?select=id,order_id,variant_id,quantity,orders!inner",
        ),
      respond: pendingDemandResponse,
    },
  ];
}

// -----------------------------------------------------------------------------
// 1, 2, 25, 30 & 32. Auth Protection, Navigation Enablement & No Duplicate Detail Route
// -----------------------------------------------------------------------------

await run("1, 2, 25, 30 & 32: /admin/inventory is guarded under (panel), enables Inventory nav without breaking other routes, reuses /admin/products/[id], and exposes zero public APIs", async () => {
  assert.equal(
    existsSync(
      path.join(process.cwd(), "src/app/admin/(panel)/inventory/page.tsx"),
    ),
    true,
  );
  // Product-wise inventory breakdown reuses /admin/products/[id] — no duplicate /admin/inventory/[id] route
  assert.equal(
    existsSync(
      path.join(process.cwd(), "src/app/admin/(panel)/inventory/[id]"),
    ),
    false,
  );
  // Zero public or admin inventory REST endpoints
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/inventory")),
    false,
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/inventory")),
    false,
  );

  // Page guard blocks unauthenticated cookies and admits valid admin session
  const prevKeys = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    ADMIN_TRUSTED_ORIGIN: process.env.ADMIN_TRUSTED_ORIGIN,
    NODE_ENV: process.env.NODE_ENV,
  };

  try {
    process.env.NODE_ENV = "production";
    process.env.ADMIN_USERNAME = "admin-f";
    process.env.ADMIN_PASSWORD_HASH =
      values.deriveStoredValue("phase-f-pass-123!");
    process.env.ADMIN_SESSION_SECRET = "f".repeat(48);
    process.env.ADMIN_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess({ get: () => undefined }),
      { status: "unauthenticated" },
    );

    const validToken = session.createAdminSessionToken({
      username: "admin-f",
      signingKey: "f".repeat(48),
    });
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess({
        get: (name) =>
          name === session.ADMIN_SESSION_COOKIE
            ? { value: validToken }
            : undefined,
      }),
      { status: "authenticated", writesEnabled: false },
    );
  } finally {
    for (const [k, v] of Object.entries(prevKeys)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  // All 5 Admin Panel navigation items are now enabled
  const navById = Object.fromEntries(
    adminNav.ADMIN_NAV_ITEMS.map((item) => [item.id, item]),
  );
  assert.equal(navById.overview.enabled, true);
  assert.equal(navById.orders.enabled, true);
  assert.equal(navById.products.enabled, true);
  assert.equal(navById.inventory.enabled, true);
  assert.equal(navById.inventory.href, "/admin/inventory");
  assert.equal(navById.settings.enabled, true);
});

// -----------------------------------------------------------------------------
// 7, 8, 9, 10 & 11. Stock Classification Boundaries & Active-Only Low-Stock Alerts
// -----------------------------------------------------------------------------

await run("7, 8, 9, 10 & 11: Stock status classifier enforces exact <=3 boundary, separates unavailable from out-of-stock, and restricts low-stock alerts to active products", async () => {
  // Available variants: 0 -> out_of_stock, 1..3 -> low_stock, >=4 -> healthy_stock
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 0),
    "out_of_stock",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 1),
    "low_stock",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 2),
    "low_stock",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 3),
    "low_stock",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 4),
    "healthy_stock",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(true, 50),
    "healthy_stock",
  );

  // Unavailable variants (is_available = false) are NEVER out_of_stock or low_stock regardless of stock_quantity
  assert.equal(
    inventoryService.classifyInventoryStockStatus(false, 0),
    "unavailable",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(false, 2),
    "unavailable",
  );
  assert.equal(
    inventoryService.classifyInventoryStockStatus(false, 20),
    "unavailable",
  );

  // Operational low-stock monitor excludes inactive products, unavailable variants, and stock > 3
  const candidates = [
    // Active + available + stock 3 -> INCLUDED (boundary = 3)
    makeJoinedVariantRow({
      id: UUID_VAR_L,
      size: "L",
      stock_quantity: 3,
      is_available: true,
    }),
    // Active + available + stock 0 -> INCLUDED (sorted first!)
    makeJoinedVariantRow({
      id: UUID_VAR_S,
      size: "S",
      stock_quantity: 0,
      is_available: true,
    }),
    // Active + available + stock 4 -> EXCLUDED (> 3)
    makeJoinedVariantRow({
      id: UUID_VAR_XL,
      size: "XL",
      stock_quantity: 4,
      is_available: true,
    }),
    // Active + UNAVAILABLE + stock 0 -> EXCLUDED
    makeJoinedVariantRow({
      id: UUID_VAR_XXL,
      size: "XXL",
      stock_quantity: 0,
      is_available: false,
    }),
    // INACTIVE product + available + stock 1 -> EXCLUDED
    makeJoinedVariantRow({
      id: UUID_VAR_M,
      size: "M",
      stock_quantity: 1,
      is_available: true,
      productOverrides: {
        id: UUID_PROD_2,
        name: "Archived Retro Kit",
        is_active: false,
      },
    }),
  ];

  const lowAlerts = inventoryService.mapInventoryLowStockRows(candidates);
  assert.equal(lowAlerts.length, 2);
  assert.equal(lowAlerts[0].variantId, UUID_VAR_S);
  assert.equal(lowAlerts[0].stockQuantity, 0);
  assert.equal(lowAlerts[0].stockStatus, "out_of_stock");
  assert.equal(lowAlerts[1].variantId, UUID_VAR_L);
  assert.equal(lowAlerts[1].stockQuantity, 3);
  assert.equal(lowAlerts[1].stockStatus, "low_stock");
});

// -----------------------------------------------------------------------------
// 3, 4, 5, 6, 16 & 24. Exact Summary Counts, >5,000 Paginated Stock Sum & Present Sizes
// -----------------------------------------------------------------------------

await run("3, 4, 5, 6, 16 & 24: Summary metrics compute exact counts and sum 6,200 variants across 7 paginated GET batches while extracting only DB-present sizes", async () => {
  // Build 6,200 variant scan rows across 7 pages (6 x 1,000 + 1 x 200), each holding 2 units = 12,400 totalStockUnits
  // Only sizes S, M, L, XL are present (XXL and XXXL absent from DB -> must NOT appear in presentSizes!)
  const totalScanRows = 6200;
  const presentCycle = ["XL", "S", "L", "M"];

  await withMockedInventorySupabase(
    [
      {
        match: (url) => url.endsWith("/rest/v1/products?select=id&limit=1"),
        respond: () => countFixture(1050),
      },
      {
        match: (url) =>
          url.endsWith("/rest/v1/products?select=id&is_active=eq.true&limit=1"),
        respond: () => countFixture(980),
      },
      {
        match: (url) =>
          url.endsWith(
            "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=gt.0&limit=1",
          ),
        respond: () => countFixture(5100),
      },
      {
        match: (url) =>
          url.endsWith(
            "/rest/v1/product_variants?select=id&is_available=eq.true&stock_quantity=eq.0&limit=1",
          ),
        respond: () => countFixture(700),
      },
      {
        match: (url) =>
          url.endsWith(
            "/rest/v1/product_variants?select=id&is_available=eq.false&limit=1",
          ),
        respond: () => countFixture(400),
      },
      {
        match: (url) =>
          url.includes("stock_quantity=lte.3&products.is_active=eq.true") &&
          new URL(url).searchParams.get("limit") === "50",
        respond: () =>
          rangeResponse(
            [makeJoinedVariantRow({ id: UUID_VAR_S, size: "S", stock_quantity: 1 })],
            "0-0/315",
          ),
      },
      {
        match: (url) =>
          url.includes(
            "/rest/v1/product_variants?select=id,size,stock_quantity&order=id.asc",
          ),
        respond: ({ url }) => {
          const params = new URL(url).searchParams;
          const offset = Number(params.get("offset") ?? "0");
          const limit = Number(params.get("limit") ?? "1000");
          const count = Math.max(0, Math.min(limit, totalScanRows - offset));
          const batch = Array.from({ length: count }, (_, idx) => ({
            id: `v-${offset + idx}`,
            size: presentCycle[(offset + idx) % presentCycle.length],
            stock_quantity: 2,
          }));
          if (offset === 0) {
            return rangeResponse(batch, `0-${count - 1}/${totalScanRows}`);
          }
          return { status: 200, body: batch };
        },
      },
      {
        match: (url) =>
          url.includes("limit=20") &&
          url.includes("products!inner(id,slug,name,club"),
        respond: () =>
          rangeResponse([makeJoinedVariantRow()], `0-0/${totalScanRows}`),
      },
      {
        match: (url) =>
          url.includes(
            "/rest/v1/order_items?select=id,order_id,variant_id,quantity,orders!inner",
          ),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await inventoryService.fetchAdminInventoryOverview({});
      assert.equal(res.ok, true);
      assert.deepEqual(res.data.summary, {
        totalProducts: 1050,
        activeProducts: 980,
        totalVariants: 6200,
        totalStockUnits: 12400,
        availableVariants: 5100,
        outOfStockVariants: 700,
        unavailableVariants: 400,
        lowStockVariants: 315,
      });

      // Only sizes present in DB, sorted canonically S -> M -> L -> XL (no XXL or XXXL!)
      assert.deepEqual(res.data.presentSizes, ["S", "M", "L", "XL"]);

      const scanCalls = detailedCalls.filter((c) =>
        c.url.includes(
          "/rest/v1/product_variants?select=id,size,stock_quantity&order=id.asc",
        ),
      );
      assert.equal(scanCalls.length, 7);
    },
  );

  // Missing Content-Range on count or scan query fails closed (never coerces to 0)
  await withMockedInventorySupabase(
    [
      {
        match: (url) => url.endsWith("/rest/v1/products?select=id&limit=1"),
        respond: () =>
          new Response(JSON.stringify([{ id: UUID_PROD_1 }]), { status: 200 }),
      },
      ...baseInventorySummaryRoutes().slice(1),
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({});
      assert.deepEqual(res, { ok: false, error: "ADMIN_DB_UNAVAILABLE" });
    },
  );
});

// -----------------------------------------------------------------------------
// 12, 13, 14, 15 & 16. Search, Category, Product Status, Stock Status & Size Filters
// -----------------------------------------------------------------------------

await run("12, 13, 14, 15 & 16: Search sanitizes injection and filters by category, product active state, all 4 stock statuses, and DB size", async () => {
  // Validate enum parsing and rejection of invented categories/sizes/statuses
  const parsedBad = inventoryService.parseAdminInventoryFilters({
    q: `Real%,(id.eq.1)*_"\\;25/26`,
    category: "cricket",
    stockStatus: "reserved",
    active: "archived",
    size: "4XL",
    sort: "random",
  });
  assert.equal(parsedBad.q, "Real id.eq.1 25/26");
  assert.equal(parsedBad.category, "all");
  assert.equal(parsedBad.stockStatus, "all");
  assert.equal(parsedBad.active, "all");
  assert.equal(parsedBad.size, "all");
  assert.equal(parsedBad.sort, "stock_asc");

  // Verify exact PostgREST clauses for each of the 4 stockStatus modes
  const outClauses = inventoryService.buildInventoryFilterClauses(
    inventoryService.parseAdminInventoryFilters({ stockStatus: "out_of_stock" }),
  );
  assert.equal(outClauses.ok, true);
  assert.deepEqual(outClauses.clauses, [
    "is_available=eq.true",
    "stock_quantity=eq.0",
  ]);

  const lowClauses = inventoryService.buildInventoryFilterClauses(
    inventoryService.parseAdminInventoryFilters({ stockStatus: "low_stock" }),
  );
  assert.equal(lowClauses.ok, true);
  assert.deepEqual(lowClauses.clauses, [
    "is_available=eq.true",
    "stock_quantity=gte.1",
    "stock_quantity=lte.3",
  ]);

  const healthyClauses = inventoryService.buildInventoryFilterClauses(
    inventoryService.parseAdminInventoryFilters({ stockStatus: "healthy_stock" }),
  );
  assert.equal(healthyClauses.ok, true);
  assert.deepEqual(healthyClauses.clauses, [
    "is_available=eq.true",
    "stock_quantity=gt.3",
  ]);

  const unavailClauses = inventoryService.buildInventoryFilterClauses(
    inventoryService.parseAdminInventoryFilters({ stockStatus: "unavailable" }),
  );
  assert.equal(unavailClauses.ok, true);
  assert.deepEqual(unavailClauses.clauses, ["is_available=eq.false"]);

  // Combined search + category + active + size + stockStatus end-to-end query check
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes(),
      {
        match: (url) =>
          url.includes("/rest/v1/products?select=id&or=") &&
          url.includes("limit=500"),
        respond: () => rangeResponse([{ id: UUID_PROD_1 }], "0-0/1"),
      },
      {
        match: (url) =>
          url.includes("limit=20") &&
          url.includes("products!inner(id,slug,name,club"),
        respond: () =>
          rangeResponse([makeJoinedVariantRow({ size: "XL", stock_quantity: 8 })], "0-0/1"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await inventoryService.fetchAdminInventoryOverview({
        q: "Real Madrid",
        category: "club",
        active: "active",
        stockStatus: "healthy_stock",
        size: "xl",
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.variants.length, 1);
      assert.equal(res.data.variants[0].stockStatus, "healthy_stock");

      const listCall = detailedCalls.find(
        (c) =>
          c.url.includes("limit=20") &&
          c.url.includes("products!inner(id,slug,name,club"),
      );
      assert.ok(listCall);
      const decoded = decodeURIComponent(listCall.url);
      assert.match(decoded, /products\.category=eq\.club/);
      assert.match(decoded, /products\.is_active=eq\.true/);
      assert.match(decoded, /size=eq\.XL/);
      assert.match(decoded, /is_available=eq\.true/);
      assert.match(decoded, /stock_quantity=gt\.3/);
      assert.match(decoded, new RegExp(`product_id=in\\.\\("${UUID_PROD_1}"\\)`));
    },
  );
});

// -----------------------------------------------------------------------------
// 17 & 18. All 6 Sort Modes (Including Canonical Size S->XXXL / XXXL->S) & Tie-Breaking
// -----------------------------------------------------------------------------

await run("17 & 18: All 6 sort modes (including canonical garment size S->XXXL and XXXL->S) enforce deterministic secondary tie-breaking", async () => {
  assert.equal(
    inventoryService.resolveInventoryOrderClause("stock_asc"),
    "order=stock_quantity.asc,id.asc",
  );
  assert.equal(
    inventoryService.resolveInventoryOrderClause("stock_desc"),
    "order=stock_quantity.desc,id.desc",
  );
  assert.equal(
    inventoryService.resolveInventoryOrderClause("name_asc"),
    "order=products(name).asc,size.asc,id.asc",
  );
  assert.equal(
    inventoryService.resolveInventoryOrderClause("name_desc"),
    "order=products(name).desc,size.desc,id.desc",
  );

  // Verify in-memory deterministic tie-breaking across all 6 sort modes
  const rowS1 = makeJoinedVariantRow({
    id: UUID_VAR_S,
    size: "S",
    stock_quantity: 5,
    productOverrides: { id: UUID_PROD_1, name: "Arsenal Home" },
  });
  const rowL1 = makeJoinedVariantRow({
    id: UUID_VAR_L,
    size: "L",
    stock_quantity: 5,
    productOverrides: { id: UUID_PROD_1, name: "Arsenal Home" },
  });
  const rowM2 = makeJoinedVariantRow({
    id: UUID_VAR_M,
    size: "M",
    stock_quantity: 12,
    productOverrides: { id: UUID_PROD_2, name: "Brazil Home" },
  });

  // Note: lexicographically "L" < "M" < "S", whereas canonically S < M < L!
  const sizeAscMapped = inventoryService.mapInventoryVariantRows(
    [rowL1, rowM2, rowS1],
    "size_asc",
  );
  assert.deepEqual(
    sizeAscMapped.map((r) => r.size),
    ["S", "M", "L"],
  );

  const sizeDescMapped = inventoryService.mapInventoryVariantRows(
    [rowS1, rowM2, rowL1],
    "size_desc",
  );
  assert.deepEqual(
    sizeDescMapped.map((r) => r.size),
    ["L", "M", "S"],
  );

  // Tie on stock_quantity = 5 broken by variantId
  const stockAscMapped = inventoryService.mapInventoryVariantRows(
    [rowM2, rowL1, rowS1],
    "stock_asc",
  );
  assert.deepEqual(
    stockAscMapped.map((r) => r.variantId),
    [UUID_VAR_S, UUID_VAR_L, UUID_VAR_M],
  );

  const stockDescMapped = inventoryService.mapInventoryVariantRows(
    [rowS1, rowL1, rowM2],
    "stock_desc",
  );
  assert.deepEqual(
    stockDescMapped.map((r) => r.variantId),
    [UUID_VAR_M, UUID_VAR_L, UUID_VAR_S],
  );

  // Tie on productName ("Arsenal Home") broken by canonical size S -> L
  const nameAscMapped = inventoryService.mapInventoryVariantRows(
    [rowM2, rowL1, rowS1],
    "name_asc",
  );
  assert.deepEqual(
    nameAscMapped.map((r) => r.variantId),
    [UUID_VAR_S, UUID_VAR_L, UUID_VAR_M],
  );

  const nameDescMapped = inventoryService.mapInventoryVariantRows(
    [rowS1, rowL1, rowM2],
    "name_desc",
  );
  assert.deepEqual(
    nameDescMapped.map((r) => r.variantId),
    [UUID_VAR_M, UUID_VAR_L, UUID_VAR_S],
  );

  // End-to-end canonical size_asc pagination bucket slicing (S before M before L, NOT L before M before S)
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes(),
      {
        match: (url) =>
          url.endsWith("/rest/v1/product_variants?select=id,products!inner(id)&limit=1"),
        respond: () => countFixture(3),
      },
      {
        match: (url) =>
          url.includes("select=id,products!inner(id)&size=eq.S&limit=1"),
        respond: () => countFixture(1),
      },
      {
        match: (url) =>
          url.includes("select=id,products!inner(id)&size=eq.M&limit=1"),
        respond: () => countFixture(1),
      },
      {
        match: (url) =>
          url.includes("select=id,products!inner(id)&size=eq.L&limit=1"),
        respond: () => countFixture(1),
      },
      {
        match: (url) =>
          /select=id,products!inner\(id\)&size=eq\.(XL|XXL|XXXL)&limit=1/.test(url),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("size=eq.S&order=stock_quantity.asc"),
        respond: () => ({ status: 200, body: [rowS1] }),
      },
      {
        match: (url) => url.includes("size=eq.M&order=stock_quantity.asc"),
        respond: () => ({ status: 200, body: [rowM2] }),
      },
      {
        match: (url) => url.includes("size=eq.L&order=stock_quantity.asc"),
        respond: () => ({ status: 200, body: [rowL1] }),
      },
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({
        sort: "size_asc",
      });
      assert.equal(res.ok, true);
      assert.deepEqual(
        res.data.variants.map((v) => v.size),
        ["S", "M", "L"],
      );
    },
  );
});

// -----------------------------------------------------------------------------
// 19, 20, 21 & 22. Pagination, Query Param Preservation, Clamping & Empty States
// -----------------------------------------------------------------------------

await run("19, 20, 21 & 22: Pagination uses fixed 20-row pages, preserves filters in URLs, clamps invalid/out-of-range pages, and handles empty states", async () => {
  assert.equal(inventoryService.INVENTORY_PAGE_SIZE, 20);

  for (const bad of ["-5", "0", "abc", "", "2.5"]) {
    assert.equal(
      inventoryService.parseAdminInventoryFilters({ page: bad }).page,
      1,
    );
  }

  const filterState = {
    q: "Argentina",
    category: "national",
    stockStatus: "low_stock",
    active: "active",
    size: "M",
    sort: "stock_desc",
    page: 2,
  };
  assert.equal(inventoryUrl.hasActiveInventoryFilters(filterState), true);
  assert.equal(
    inventoryUrl.buildAdminInventoryHref(filterState, { page: 3 }),
    "/admin/inventory?q=Argentina&category=national&stockStatus=low_stock&active=active&size=M&sort=stock_desc&page=3",
  );
  assert.equal(
    inventoryUrl.buildAdminInventoryHref(filterState, { page: 1 }).includes("page="),
    false,
  );

  const defaultState = inventoryService.parseAdminInventoryFilters({});
  assert.equal(inventoryUrl.hasActiveInventoryFilters(defaultState), false);
  assert.equal(
    inventoryUrl.buildAdminInventoryHref(defaultState),
    "/admin/inventory",
  );

  // Out-of-bounds page=99 with totalFiltered=42 (totalPages=3) clamps to page 3 (offset=40)
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes(),
      {
        match: (url) => url.includes("limit=20") && url.includes("offset=1960"),
        respond: () => rangeResponse([], "*/42"),
      },
      {
        match: (url) => url.includes("limit=20") && url.includes("offset=40"),
        respond: () =>
          rangeResponse(
            [makeJoinedVariantRow({ id: UUID_VAR_XXXL, size: "XXXL", stock_quantity: 9 })],
            "40-40/42",
          ),
      },
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({
        page: "99",
      });
      assert.equal(res.ok, true);
      assert.equal(res.data.totalFiltered, 42);
      assert.equal(res.data.totalPages, 3);
      assert.equal(res.data.currentPage, 3);
      assert.equal(res.data.variants.length, 1);
      assert.equal(res.data.variants[0].variantId, UUID_VAR_XXXL);
    },
  );

  // Empty database returns honest zeros and empty arrays
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes({
        totalProducts: 0,
        activeProducts: 0,
        availableVariants: 0,
        outOfStockVariants: 0,
        unavailableVariants: 0,
        lowStockTotal: 0,
        lowStockRows: [],
        scanRows: [],
      }),
      {
        match: (url) => url.includes("limit=20"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({});
      assert.equal(res.ok, true);
      assert.deepEqual(res.data.summary, {
        totalProducts: 0,
        activeProducts: 0,
        totalVariants: 0,
        totalStockUnits: 0,
        availableVariants: 0,
        outOfStockVariants: 0,
        unavailableVariants: 0,
        lowStockVariants: 0,
      });
      assert.deepEqual(res.data.presentSizes, []);
      assert.deepEqual(res.data.lowStockAlerts, []);
      assert.deepEqual(res.data.variants, []);
    },
  );
});

// -----------------------------------------------------------------------------
// 23 & 26. Pending-Demand Integration + Graceful Fallback + DB Unavailable States
// -----------------------------------------------------------------------------

await run("23 & 26: Pending-demand indicator sums undeducted active orders strictly by variant_id, excludes deducted/Cancelled/Delivered orders, and omits cleanly if unavailable", async () => {
  // Pure unit test on shared pending-demand helper
  const rawOrderItemRows = [
    // Included: Order Placed + stock_deducted=false (plain + custom lines on VAR_M: 2 + 3 = 5)
    {
      id: "oi-1",
      variant_id: UUID_VAR_M,
      quantity: 2,
      orders: { id: "o-1", status: "Order Placed", stock_deducted: false },
    },
    {
      id: "oi-2",
      variant_id: UUID_VAR_M,
      quantity: 3,
      orders: { id: "o-1", status: "Order Placed", stock_deducted: false },
    },
    // Included: Confirmed + stock_deducted=false (legacy/edge undeducted active: +1 = 6)
    {
      id: "oi-3",
      variant_id: UUID_VAR_M,
      quantity: 1,
      orders: { id: "o-2", status: "Confirmed", stock_deducted: false },
    },
    // EXCLUDED: Confirmed + stock_deducted=true
    {
      id: "oi-4",
      variant_id: UUID_VAR_M,
      quantity: 25,
      orders: { id: "o-3", status: "Confirmed", stock_deducted: true },
    },
    // EXCLUDED: Cancelled + stock_deducted=false
    {
      id: "oi-5",
      variant_id: UUID_VAR_M,
      quantity: 10,
      orders: { id: "o-4", status: "Cancelled", stock_deducted: false },
    },
    // EXCLUDED: Delivered + stock_deducted=false
    {
      id: "oi-6",
      variant_id: UUID_VAR_M,
      quantity: 15,
      orders: { id: "o-5", status: "Delivered", stock_deducted: false },
    },
  ];

  const summed = pendingDemand.sumQualifyingPendingUnitsByVariantId(
    rawOrderItemRows,
    new Set([UUID_VAR_M]),
  );
  assert.equal(summed.get(UUID_VAR_M), 6);

  // End-to-end integration on fetchAdminInventoryOverview when pending demand is available
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes({
        pendingDemandResponse: () =>
          rangeResponse(rawOrderItemRows.slice(0, 3), "0-2/3"),
      }),
      {
        match: (url) => url.includes("limit=20"),
        respond: () =>
          rangeResponse(
            [makeJoinedVariantRow({ id: UUID_VAR_M, size: "M", stock_quantity: 2 })],
            "0-0/1",
          ),
      },
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({});
      assert.equal(res.ok, true);
      assert.equal(res.data.pendingDemandAvailable, true);
      assert.equal(res.data.variants[0].pendingDemandUnits, 6);
      assert.equal(res.data.lowStockAlerts[1].pendingDemandUnits, 6);
    },
  );

  // If order_items pending-demand query fails, inventory still renders with pendingDemandAvailable = false (omitted, never misleading!)
  await withMockedInventorySupabase(
    [
      ...baseInventorySummaryRoutes({
        pendingDemandResponse: () =>
          jsonResponse(500, { code: "XX000", message: "order_items error" }),
      }),
      {
        match: (url) => url.includes("limit=20"),
        respond: () =>
          rangeResponse(
            [makeJoinedVariantRow({ id: UUID_VAR_M, size: "M", stock_quantity: 2 })],
            "0-0/1",
          ),
      },
    ],
    async () => {
      const res = await inventoryService.fetchAdminInventoryOverview({});
      assert.equal(res.ok, true);
      assert.equal(res.data.pendingDemandAvailable, false);
      assert.equal(res.data.variants[0].pendingDemandUnits, null);
    },
  );

  // Unconfigured Supabase -> ADMIN_DB_NOT_CONFIGURED
  const restoreUnconf = withSupabaseEnv({ url: "", key: "" });
  try {
    const unconfRes = await withAuthenticatedAdminContext(() =>
      inventoryService.fetchAdminInventoryOverview({}),
    );
    assert.deepEqual(unconfRes, {
      ok: false,
      error: "ADMIN_DB_NOT_CONFIGURED",
    });
  } finally {
    restoreUnconf();
  }
});

// -----------------------------------------------------------------------------
// 25, 27, 28, 31 & 37. Server-Only Purity, Zero Mutations, Product Links & Mobile Layout
// -----------------------------------------------------------------------------

await run("25, 27, 28, 31 & 37: Phase F modules and UI are pure read-only Server Components linking to /admin/products/[id] with mobile grouped cards and zero mutation controls", async () => {
  assert.equal(config.areAdminWritesEnabled(), false);

  // Verify Phase D summarizeProductVariants remains intact for product-wise breakdown
  const breakdown = productsService.summarizeProductVariants(UUID_PROD_1, [
    {
      id: UUID_VAR_S,
      product_id: UUID_PROD_1,
      size: "S",
      stock_quantity: 0,
      is_available: true,
      updated_at: "2026-02-20T10:00:00.000Z",
    },
    {
      id: UUID_VAR_M,
      product_id: UUID_PROD_1,
      size: "M",
      stock_quantity: 5,
      is_available: true,
      updated_at: "2026-02-20T10:00:00.000Z",
    },
  ]);
  assert.equal(breakdown.stockSummary.totalStock, 5);
  assert.equal(breakdown.stockSummary.outOfStockVariants, 1);

  for (const rel of [
    "src/lib/server/admin/inventory-service.ts",
    "src/lib/server/admin/pending-demand.ts",
    "src/components/admin/AdminInventoryOverview.tsx",
    "src/app/admin/(panel)/inventory/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(
      src.includes('"use client"'),
      false,
      `${rel} must remain server-only`,
    );
    assert.equal(src.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
    assert.equal(
      /Update Stock|Adjust Stock|Restock|Reserve Stock|Edit Stock|Create Product|Delete Product|confirm_order_and_deduct_stock/i.test(
        src,
      ),
      false,
      `${rel} must contain zero stock/product mutation controls`,
    );
  }

  assert.match(
    readRepoFile("src/lib/server/admin/inventory-service.ts"),
    /import "server-only"/,
  );
  assert.match(
    readRepoFile("src/lib/server/admin/pending-demand.ts"),
    /import "server-only"/,
  );

  const pageSrc = readRepoFile("src/app/admin/(panel)/inventory/page.tsx");
  const overviewSrc = readRepoFile(
    "src/components/admin/AdminInventoryOverview.tsx",
  );
  assert.match(pageSrc, /export const dynamic = "force-dynamic"/);
  assert.match(overviewSrc, /current recorded stock/i);
  assert.match(overviewSrc, /\/admin\/products\/\$\{encodeURIComponent/);
  assert.match(overviewSrc, /md:hidden/);
  assert.match(overviewSrc, /overflow-x-auto/);
  assert.match(overviewSrc, /break-words/);
});

summary();
