/**
 * PHASE 7 — STEP 4 (STAGE 2 / PHASE C): Read-Only Admin Dashboard Overview QA Suite
 *
 * Covers:
 * - PostgREST Content-Range totalCount parser (standard ranges, wildcard ranges, malformed/missing headers)
 * - Exact KPI aggregation across all 5 operational KPIs via Content-Range + bounded Delivered COD pagination
 * - Strict distinction between unavailable variants (is_available = false) vs low-stock available variants,
 *   and active vs inactive parent products
 * - Empty database behaviour (zero products, zero variants, zero orders -> honest zeros, no fabricated metrics)
 * - Recent Orders sorting (created_at DESC, id DESC), 10-order cap, schema field mapping, and /admin/orders/[id] links
 * - Low-Stock Watchlist sorting & 25-row cap
 * - Datasets exceeding 5,000 rows:
 *     * TEST 1: 6,250 Delivered Orders across 7 pages (6 x 1,000 + 1 x 250)
 *     * TEST 2: Exact Order Status Counts (5,412 Pending, 8,190 Confirmed/In Transit) with limit=1
 *     * TEST 3: Exact Product Counts (1,200 Active, 350 Inactive) with limit=1
 *     * TEST 4: Exact Low-Stock Count (140 of 7,200 variants) + 25-row Watchlist sorted by stock ASC, id ASC
 *     * TEST 5: Pagination Safety Guard (terminates at MAX_PAGES = 100, deliveredSumTruncated = true, partial sum withheld)
 *     * TEST 6: Missing or Malformed Content-Range (fails closed with ADMIN_DB_UNAVAILABLE, no silent 0, no infinite loop)
 *     * TEST 7: Strict Read-Only Enforcement (GET only, zero POST/PATCH/PUT/DELETE, zero RPCs, non-negative offsets)
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertNoMutation,
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  jsonResponse,
  withAuthenticatedAdminContext,
  withSupabaseEnv,
} from "./harness.mjs";

const supabaseServer = await import("@/lib/supabase/server");
const dashboardService = await import("@/lib/server/admin/dashboard-service");
const adminFormat = await import("@/lib/admin-format");
const config = await import("@/lib/server/admin/config");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 Stage 2 — Phase C Dashboard Overview"),
  };
})();

const MOCK_SUPABASE_URL = "https://jv-stage2-test.supabase.co";
const MOCK_SERVICE_KEY = "sb_secret_stage2_phase_c_service_role_key_123456";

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
  if (total === 0) {
    return rangeResponse([], "*/0");
  }
  return rangeResponse([{ id: "00000000-0000-4000-8000-000000000001" }], `0-0/${total}`);
}

async function withMockedSupabase(routes, fn) {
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

    // TEST 7 / Mandatory Stage 2 Read-Only Enforcement across every recorded request
    assertNoMutation(calls, /.*/);
    for (const call of detailedCalls) {
      assert.equal(
        call.method,
        "GET",
        `expected strictly GET (SELECT) requests, saw ${call.method} ${call.url}`,
      );
      assert.equal(
        ["POST", "PATCH", "PUT", "DELETE"].includes(call.method),
        false,
        `forbidden mutating verb ${call.method}`,
      );
      assert.equal(
        call.url.includes("/rpc/"),
        false,
        `Stage 2 must never call any database RPC, saw ${call.url}`,
      );
      assert.match(
        call.url,
        /[?&]limit=\d+/,
        `expected bounded limit parameter on query: ${call.url}`,
      );

      const parsedUrl = new URL(call.url);
      const offsetParam = parsedUrl.searchParams.get("offset");
      if (offsetParam !== null) {
        assert.match(
          offsetParam,
          /^\d+$/,
          `offset must be a non-negative integer, saw "${offsetParam}" in ${call.url}`,
        );
        assert.ok(Number(offsetParam) >= 0);
      }
    }

    const combinedLogs = errors.lines.join("\n");
    assert.equal(
      combinedLogs.includes(MOCK_SERVICE_KEY),
      false,
      "service role key leaked into server diagnostic logs",
    );
  } finally {
    errors.restore();
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
}

// -----------------------------------------------------------------------------
// 0. PostgREST Content-Range Parser Unit Verification
// -----------------------------------------------------------------------------

