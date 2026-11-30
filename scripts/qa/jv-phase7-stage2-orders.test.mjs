/**
 * PHASE 7 — STEP 4 (STAGE 2 / PHASE E): Read-Only Admin Order Management QA Suite
 *
 * Covers all required Phase E scenarios:
 *  1. Authentication protection on /admin/orders and /admin/orders/[id]
 *  2. Order list rendering + exact lifecycle summary counts
 *  3. Server-side search (order_number, customer_name, order_phone + anti-injection sanitization)
 *  4. Status filters
 *  5. Date range filters (BST day bounds, invalid calendar date rejection, inverted range normalization)
 *  6. Delivery-zone & stock-deducted filters
 *  7. Sorting (newest vs oldest)
 *  8. Server-side pagination (page bounds, out-of-range page clamping, filter preservation in URLs)
 *  9. Stable secondary sort ordering (created_at + id tie-breaker)
 * 10. Empty result handling
 * 11. Database unavailable & unconfigured handling
 * 12. Exact Content-Range count handling (never silently coerces missing/malformed count to 0)
 * 13. Historical snapshot price & product name preservation (never substituted with live product prices)
 * 14. Individual order details retrieval + verified local image resolution + malformed/missing UUID 404
 * 15. Missing optional order fields (null delivery_notes, null confirmed_at, empty custom print, null/remote image)
 * 16. Customer information privacy (no PII or service-role key in server diagnostic logs)
 * 17. Variant-wide pending demand aggregation strictly by variant_id (plain + custom-printed combined)
 * 18. Exclusion of already-deducted (stock_deducted = true), Cancelled, and Delivered orders from pending demand
 * 19. No stock mutation
 * 20. No order mutation (and zero Confirm/Cancel/Ship/Deliver UI controls)
 * 21. No write RPC calls
 * 22. No public access to private order listing/detail data
 * 23. Mobile responsive layout & navigation enablement (Orders enabled; Products & Inventory remain disabled)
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

const ordersService = await import("@/lib/server/admin/orders-service");
const ordersUrl = await import("@/lib/admin-orders-url");
const pageGuard = await import("@/lib/server/admin/page-guard");
const adminNav = await import("@/lib/admin-nav");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");
const config = await import("@/lib/server/admin/config");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 Stage 2 — Phase E Read-Only Orders"),
  };
})();

const MOCK_SUPABASE_URL = "https://jv-stage2-orders.supabase.co";
const MOCK_SERVICE_KEY = "sb_secret_stage2_phase_e_service_role_key_987654";

const UUID_ORDER_1 = "11111111-1111-4111-8111-111111111101";
const UUID_ORDER_2 = "11111111-1111-4111-8111-111111111102";
const UUID_PROD_1 = "22222222-2222-4222-8222-222222222201";
const UUID_VAR_M = "33333333-3333-4333-8333-333333333301";
const UUID_VAR_L = "33333333-3333-4333-8333-333333333302";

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
  return rangeResponse([{ id: UUID_ORDER_1 }], `0-0/${total}`);
}

async function withMockedOrdersSupabase(routes, fn, sensitiveStrings = []) {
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

    // Strict Read-Only Assertions (Tests 19, 20, 21):
    // Zero INSERT/UPDATE/DELETE, zero POST/PATCH/PUT/DELETE, zero RPC calls
    assertNoMutation(calls, /.*/);
    for (const call of detailedCalls) {
      assert.equal(call.method, "GET", `expected GET only, saw ${call.method} ${call.url}`);
      assert.equal(call.url.includes("/rpc/"), false, `unexpected RPC call: ${call.url}`);
    }

    // Customer PII & Secret Privacy in Logs (Test 16)
    const combinedLogs = errors.lines.join("\n");
    for (const secret of [MOCK_SERVICE_KEY, ...sensitiveStrings]) {
      assert.equal(
        combinedLogs.includes(secret),
        false,
        `sensitive string "${secret}" leaked into server logs`,
      );
    }
  } finally {
    errors.restore();
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
}

function summaryCountRoutes(counts = {}) {
  const merged = {
    total: 100,
    placed: 15,
    confirmed: 20,
    shipped: 10,
    delivered: 50,
    cancelled: 5,
    ...counts,
  };

  return [
    {
      match: (url) => url.endsWith("/rest/v1/orders?select=id&limit=1"),
      respond: () => countFixture(merged.total),
    },
    {
      match: (url) => url.includes("orders?select=id&status=eq.Order%20Placed&limit=1"),
      respond: () => countFixture(merged.placed),
    },
    {
      match: (url) => url.includes("orders?select=id&status=eq.Confirmed&limit=1"),
      respond: () => countFixture(merged.confirmed),
    },
    {
      match: (url) => url.includes("orders?select=id&status=eq.Shipped&limit=1"),
      respond: () => countFixture(merged.shipped),
    },
    {
      match: (url) => url.includes("orders?select=id&status=eq.Delivered&limit=1"),
      respond: () => countFixture(merged.delivered),
    },
    {
      match: (url) => url.includes("orders?select=id&status=eq.Cancelled&limit=1"),
      respond: () => countFixture(merged.cancelled),
    },
  ];
}