await run("parseContentRangeTotal parses valid PostgREST Content-Range headers and rejects malformed values", async () => {
  const { parseContentRangeTotal } = supabaseServer;

  assert.equal(parseContentRangeTotal("0-0/12500"), 12500);
  assert.equal(parseContentRangeTotal("0-999/6250"), 6250);
  assert.equal(parseContentRangeTotal("*/0"), 0);
  assert.equal(parseContentRangeTotal("*/12500"), 12500);
  assert.equal(parseContentRangeTotal("items 0-24/140"), 140);

  // Malformed, missing, unknown (*), inverted range, or range-without-denominator -> null
  assert.equal(parseContentRangeTotal(null), null);
  assert.equal(parseContentRangeTotal(undefined), null);
  assert.equal(parseContentRangeTotal(""), null);
  assert.equal(parseContentRangeTotal("0-999/*"), null);
  assert.equal(parseContentRangeTotal("*/*"), null);
  assert.equal(parseContentRangeTotal("0-999"), null);
  assert.equal(parseContentRangeTotal("50-10/100"), null);
  assert.equal(parseContentRangeTotal("0-0/-5"), null);
  assert.equal(parseContentRangeTotal("0-0/12.5"), null);
  assert.equal(parseContentRangeTotal("12500"), null);
  assert.equal(parseContentRangeTotal("garbage/value"), null);
});

// -----------------------------------------------------------------------------
// 1. KPI Aggregation & Low-Stock Boundary Rules
// -----------------------------------------------------------------------------

await run("computes all 5 Dashboard KPIs accurately from real rows and excludes unavailable/inactive variants", async () => {
  const joinedVariants = [
    // Qualifying active-product available variants with stock <= 3:
    {
      id: "v-1",
      product_id: "p-active-1",
      size: "S",
      stock_quantity: 0,
      is_available: true,
      products: { name: "Arsenal Home 25/26", club: "Arsenal", is_active: true },
    },
    {
      id: "v-6",
      product_id: "p-active-2",
      size: "M",
      stock_quantity: 2,
      is_available: true,
      products: { name: "Brazil 1998 Retro", club: "Brazil", is_active: true },
    },
    {
      id: "v-2",
      product_id: "p-active-1",
      size: "M",
      stock_quantity: 3,
      is_available: true,
      products: { name: "Arsenal Home 25/26", club: "Arsenal", is_active: true },
    },
  ];

  // Also verify buildAdminDashboardData pure boundary filtering on mixed variants
  const pureBuilt = dashboardService.buildAdminDashboardData({
    orderSummaryRows: [
      { status: "Order Placed", total_bdt: 1320 },
      { status: "Order Placed", total_bdt: 2570 },
      { status: "Confirmed", total_bdt: 1370 },
      { status: "Shipped", total_bdt: 1420 },
      { status: "Shipped", total_bdt: 2620 },
      { status: "Delivered", total_bdt: 1320 },
      { status: "Delivered", total_bdt: 2500 },
      { status: "Cancelled", total_bdt: 9999 },
    ],
    recentOrderRows: [],
    productRows: [
      { id: "p-active-1", name: "Arsenal Home 25/26", club: "Arsenal", is_active: true },
      { id: "p-active-2", name: "Brazil 1998 Retro", club: "Brazil", is_active: true },
      { id: "p-inactive-1", name: "Archived Kit", club: "Test FC", is_active: false },
    ],
    variantRows: [
      { id: "v-1", product_id: "p-active-1", size: "S", stock_quantity: 0, is_available: true },
      { id: "v-2", product_id: "p-active-1", size: "M", stock_quantity: 3, is_available: true },
      { id: "v-3", product_id: "p-active-1", size: "L", stock_quantity: 4, is_available: true },
      { id: "v-4", product_id: "p-active-1", size: "XL", stock_quantity: 1, is_available: false },
      { id: "v-5", product_id: "p-active-1", size: "XXL", stock_quantity: 0, is_available: false },
      { id: "v-6", product_id: "p-active-2", size: "M", stock_quantity: 2, is_available: true },
      { id: "v-7", product_id: "p-inactive-1", size: "S", stock_quantity: 1, is_available: true },
    ],
  });

  assert.equal(pureBuilt.kpis.lowOrZeroStockVariantCount, 3);

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(2),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(3),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(2),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(1),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse(joinedVariants, "0-2/3"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () =>
          rangeResponse(
            [
              { id: "o-1", total_bdt: 1320 },
              { id: "o-2", total_bdt: 2500 },
            ],
            "0-1/2",
          ),
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      assert.deepEqual(result.data.kpis, {
        pendingConfirmationCount: 2,
        confirmedOrInTransitCount: 3,
        deliveredOrderCount: 2,
        deliveredTotalBDT: 3820,
        deliveredSumTruncated: false,
        activeProductCount: 2,
        inactiveProductCount: 1,
        lowOrZeroStockVariantCount: 3,
      });

      assertSafeUserPayload(result.data, [MOCK_SERVICE_KEY]);
    },
  );
});