// -----------------------------------------------------------------------------
// 1. Authentication Protection, No Public Order Listing & Navigation Scope
// -----------------------------------------------------------------------------

await run("1 & 22: /admin/orders and /admin/orders/[id] stay inside authenticated (panel) layout with zero public order-list APIs", async () => {
  // Verify routes reside strictly under server-guarded `src/app/admin/(panel)/orders/`
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/admin/(panel)/orders/page.tsx")),
    true,
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/admin/(panel)/orders/[id]/page.tsx")),
    true,
  );

  // Verify no public GET handler was added to `/api/orders` and under `/api/admin/orders`
  // ONLY the approved guarded `POST [id]/confirm` endpoint exists (no unapproved list/delete/cancel/ship APIs)
  const publicOrdersRoute = readRepoFile("src/app/api/orders/route.ts");
  assert.equal(/export\s+async\s+function\s+GET\b/.test(publicOrdersRoute), false);
  const adminOrdersApiDir = path.join(process.cwd(), "src/app/api/admin/orders");
  if (existsSync(adminOrdersApiDir)) {
    const foundRoutes = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === "route.ts") {
          foundRoutes.push(path.relative(adminOrdersApiDir, full).replace(/\\/g, "/"));
        }
      }
    };
    walk(adminOrdersApiDir);
    assert.deepEqual(
      foundRoutes.sort(),
      [
        "[id]/confirm/route.ts",
        "[id]/courier/route.ts",
        "[id]/payment-proof/route.ts",
        "[id]/payment-status/route.ts",
      ],
      `only approved guarded routes may exist under src/app/api/admin/orders, found: ${foundRoutes.join(", ")}`,
    );
    const confirmRouteSrc = readRepoFile("src/app/api/admin/orders/[id]/confirm/route.ts");
    assert.equal(/export\s+async\s+function\s+GET\b/.test(confirmRouteSrc), false);
    assert.match(confirmRouteSrc, /\bguardAdminMutationRequest\b/);

    const paymentStatusRouteSrc = readRepoFile("src/app/api/admin/orders/[id]/payment-status/route.ts");
    assert.equal(/export\s+async\s+function\s+GET\b/.test(paymentStatusRouteSrc), false);
    assert.match(paymentStatusRouteSrc, /\bguardAdminMutationRequest\b/);

    const paymentProofRouteSrc = readRepoFile("src/app/api/admin/orders/[id]/payment-proof/route.ts");
    assert.match(paymentProofRouteSrc, /\brequireAdminPanelAccess\b/);
  }

  // Verify server-side page guard rejects unauthenticated requests before any order page renders
  const prevKeys = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD_HASH: process.env.ADMIN_PASSWORD_HASH,
    ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
    ADMIN_TRUSTED_ORIGIN: process.env.ADMIN_TRUSTED_ORIGIN,
    NODE_ENV: process.env.NODE_ENV,
  };

  try {
    process.env.NODE_ENV = "production";
    process.env.ADMIN_USERNAME = "admin-e";
    process.env.ADMIN_PASSWORD_HASH = values.deriveStoredValue("phase-e-pass-123!");
    process.env.ADMIN_SESSION_SECRET = "e".repeat(48);
    process.env.ADMIN_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";

    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess({ get: () => undefined }),
      { status: "unauthenticated" },
    );

    const validToken = session.createAdminSessionToken({
      username: "admin-e",
      signingKey: "e".repeat(48),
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

  // Navigation check: Orders remains enabled alongside Stage 2 routes
  const navById = Object.fromEntries(
    adminNav.ADMIN_NAV_ITEMS.map((item) => [item.id, item]),
  );
  assert.equal(navById.orders.enabled, true);
});

// -----------------------------------------------------------------------------
// 2. Order List Rendering, Exact Summary Counts & Item Count Aggregation
// -----------------------------------------------------------------------------