// -----------------------------------------------------------------------------
// 2. Empty Database Behaviour (Zero Products, Zero Orders)
// -----------------------------------------------------------------------------

await run("empty database returns honest zero counts and empty arrays without fabricated data", async () => {
  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      assert.deepEqual(result.data, {
        kpis: {
          pendingConfirmationCount: 0,
          confirmedOrInTransitCount: 0,
          deliveredOrderCount: 0,
          deliveredTotalBDT: 0,
          deliveredSumTruncated: false,
          activeProductCount: 0,
          inactiveProductCount: 0,
          lowOrZeroStockVariantCount: 0,
        },
        recentOrders: [],
        lowStockVariants: [],
        deliveredSumTruncated: false,
        ordersScanTruncated: false,
      });
    },
  );
});

// -----------------------------------------------------------------------------
// 3. Recent Orders Sorting, 10-Row Cap & Schema Field Mapping
// -----------------------------------------------------------------------------

await run("Recent Orders sorts newest first, caps at 10 rows, and maps schema fields accurately", async () => {
  const rawOrders = Array.from({ length: 12 }, (_, idx) => {
    const day = String(idx + 1).padStart(2, "0");
    return {
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      order_number: `JV-2601${day}-10${day}`,
      customer_name: `Customer ${idx + 1}`,
      order_phone: "01712345678",
      delivery_zone: idx % 2 === 0 ? "inside_sylhet" : "outside_sylhet",
      total_bdt: 1250 + idx * 50,
      status: idx === 11 ? "Order Placed" : "Confirmed",
      stock_deducted: idx !== 11,
      created_at: `2026-01-${day}T10:00:00.000Z`,
    };
  });

  const shuffled = [rawOrders[2], rawOrders[11], rawOrders[0], ...rawOrders.slice(3, 11), rawOrders[1]];

  const built = dashboardService.buildAdminDashboardData({
    orderSummaryRows: shuffled,
    recentOrderRows: shuffled,
    productRows: [],
    variantRows: [],
  });

  assert.equal(built.recentOrders.length, 10);
  assert.equal(built.recentOrders[0].orderNumber, "JV-260112-1012");
  assert.equal(built.recentOrders[0].status, "Order Placed");
  assert.equal(built.recentOrders[0].stockDeducted, false);
  assert.equal(built.recentOrders[0].deliveryZoneLabel, "Outside Sylhet");
  assert.equal(built.recentOrders[9].orderNumber, "JV-260103-1003");

  const tableSource = readRepoFile("src/components/admin/AdminRecentOrdersTable.tsx");
  assert.match(tableSource, /\/admin\/orders\/\$\{encodeURIComponent\(order\.id\)\}/);
});

// -----------------------------------------------------------------------------
// 4. Low-Stock Watchlist Sorting (Pure Helper Compatibility)
// -----------------------------------------------------------------------------

await run("Low-Stock Watchlist sorts lowest stock first, then product name, then canonical size order", async () => {
  const built = dashboardService.buildAdminDashboardData({
    orderSummaryRows: [],
    recentOrderRows: [],
    productRows: [
      { id: "p-b", name: "Barcelona Home", club: "FC Barcelona", is_active: true },
      { id: "p-a", name: "Argentina Home", club: "Argentina", is_active: true },
    ],
    variantRows: [
      { id: "v-b-xl", product_id: "p-b", size: "XL", stock_quantity: 2, is_available: true },
      { id: "v-a-l", product_id: "p-a", size: "L", stock_quantity: 1, is_available: true },
      { id: "v-b-s", product_id: "p-b", size: "S", stock_quantity: 0, is_available: true },
      { id: "v-a-s", product_id: "p-a", size: "S", stock_quantity: 1, is_available: true },
      { id: "v-a-xxl", product_id: "p-a", size: "XXL", stock_quantity: 3, is_available: true },
    ],
  });

  assert.deepEqual(
    built.lowStockVariants.map((v) => `${v.productName}:${v.size}:${v.stockQuantity}`),
    [
      "Barcelona Home:S:0",
      "Argentina Home:S:1",
      "Argentina Home:L:1",
      "Barcelona Home:XL:2",
      "Argentina Home:XXL:3",
    ],
  );
});

// -----------------------------------------------------------------------------
// 5. Unconfigured & Unavailable Database Handling
// -----------------------------------------------------------------------------

await run("unconfigured Supabase returns ADMIN_DB_NOT_CONFIGURED without network calls", async () => {
  const restoreEnv = withSupabaseEnv(null);
  const originalFetch = globalThis.fetch;
  const calls = installFetchMock([]);

  try {
    const result = await withAuthenticatedAdminContext(() =>
      dashboardService.fetchAdminDashboardOverview(),
    );
    assert.deepEqual(result, {
      ok: false,
      error: "ADMIN_DB_NOT_CONFIGURED",
    });
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});

await run("database query error fails closed with ADMIN_DB_UNAVAILABLE and never returns partial metrics", async () => {
  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(5),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(3),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () =>
          jsonResponse(500, {
            code: "42P01",
            message: `upstream failure for 01712345678 with ${MOCK_SERVICE_KEY}`,
          }),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () => rangeResponse([{ id: "o-1", total_bdt: 5000 }], "0-0/1"),
      },
    ],
    async ({ errorLines }) => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.deepEqual(result, {
        ok: false,
        error: "ADMIN_DB_UNAVAILABLE",
      });

      const combined = errorLines.join("\n");
      assert.equal(combined.includes("01712345678"), false);
      assert.equal(combined.includes(MOCK_SERVICE_KEY), false);
    },
  );
});

// -----------------------------------------------------------------------------
// 6. Server-Only Guard, Write-Gate & Formatting Helpers
// -----------------------------------------------------------------------------

await run("Phase C modules enforce server-only isolation, keep ADMIN_WRITES_ENABLED off, and contain zero mutation controls", async () => {
  const serviceSource = readRepoFile("src/lib/server/admin/dashboard-service.ts");
  assert.match(serviceSource, /^import "server-only";/);

  assert.equal(config.areAdminWritesEnabled(), false);

  assert.equal(adminFormat.formatAdminTimestamp(null), "—");
  assert.equal(adminFormat.formatAdminTimestamp("not-a-date"), "—");
  assert.match(
    adminFormat.formatAdminTimestamp("2026-01-15T12:00:00.000Z"),
    /2026.*BST/,
  );

  for (const rel of [
    "src/components/admin/AdminKpiGrid.tsx",
    "src/components/admin/AdminRecentOrdersTable.tsx",
    "src/components/admin/AdminLowStockPanel.tsx",
    "src/components/admin/AdminDataUnavailablePanel.tsx",
    "src/app/admin/(panel)/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(src.includes('"use client"'), false, `${rel} should be a Server Component`);
    assert.equal(src.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
    assert.equal(src.includes("confirm_order_and_deduct_stock"), false);
  }
});

// =============================================================================
// LARGE DATASET (> 5,000 ROWS) & EDGE-CASE VERIFICATION (TESTS 1–7)
// =============================================================================

// TEST 1 — 6,250 Delivered Orders across 7 pages (6 x 1,000 + 1 x 250)
await run("TEST 1: sums 6,250 Delivered orders accurately across 7 paginated GET requests", async () => {
  const TOTAL_DELIVERED = 6_250;
  const allDeliveredRows = Array.from({ length: TOTAL_DELIVERED }, (_, i) => ({
    id: `deliv-${String(i + 1).padStart(6, "0")}`,
    total_bdt: 1200 + (i % 17) * 50,
  }));
  const expectedSum = allDeliveredRows.reduce((acc, row) => acc + row.total_bdt, 0);

  const pageSizesSeen = [];

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: ({ url }) => {
          const parsed = new URL(url);
          assert.equal(parsed.searchParams.get("order"), "id.asc");
          assert.equal(parsed.searchParams.get("limit"), "1000");

          const offset = Number(parsed.searchParams.get("offset"));
          const slice = allDeliveredRows.slice(offset, offset + 1000);
          pageSizesSeen.push(slice.length);

          const endIdx = offset + slice.length - 1;
          const contentRange =
            slice.length > 0
              ? `${offset}-${endIdx}/${TOTAL_DELIVERED}`
              : `*/${TOTAL_DELIVERED}`;
          return rangeResponse(slice, contentRange);
        },
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      // 6 pages of 1,000 + 1 page of 250 = 7 pages
      assert.deepEqual(pageSizesSeen, [1000, 1000, 1000, 1000, 1000, 1000, 250]);
      assert.equal(result.data.kpis.deliveredOrderCount, 6250);
      assert.equal(result.data.kpis.deliveredTotalBDT, expectedSum);
      assert.equal(result.data.kpis.deliveredSumTruncated, false);
      assert.equal(result.data.deliveredSumTruncated, false);
    },
  );
});