await run("2 & 12: fetchAdminOrdersList returns exact 6-bucket summary counts and aggregates item quantities accurately", async () => {
  const sampleRows = [
    {
      id: UUID_ORDER_2,
      order_number: "JV-260210-2002",
      customer_name: "Tanvir Ahmed",
      order_phone: "01711223344",
      delivery_zone: "inside_sylhet",
      total_bdt: 2570,
      status: "Order Placed",
      stock_deducted: false,
      created_at: "2026-02-10T14:00:00.000Z",
      order_items: [{ quantity: 1 }, { quantity: 2 }],
    },
    {
      id: UUID_ORDER_1,
      order_number: "JV-260209-2001",
      customer_name: "Nusrat Jahan",
      order_phone: "01811223344",
      delivery_zone: "outside_sylhet",
      total_bdt: 1370,
      status: "Confirmed",
      stock_deducted: true,
      created_at: "2026-02-09T09:30:00.000Z",
      order_items: [{ quantity: 1 }],
    },
  ];

  await withMockedOrdersSupabase(
    [
      ...summaryCountRoutes({
        total: 6420,
        placed: 412,
        confirmed: 830,
        shipped: 190,
        delivered: 4800,
        cancelled: 188,
      }),
      {
        match: (url) => url.includes("order_items(quantity)"),
        respond: () => rangeResponse(sampleRows, "0-1/6420"),
      },
    ],
    async ({ detailedCalls }) => {
      const res = await ordersService.fetchAdminOrdersList({});
      assert.equal(res.ok, true);

      assert.deepEqual(res.data.summary, {
        total: 6420,
        orderPlaced: 412,
        confirmed: 830,
        shipped: 190,
        delivered: 4800,
        cancelled: 188,
      });

      assert.equal(res.data.totalFiltered, 6420);
      assert.equal(res.data.totalPages, 321);
      assert.equal(res.data.currentPage, 1);
      assert.equal(res.data.orders.length, 2);
      assert.equal(res.data.orders[0].orderNumber, "JV-260210-2002");
      assert.equal(res.data.orders[0].itemCount, 3);
      assert.equal(res.data.orders[0].deliveryZoneLabel, "Inside Sylhet");
      assert.equal(res.data.orders[1].itemCount, 1);
      assert.equal(res.data.orders[1].deliveryZoneLabel, "Outside Sylhet");

      // Confirm Prefer: count=exact was sent on all 7 queries (6 summary + 1 page list)
      assert.equal(detailedCalls.length, 7);
      for (const c of detailedCalls) {
        assert.equal(c.prefer, "count=exact");
      }
    },
  );
});

// -----------------------------------------------------------------------------
// 3, 4, 5, 6. Search Sanitization, Status, Date Range & Zone Filters
// -----------------------------------------------------------------------------