// TEST 2 — Exact Order Status Counts (5,412 Pending / 8,190 Confirmed + Shipped)
await run("TEST 2: uses Content-Range with limit=1 for exact >5,000 order status counts", async () => {
  let orderCountRowsTransferred = 0;

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: ({ url }) => {
          assert.equal(new URL(url).searchParams.get("limit"), "1");
          orderCountRowsTransferred += 1;
          return rangeResponse([{ id: "ord-p-1" }], "0-0/5412");
        },
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: ({ url }) => {
          assert.equal(new URL(url).searchParams.get("limit"), "1");
          orderCountRowsTransferred += 1;
          return rangeResponse([{ id: "ord-c-1" }], "0-0/8190");
        },
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async ({ detailedCalls }) => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      assert.equal(result.data.kpis.pendingConfirmationCount, 5412);
      assert.equal(result.data.kpis.confirmedOrInTransitCount, 8190);
      assert.equal(orderCountRowsTransferred, 2);

      const limit1Calls = detailedCalls.filter(
        (c) => new URL(c.url).searchParams.get("limit") === "1",
      );
      assert.equal(limit1Calls.length, 4);
      for (const c of limit1Calls) {
        assert.equal(c.prefer, "count=exact");
      }
    },
  );
});

// TEST 3 — Exact Product Counts (1,200 Active / 350 Inactive)
await run("TEST 3: uses Content-Range with limit=1 for exact Active (1,200) and Inactive (350) product counts", async () => {
  let productCountRowsTransferred = 0;

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: ({ url }) => {
          assert.equal(new URL(url).searchParams.get("limit"), "1");
          productCountRowsTransferred += 1;
          return rangeResponse([{ id: "prod-a-1" }], "0-0/1200");
        },
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: ({ url }) => {
          assert.equal(new URL(url).searchParams.get("limit"), "1");
          productCountRowsTransferred += 1;
          return rangeResponse([{ id: "prod-i-1" }], "0-0/350");
        },
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      assert.equal(result.data.kpis.activeProductCount, 1200);
      assert.equal(result.data.kpis.inactiveProductCount, 350);
      assert.equal(productCountRowsTransferred, 2);
    },
  );
});

// TEST 4 — Exact Low-stock Count (140 of 7,200 total variants) and 25-row Watchlist
await run("TEST 4: reports exact 140 qualifying low-stock count across 7,200 variants while returning sorted 25-row watchlist", async () => {
  // Build 25 qualifying watchlist rows with intentional tie-breaking cases (same stock, out-of-order IDs)
  const raw25Qualifying = Array.from({ length: 25 }, (_, i) => {
    const stock = Math.floor(i / 9); // 0, 1, 2 (all <= 3)
    // Reverse ID order inside ties to prove deterministic sort by ID ascending
    const idNum = String(25 - i).padStart(4, "0");
    const sizes = ["S", "M", "L", "XL", "XXL", "XXXL"];
    return {
      id: `var-${idNum}`,
      product_id: `prod-${idNum}`,
      size: sizes[i % sizes.length],
      stock_quantity: stock,
      is_available: true,
      products: {
        name: `Kit ${idNum}`,
        club: `Club ${idNum}`,
        is_active: true,
      },
    };
  });

  // Also test mapLowStockWatchlistRows directly with non-qualifying rows mixed in
  // (inactive parent product, unavailable variant, stock > 3) to verify strict exclusion
  const mixedForMapper = [
    ...raw25Qualifying,
    {
      id: "var-0000-inactive-parent",
      product_id: "prod-inactive",
      size: "S",
      stock_quantity: 0,
      is_available: true,
      products: { name: "Hidden Kit", club: "Hidden FC", is_active: false },
    },
    {
      id: "var-0000-unavailable",
      product_id: "prod-active",
      size: "M",
      stock_quantity: 0,
      is_available: false,
      products: { name: "Active Kit", club: "Active FC", is_active: true },
    },
    {
      id: "var-0000-healthy-stock",
      product_id: "prod-active",
      size: "L",
      stock_quantity: 4,
      is_available: true,
      products: { name: "Active Kit", club: "Active FC", is_active: true },
    },
  ];

  const mappedDirect = dashboardService.mapLowStockWatchlistRows(mixedForMapper);
  assert.equal(mappedDirect.length, 25);
  assert.equal(
    mappedDirect.some(
      (v) =>
        v.variantId.includes("inactive") ||
        v.variantId.includes("unavailable") ||
        v.variantId.includes("healthy"),
    ),
    false,
  );

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(1200),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: ({ url }) => {
          // Verify PostgREST inner-join filters & deterministic sort in query string
          assert.match(url, /products!inner\(name,club,is_active\)/);
          assert.match(url, /is_available=eq\.true/);
          assert.match(url, /stock_quantity=lte\.3/);
          assert.match(url, /products\.is_active=eq\.true/);
          assert.match(url, /order=stock_quantity\.asc,id\.asc/);
          assert.match(url, /limit=25\b/);
          // Simulate 140 qualifying low-stock variants out of 7,200 total variants
          return rangeResponse(raw25Qualifying, "0-24/140");
        },
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: () => rangeResponse([], "*/0"),
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      assert.equal(result.data.kpis.lowOrZeroStockVariantCount, 140);
      assert.equal(result.data.lowStockVariants.length, 25);

      // Verify lowest stock sorts first, and equal stock sorts deterministically by variantId ascending
      const list = result.data.lowStockVariants;
      for (let i = 1; i < list.length; i += 1) {
        const prev = list[i - 1];
        const curr = list[i];
        assert.ok(prev.stockQuantity <= curr.stockQuantity);
        if (prev.stockQuantity === curr.stockQuantity) {
          assert.ok(
            prev.variantId.localeCompare(curr.variantId) < 0,
            `expected ${prev.variantId} before ${curr.variantId}`,
          );
        }
      }
    },
  );
});

// TEST 5 — Pagination Safety Guard (terminates at MAX_PAGES = 100, withholds partial sum)
await run("TEST 5: Delivered COD pagination terminates at MAX_PAGES, preserves exact count, and withholds partial sum", async () => {
  let deliveredPageCalls = 0;
  const fullBatch = Array.from({ length: 1000 }, (_, i) => ({
    id: `endless-${i}`,
    total_bdt: 1500,
  }));

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(0),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: ({ url }) => {
          deliveredPageCalls += 1;
          const offset = Number(new URL(url).searchParams.get("offset"));
          return rangeResponse(fullBatch, `${offset}-${offset + 999}/250000`);
        },
      },
    ],
    async () => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);

      // Must stop strictly at DELIVERED_COD_MAX_PAGES (100)
      assert.equal(deliveredPageCalls, dashboardService.DELIVERED_COD_MAX_PAGES);
      assert.equal(result.data.kpis.deliveredOrderCount, 250000);
      assert.equal(result.data.kpis.deliveredSumTruncated, true);
      assert.equal(result.data.deliveredSumTruncated, true);
      // Partial sum (100,000 * 1,500) must NEVER be exposed as a complete total
      assert.equal(result.data.kpis.deliveredTotalBDT, null);

      // Verify UI source marks truncated Delivered COD as "Incomplete" rather than formatting a partial number
      const kpiGridSource = readRepoFile("src/components/admin/AdminKpiGrid.tsx");
      assert.match(kpiGridSource, /isDeliveredIncomplete[\s\S]*?"Incomplete"/);
      assert.match(kpiGridSource, /Sum Incomplete/);
    },
  );
});