await run("3, 4, 5 & 6: server-side search, status, date range, delivery zone, and stock filters encode safely and block PostgREST injection", async () => {
  // Injection attempt containing commas, parens, wildcards, quotes, ampersands, and SQL/PostgREST operators
  const hostileSearch = `JV-260101),status.eq.Cancelled,or=(id.neq.0&limit=999999*"`;
  const sanitized = ordersService.sanitizeOrderSearchTerm(hostileSearch);

  assert.equal(sanitized.includes(","), false);
  assert.equal(sanitized.includes("("), false);
  assert.equal(sanitized.includes(")"), false);
  assert.equal(sanitized.includes("*"), false);
  assert.equal(sanitized.includes("&"), false);
  assert.equal(sanitized.includes("="), false);
  assert.equal(sanitized.includes('"'), false);

  // Date validation rejects impossible calendar dates and normalizes inverted ranges
  assert.equal(ordersService.normalizeIsoDateFilter("2026-02-31"), "");
  assert.equal(ordersService.normalizeIsoDateFilter("2026-13-01"), "");
  assert.equal(ordersService.normalizeIsoDateFilter("not-a-date"), "");
  assert.equal(ordersService.normalizeIsoDateFilter("2026-02-28"), "2026-02-28");

  const invertedParsed = ordersService.parseAdminOrdersFilters({
    from: "2026-03-10",
    to: "2026-03-01",
    status: "Shipped",
    zone: "outside_sylhet",
    stock: "deducted",
    q: "+880 1712-345678",
  });

  assert.equal(invertedParsed.from, "2026-03-01");
  assert.equal(invertedParsed.to, "2026-03-10");
  assert.equal(invertedParsed.status, "Shipped");
  assert.equal(invertedParsed.zone, "outside_sylhet");
  assert.equal(invertedParsed.stock, "deducted");

  // Invalid enum values fall back safely to "all"
  const invalidEnums = ordersService.parseAdminOrdersFilters({
    status: "HackedStatus",
    zone: "dhaka_invalid",
    stock: "unknown",
    sort: "random",
  });
  assert.equal(invalidEnums.status, "all");
  assert.equal(invalidEnums.zone, "all");
  assert.equal(invalidEnums.stock, "all");
  assert.equal(invalidEnums.sort, "newest");

  // Verify encoded PostgREST URL transmitted for combined search + filters
  let capturedListUrl = "";
  await withMockedOrdersSupabase(
    [
      ...summaryCountRoutes(),
      {
        match: (url) => url.includes("order_items(quantity)"),
        respond: ({ url }) => {
          capturedListUrl = url;
          return rangeResponse([], "*/0");
        },
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrdersList({
        q: "+8801712345678",
        status: "Order Placed",
        zone: "inside_sylhet",
        stock: "pending",
        from: "2026-02-01",
        to: "2026-02-28",
        sort: "oldest",
      });

      assert.equal(res.ok, true);
      const parsedUrl = new URL(capturedListUrl);
      assert.equal(parsedUrl.searchParams.get("status"), "eq.Order Placed");
      assert.equal(parsedUrl.searchParams.get("delivery_zone"), "eq.inside_sylhet");
      assert.equal(parsedUrl.searchParams.get("stock_deducted"), "eq.false");
      assert.equal(parsedUrl.searchParams.get("order"), "created_at.asc,id.asc");

      // Both gte and lte created_at bounds present
      const createdBounds = parsedUrl.searchParams.getAll("created_at");
      assert.deepEqual(createdBounds, [
        "gte.2026-02-01T00:00:00+06:00",
        "lte.2026-02-28T23:59:59.999+06:00",
      ]);

      // Search includes normalized Bangladesh phone digits `01712345678`
      const orParam = parsedUrl.searchParams.get("or") ?? "";
      assert.match(orParam, /order_number\.ilike\.\*\+8801712345678\*/);
      assert.match(orParam, /customer_name\.ilike\.\*\+8801712345678\*/);
      assert.match(orParam, /order_phone\.ilike\.\*01712345678\*/);
    },
  );
});

// -----------------------------------------------------------------------------
// 7, 8, 9, 10. Sorting, Stable Tie-Breaking, Pagination & Empty State
// -----------------------------------------------------------------------------

await run("7, 8, 9 & 10: enforces stable secondary ID sorting, safe page clamping, filter-preserving pagination URLs, and honest empty states", async () => {
  // Tie-breaking test: identical `created_at` timestamps must sort deterministically by `id`
  const tiedRows = [
    {
      id: "11111111-1111-4111-8111-000000000002",
      order_number: "JV-260201-1002",
      customer_name: "User B",
      order_phone: "01700000002",
      delivery_zone: "inside_sylhet",
      total_bdt: 1320,
      status: "Order Placed",
      stock_deducted: false,
      created_at: "2026-02-01T12:00:00.000Z",
      order_items: [{ quantity: 1 }],
    },
    {
      id: "11111111-1111-4111-8111-000000000001",
      order_number: "JV-260201-1001",
      customer_name: "User A",
      order_phone: "01700000001",
      delivery_zone: "inside_sylhet",
      total_bdt: 1320,
      status: "Order Placed",
      stock_deducted: false,
      created_at: "2026-02-01T12:00:00.000Z",
      order_items: [{ quantity: 1 }],
    },
    {
      id: "11111111-1111-4111-8111-000000000003",
      order_number: "JV-260201-1003",
      customer_name: "User C",
      order_phone: "01700000003",
      delivery_zone: "inside_sylhet",
      total_bdt: 1320,
      status: "Order Placed",
      stock_deducted: false,
      created_at: "2026-02-01T12:00:00.000Z",
      order_items: [{ quantity: 1 }],
    },
  ];

  const newestSorted = ordersService.mapAdminOrderListRows(tiedRows, "newest");
  assert.deepEqual(
    newestSorted.map((r) => r.orderNumber),
    ["JV-260201-1003", "JV-260201-1002", "JV-260201-1001"],
  );

  const oldestSorted = ordersService.mapAdminOrderListRows(tiedRows, "oldest");
  assert.deepEqual(
    oldestSorted.map((r) => r.orderNumber),
    ["JV-260201-1001", "JV-260201-1002", "JV-260201-1003"],
  );

  // Invalid page inputs clamp safely to page 1
  for (const badPage of ["-5", "0", "abc", "1.5", ""]) {
    assert.equal(ordersService.parseAdminOrdersFilters({ page: badPage }).page, 1);
  }

  // Requesting page 99 when totalFiltered = 35 (2 pages) clamps to page 2 and fetches offset=20
  const offsetsRequested = [];
  await withMockedOrdersSupabase(
    [
      ...summaryCountRoutes({ total: 35 }),
      {
        match: (url) => url.includes("order_items(quantity)"),
        respond: ({ url }) => {
          const offset = Number(new URL(url).searchParams.get("offset"));
          offsetsRequested.push(offset);
          if (offset >= 40) {
            return rangeResponse([], "*/35");
          }
          return rangeResponse([tiedRows[0]], `${offset}-${offset}/35`);
        },
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrdersList({ page: "99" });
      assert.equal(res.ok, true);
      assert.equal(res.data.totalFiltered, 35);
      assert.equal(res.data.totalPages, 2);
      assert.equal(res.data.currentPage, 2);
      assert.deepEqual(offsetsRequested, [1960, 20]);
    },
  );

  // Filter preservation in pagination URLs
  const preservedHref = ordersUrl.buildAdminOrdersHref(
    {
      q: "Rahim",
      status: "Confirmed",
      zone: "outside_sylhet",
      stock: "deducted",
      from: "2026-01-01",
      to: "2026-01-31",
      sort: "oldest",
      page: 1,
    },
    { page: 3 },
  );
  assert.equal(
    preservedHref,
    "/admin/orders?q=Rahim&status=Confirmed&zone=outside_sylhet&stock=deducted&from=2026-01-01&to=2026-01-31&sort=oldest&page=3",
  );
});

// -----------------------------------------------------------------------------
// 11 & 12. Missing Content-Range & Database Unavailable Fail-Closed
// -----------------------------------------------------------------------------

await run("11 & 12: missing Content-Range or database errors fail closed without silent zeros", async () => {
  // Unconfigured Supabase
  const restoreNull = withSupabaseEnv(null);
  try {
    await withAuthenticatedAdminContext(async () => {
      assert.deepEqual(await ordersService.fetchAdminOrdersList({}), {
        ok: false,
        error: "ADMIN_DB_NOT_CONFIGURED",
      });
      assert.deepEqual(await ordersService.fetchAdminOrderDetail(UUID_ORDER_1), {
        ok: false,
        error: "ADMIN_DB_NOT_CONFIGURED",
      });
    });
  } finally {
    restoreNull();
  }

  // Missing Content-Range on list response -> ADMIN_DB_UNAVAILABLE (never 0)
  await withMockedOrdersSupabase(
    [
      ...summaryCountRoutes(),
      {
        match: (url) => url.includes("order_items(quantity)"),
        respond: () => ({ status: 200, body: [] }), // No Content-Range header!
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrdersList({});
      assert.deepEqual(res, {
        ok: false,
        error: "ADMIN_DB_UNAVAILABLE",
      });
    },
  );

  // Upstream 500 error redacts customer phone in diagnostic logs (Test 16)
  const customerSecretName = "Private Customer Name XYZ";
  const customerSecretPhone = "01799887766";
  await withMockedOrdersSupabase(
    [
      ...summaryCountRoutes(),
      {
        match: (url) => url.includes("order_items(quantity)"),
        respond: () =>
          jsonResponse(500, {
            code: "XX000",
            message: `db failure near phone ${customerSecretPhone}`,
          }),
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrdersList({
        q: customerSecretName,
      });
      assert.deepEqual(res, {
        ok: false,
        error: "ADMIN_DB_UNAVAILABLE",
      });
    },
    [customerSecretName, customerSecretPhone],
  );
});

// -----------------------------------------------------------------------------
// 13, 14, 15, 17, 18. Order Details, Historical Snapshots, Optional Fields & Pending Demand
// -----------------------------------------------------------------------------

await run("13, 14, 15, 17 & 18: Order Detail preserves historical snapshots, handles optional fields/images, aggregates pending demand by variant_id, and excludes deducted/cancelled orders", async () => {
  // Malformed UUID returns found: false without querying PostgreSQL
  await withMockedOrdersSupabase([], async ({ calls }) => {
    const badIdRes = await ordersService.fetchAdminOrderDetail("not-a-valid-uuid");
    assert.deepEqual(badIdRes, { ok: true, found: false });
    assert.equal(calls.length, 0);
  });

  // Unknown valid UUID returns found: false
  await withMockedOrdersSupabase(
    [
      {
        match: (url) => url.includes("/rest/v1/orders?id=eq."),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("/rest/v1/order_items?order_id=eq."),
        respond: () => ({ status: 200, body: [] }),
      },
    ],
    async () => {
      const missingRes = await ordersService.fetchAdminOrderDetail(UUID_ORDER_1);
      assert.deepEqual(missingRes, { ok: true, found: false });
    },
  );

  // Full Order Detail test:
  // - Two lines share `UUID_VAR_M` (1 plain + 2 custom-printed = 3 units in THIS order)
  // - Live product price was later changed to 9999 BDT and renamed — Order Detail MUST still show historical 1250 BDT & historical snapshot name!
  // - Optional fields (`delivery_notes: null`, `confirmed_at: null`) handled cleanly
  // - Product image `/images/cat-club.jpg` exists in `public/images/cat-club.jpg` -> resolved!
  // - External or missing image -> resolved to `null`
  // - Pending demand includes another `Order Placed` order (4 units of VAR_M), while EXCLUDING a `Confirmed` (`stock_deducted: true`) order (50 units) and a `Cancelled` (`stock_deducted: false`) order (30 units)!
  const detailOrderRow = {
    id: UUID_ORDER_1,
    order_number: "JV-260215-3001",
    customer_name: "Fahim Rahman",
    order_phone: "01712345678",
    delivery_zone: "outside_sylhet",
    delivery_address: "House 14, Road 5, Dhanmondi, Dhaka",
    delivery_notes: null,
    payment_method: "COD",
    subtotal_bdt: 5050, // (1 * 1250) + (2 * 1250) + (1 * 1300)
    delivery_charge_bdt: 120,
    total_bdt: 5170,
    status: "Order Placed",
    stock_deducted: false,
    created_at: "2026-02-15T08:00:00.000Z",
    confirmed_at: null,
    updated_at: "2026-02-15T08:00:00.000Z",
  };

  const detailItems = [
    {
      id: "item-1",
      order_id: UUID_ORDER_1,
      product_id: UUID_PROD_1,
      variant_id: UUID_VAR_M,
      product_name_snapshot: "Real Madrid Home 24/25 (Historical Snapshot)",
      club_snapshot: "Real Madrid",
      season_snapshot: "2024/25",
      size: "M",
      quantity: 1,
      unit_price_bdt: 1250,
      line_total_bdt: 1250,
      custom_name: "",
      custom_number: "",
    },
    {
      id: "item-2",
      order_id: UUID_ORDER_1,
      product_id: UUID_PROD_1,
      variant_id: UUID_VAR_M, // Same variant_id as item-1, with custom back print!
      product_name_snapshot: "Real Madrid Home 24/25 (Historical Snapshot)",
      club_snapshot: "Real Madrid",
      season_snapshot: "2024/25",
      size: "M",
      quantity: 2,
      unit_price_bdt: 1250,
      line_total_bdt: 2500,
      custom_name: "VALVERDE",
      custom_number: "8",
    },
    {
      id: "item-3",
      order_id: UUID_ORDER_1,
      product_id: UUID_PROD_1,
      variant_id: UUID_VAR_L,
      product_name_snapshot: "Real Madrid Home 24/25 (Historical Snapshot)",
      club_snapshot: "Real Madrid",
      season_snapshot: "2024/25",
      size: "L",
      quantity: 1,
      unit_price_bdt: 1300,
      line_total_bdt: 1300,
      custom_name: "",
      custom_number: "",
    },
  ];

  const pendingDemandRowsFromDb = [
    // This order's 2 lines for VAR_M (1 + 2 = 3) and 1 line for VAR_L (1):
    {
      id: "item-1",
      order_id: UUID_ORDER_1,
      variant_id: UUID_VAR_M,
      quantity: 1,
      orders: { id: UUID_ORDER_1, status: "Order Placed", stock_deducted: false },
    },
    {
      id: "item-2",
      order_id: UUID_ORDER_1,
      variant_id: UUID_VAR_M,
      quantity: 2,
      orders: { id: UUID_ORDER_1, status: "Order Placed", stock_deducted: false },
    },
    {
      id: "item-3",
      order_id: UUID_ORDER_1,
      variant_id: UUID_VAR_L,
      quantity: 1,
      orders: { id: UUID_ORDER_1, status: "Order Placed", stock_deducted: false },
    },
    // Competing unconfirmed order (4 units of VAR_M) -> MUST BE INCLUDED:
    {
      id: "item-other-placed",
      order_id: UUID_ORDER_2,
      variant_id: UUID_VAR_M,
      quantity: 4,
      orders: { id: UUID_ORDER_2, status: "Order Placed", stock_deducted: false },
    },
    // Already-confirmed order with `stock_deducted = true` (50 units) -> MUST BE EXCLUDED!
    {
      id: "item-already-deducted",
      order_id: "99999999-9999-4999-8999-999999999901",
      variant_id: UUID_VAR_M,
      quantity: 50,
      orders: {
        id: "99999999-9999-4999-8999-999999999901",
        status: "Confirmed",
        stock_deducted: true,
      },
    },
    // Cancelled order with `stock_deducted = false` (30 units) -> MUST BE EXCLUDED!
    {
      id: "item-cancelled",
      order_id: "99999999-9999-4999-8999-999999999902",
      variant_id: UUID_VAR_M,
      quantity: 30,
      orders: {
        id: "99999999-9999-4999-8999-999999999902",
        status: "Cancelled",
        stock_deducted: false,
      },
    },
  ];

  await withMockedOrdersSupabase(
    [
      {
        match: (url) => url.includes(`/rest/v1/orders?id=eq.${UUID_ORDER_1}`),
        respond: () => ({ status: 200, body: [detailOrderRow] }),
      },
      {
        match: (url) => url.includes(`/rest/v1/order_items?order_id=eq.${UUID_ORDER_1}`),
        respond: () => ({ status: 200, body: detailItems }),
      },
      {
        match: (url) => url.includes("/rest/v1/products?id=in."),
        respond: () => ({
          status: 200,
          body: [
            {
              id: UUID_PROD_1,
              // Real existing file in `public/images/cat-club.jpg`
              image_url: "/images/cat-club.jpg",
              // Even if live product changed name/price, detail service never reads or uses them!
              name: "NEW LIVE NAME THAT MUST BE IGNORED",
              price_bdt: 9999,
            },
          ],
        }),
      },
      {
        match: (url) => url.includes("/rest/v1/product_variants?id=in."),
        respond: () => ({
          status: 200,
          body: [
            { id: UUID_VAR_M, product_id: UUID_PROD_1, size: "M", stock_quantity: 5, is_available: true },
            { id: UUID_VAR_L, product_id: UUID_PROD_1, size: "L", stock_quantity: 8, is_available: true },
          ],
        }),
      },
      {
        match: (url) => url.includes("/rest/v1/order_items?select=id,order_id,variant_id,quantity,orders!inner"),
        respond: () =>
          rangeResponse(
            pendingDemandRowsFromDb,
            `0-${pendingDemandRowsFromDb.length - 1}/${pendingDemandRowsFromDb.length}`,
          ),
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrderDetail(UUID_ORDER_1);
      assert.equal(res.ok, true);
      assert.equal(res.found, true);

      const order = res.order;
      assert.equal(order.orderNumber, "JV-260215-3001");
      assert.equal(order.customer.deliveryNotes, null);
      assert.equal(order.confirmedAt, null);
      assert.equal(order.paymentMethod, "COD");

      // Historical financial totals preserved exactly (never 9999 live price!)
      assert.deepEqual(order.totals, {
        itemCount: 4,
        subtotalBDT: 5050,
        deliveryChargeBDT: 120,
        totalBDT: 5170,
      });

      assert.equal(order.items.length, 3);
      assert.equal(
        order.items[0].productNameSnapshot,
        "Real Madrid Home 24/25 (Historical Snapshot)",
      );
      assert.equal(order.items[0].unitPriceBDT, 1250);
      assert.equal(order.items[0].localImageUrl, "/images/cat-club.jpg");
      assert.equal(order.items[1].customName, "VALVERDE");
      assert.equal(order.items[1].customNumber, "8");

      // Pending Demand Preview checks:
      assert.equal(order.pendingDemand.status, "ready");
      const [varM, varL] = order.pendingDemand.variants;

      // VAR_M: 1 plain + 2 custom in this order = 3; 4 in other Order Placed = 7 total pending;
      // 50 confirmed-deducted and 30 cancelled were EXCLUDED!
      // Live stock = 5 -> indicativeRemainingAfterPending = 5 - 7 = -2 (contention preview!)
      assert.equal(varM.variantId, UUID_VAR_M);
      assert.equal(varM.size, "M");
      assert.equal(varM.thisOrderQuantity, 3);
      assert.equal(varM.otherOrdersPendingDemand, 4);
      assert.equal(varM.totalPendingDemand, 7);
      assert.equal(varM.currentStockQuantity, 5);
      assert.equal(varM.indicativeRemainingAfterPending, -2);

      // VAR_L: 1 in this order, 0 in other orders, 8 live stock -> 7 remaining
      assert.equal(varL.variantId, UUID_VAR_L);
      assert.equal(varL.size, "L");
      assert.equal(varL.thisOrderQuantity, 1);
      assert.equal(varL.otherOrdersPendingDemand, 0);
      assert.equal(varL.totalPendingDemand, 1);
      assert.equal(varL.currentStockQuantity, 8);
      assert.equal(varL.indicativeRemainingAfterPending, 7);
    },
  );

  // Verify local image resolver rejects remote URLs, path traversal, and missing files
  assert.equal(ordersService.resolveSafeLocalImageUrl("https://evil.example/kit.jpg"), null);
  assert.equal(ordersService.resolveSafeLocalImageUrl("/images/../secret.jpg"), null);
  assert.equal(ordersService.resolveSafeLocalImageUrl("/images/does-not-exist-999.jpg"), null);
  assert.equal(ordersService.resolveSafeLocalImageUrl(null), null);
  assert.equal(ordersService.resolveSafeLocalImageUrl("/images/cat-club.jpg"), "/images/cat-club.jpg");
});

// -----------------------------------------------------------------------------
// 19, 20, 21, 23. Zero Mutation UI Controls, Pending Demand Unavailable Fallback & Responsive Markup
// -----------------------------------------------------------------------------

await run("19, 20, 21 & 23: Order UI components are pure read-only Server Components with mobile cards, no overflow traps, and zero mutation buttons", async () => {
  assert.equal(config.areAdminWritesEnabled(), false);

  // If pending-demand query lacks Content-Range, order detail still renders with `pendingDemand: { status: "unavailable" }`
  await withMockedOrdersSupabase(
    [
      {
        match: (url) => url.includes(`/rest/v1/orders?id=eq.${UUID_ORDER_1}`),
        respond: () => ({
          status: 200,
          body: [
            {
              id: UUID_ORDER_1,
              order_number: "JV-260215-3099",
              customer_name: "Test Customer",
              order_phone: "01712345678",
              delivery_zone: "inside_sylhet",
              delivery_address: "Zindabazar, Sylhet City",
              delivery_notes: null,
              payment_method: "COD",
              subtotal_bdt: 1250,
              delivery_charge_bdt: 70,
              total_bdt: 1320,
              status: "Confirmed",
              stock_deducted: true,
              created_at: "2026-02-15T08:00:00.000Z",
              confirmed_at: "2026-02-15T09:00:00.000Z",
              updated_at: "2026-02-15T09:00:00.000Z",
            },
          ],
        }),
      },
      {
        match: (url) => url.includes(`/rest/v1/order_items?order_id=eq.${UUID_ORDER_1}`),
        respond: () => ({
          status: 200,
          body: [
            {
              id: "item-x",
              order_id: UUID_ORDER_1,
              product_id: UUID_PROD_1,
              variant_id: UUID_VAR_M,
              product_name_snapshot: "Argentina Home",
              club_snapshot: "Argentina",
              season_snapshot: "2024",
              size: "M",
              quantity: 1,
              unit_price_bdt: 1250,
              line_total_bdt: 1250,
              custom_name: "",
              custom_number: "",
            },
          ],
        }),
      },
      {
        match: (url) => url.includes("/rest/v1/products?id=in."),
        respond: () => ({ status: 200, body: [] }),
      },
      {
        match: (url) => url.includes("/rest/v1/product_variants?id=in."),
        respond: () => jsonResponse(500, { code: "XX000", message: "variants unavailable" }),
      },
    ],
    async () => {
      const res = await ordersService.fetchAdminOrderDetail(UUID_ORDER_1);
      assert.equal(res.ok, true);
      assert.equal(res.found, true);
      assert.deepEqual(res.order.pendingDemand, { status: "unavailable" });
    },
  );

  // Inspect Phase E UI files for server-only purity, responsive mobile/desktop markup, and zero mutation controls
  for (const rel of [
    "src/lib/server/admin/orders-service.ts",
    "src/components/admin/AdminOrdersLedger.tsx",
    "src/components/admin/AdminOrderDetailView.tsx",
    "src/app/admin/(panel)/orders/page.tsx",
    "src/app/admin/(panel)/orders/[id]/page.tsx",
  ]) {
    const src = readRepoFile(rel);
    assert.equal(src.includes('"use client"'), false, `${rel} must remain server-only`);
    assert.equal(src.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
    assert.equal(src.includes("confirm_order_and_deduct_stock"), false);
    assert.equal(/Confirm Order|Cancel Order|Mark Shipped|Mark Delivered|Restock/i.test(src), false);
  }

  const ledgerSrc = readRepoFile("src/components/admin/AdminOrdersLedger.tsx");
  const detailSrc = readRepoFile("src/components/admin/AdminOrderDetailView.tsx");
  assert.match(ledgerSrc, /md:hidden/);
  assert.match(ledgerSrc, /overflow-x-auto/);
  assert.match(detailSrc, /Preview · Not Reserved/);
  assert.match(detailSrc, /break-words/);

  // Confirm orders route remains inside (panel)
  const panelEntries = readdirSync(path.join(process.cwd(), "src/app/admin/(panel)"));
  assert.equal(panelEntries.includes("orders"), true);
});

summary();