// TEST 6 — Missing or Malformed Content-Range
await run("TEST 6: missing or malformed Content-Range fails closed with ADMIN_DB_UNAVAILABLE without silent zeros or infinite loops", async () => {
  const badHeaders = [
    undefined, // missing Content-Range header
    "0-0/*", // unknown total
    "0-999", // range only without total denominator
    "malformed-range",
  ];

  // 6A. Missing/malformed Content-Range on a KPI count query
  for (const badHeader of badHeaders) {
    await withMockedSupabase(
      [
        {
          match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
          respond: () => rangeResponse([{ id: "1" }], badHeader),
        },
        {
          match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
          respond: () => countFixture(10),
        },
        {
          match: (url) => url.includes("products?select=id&is_active=eq.true"),
          respond: () => countFixture(10),
        },
        {
          match: (url) => url.includes("products?select=id&is_active=eq.false"),
          respond: () => countFixture(0),
        },
        {
          match: (url) => url.includes("product_variants?select="),
          respond: () => rangeResponse([], "*/0"),
        },
        {
          match: (url) => url.includes("orders?select=id,order_number"),
          respond: () => ({ status: 200, body: [] }),
        },
        {
          match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
          respond: () => rangeResponse([], "*/0"),
        },
      ],
      async () => {
        const result = await dashboardService.fetchAdminDashboardOverview();
        assert.deepEqual(result, {
          ok: false,
          error: "ADMIN_DB_UNAVAILABLE",
        });
      },
    );
  }

  // 6B. Missing/malformed Content-Range on Delivered COD page 0 stops immediately (1 request, no infinite loop)
  for (const badHeader of badHeaders) {
    let deliveredAttempts = 0;

    await withMockedSupabase(
      [
        {
          match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
          respond: () => countFixture(4),
        },
        {
          match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
          respond: () => countFixture(2),
        },
        {
          match: (url) => url.includes("products?select=id&is_active=eq.true"),
          respond: () => countFixture(8),
        },
        {
          match: (url) => url.includes("products?select=id&is_active=eq.false"),
          respond: () => countFixture(1),
        },
        {
          match: (url) => url.includes("product_variants?select="),
          respond: () => rangeResponse([], "*/0"),
        },
        {
          match: (url) => url.includes("orders?select=id,order_number"),
          respond: () => ({ status: 200, body: [] }),
        },
        {
          match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
          respond: () => {
            deliveredAttempts += 1;
            return rangeResponse([{ id: "d-1", total_bdt: 1300 }], badHeader);
          },
        },
      ],
      async () => {
        const result = await dashboardService.fetchAdminDashboardOverview();
        assert.equal(deliveredAttempts, 1, "must abort on page 0 without looping");
        assert.deepEqual(result, {
          ok: false,
          error: "ADMIN_DB_UNAVAILABLE",
        });
      },
    );
  }
});

// TEST 7 — Explicit Read-Only Enforcement Across Multi-Page & Count Queries
await run("TEST 7: enforces strictly GET-only SELECT requests with zero POST/PATCH/PUT/DELETE, zero RPCs, and zero SQL mutations", async () => {
  const deliveredRows = Array.from({ length: 1_500 }, (_, i) => ({
    id: `ro-${String(i + 1).padStart(5, "0")}`,
    total_bdt: 1350,
  }));

  await withMockedSupabase(
    [
      {
        match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed"),
        respond: () => countFixture(12),
      },
      {
        match: (url) => url.includes("orders?select=id&status=in.(Confirmed,Shipped)"),
        respond: () => countFixture(8),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.true"),
        respond: () => countFixture(24),
      },
      {
        match: (url) => url.includes("products?select=id&is_active=eq.false"),
        respond: () => countFixture(3),
      },
      {
        match: (url) => url.includes("product_variants?select="),
        respond: () => rangeResponse([], "*/0"),
      },
      {
        match: (url) => url.includes("orders?select=id,order_number"),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("orders?select=id,total_bdt&status=eq.Delivered"),
        respond: ({ url }) => {
          const offset = Number(new URL(url).searchParams.get("offset"));
          const slice = deliveredRows.slice(offset, offset + 1000);
          return rangeResponse(slice, `${offset}-${offset + slice.length - 1}/1500`);
        },
      },
    ],
    async ({ calls, detailedCalls }) => {
      const result = await dashboardService.fetchAdminDashboardOverview();
      assert.equal(result.ok, true);
      assert.equal(detailedCalls.length, 8); // 4 counts + 1 watchlist + 1 recent + 2 delivered pages

      for (const call of calls) {
        assert.equal(call.method, "GET");
        assert.equal(call.body, null);
        assert.equal(call.url.includes("/rpc/"), false);
      }
    },
  );
});

summary();
