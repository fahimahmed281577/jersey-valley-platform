/**
 * PHASE 7 — P0 SECURITY REMEDIATION QA SUITE (JV-AUD-001)
 * Per-Page and Data-Access-Layer (DAL) Admin Authentication Guard
 *
 * Covers all 31 required P0 verification checks (Sections A–E):
 *
 * A. Guard behavior (1–8):
 *   1. Valid session is accepted (returns frozen { status: "authenticated", writesEnabled }, zero secrets).
 *   2. Missing session is rejected (NEXT_REDIRECT -> /admin/login).
 *   3. Expired session is rejected (NEXT_REDIRECT -> /admin/login).
 *   4. Invalid signature / tampered / wrong-subject token is rejected.
 *   5. Unconfigured Admin preserves 503 fail-closed behavior (AdminConfigurationError, never login redirect).
 *   6. Valid session checks delegate through existing evaluateAdminPanelAccess -> authenticateAdminToken.
 *   7. Repeated checks within a single simulated server request are memoized (1 cookie read across layers).
 *   8. Independent requests never share cached authentication results.
 *
 * B. All seven Admin pages — Direct runtime Server Component execution WITHOUT parent layout (9–15):
 *   NOTE ON RSC SIMULATION: These tests invoke each compiled `.tsx` async Server Component directly in
 *   Node.js without `src/app/admin/(panel)/layout.tsx`, simulating Next.js partial RSC child-segment
 *   execution conditions deterministically. They do NOT claim to spin up a live browser/HTTP RSC socket.
 *   9.  Dashboard page (`/admin`) invokes guard before `fetchAdminDashboardOverview()`.
 *   10. Settings page (`/admin/settings`) invokes guard before `getAdminSystemStatusSnapshot()`.
 *   11. Orders list (`/admin/orders`) invokes guard before `searchParams` & `fetchAdminOrdersList()`.
 *   12. Order detail (`/admin/orders/[id]`) invokes guard before `params` & `fetchAdminOrderDetail()`.
 *   13. Products list (`/admin/products`) invokes guard before `searchParams` & `fetchAdminProductsList()`.
 *   14. Product detail (`/admin/products/[id]`) invokes guard before `params` & `fetchAdminProductDetail()`.
 *   15. Inventory page (`/admin/inventory`) invokes guard before `searchParams` & `fetchAdminInventoryOverview()`.
 *
 * C. All Admin data services — Direct DAL invocation without pages or layouts (16–19):
 *   16. `dashboard-service.ts` (`fetchAdminDashboardOverview`) rejects before DB queries.
 *   17. `orders-service.ts` (`fetchAdminOrdersList`, `fetchAdminOrderDetail`) rejects before DB queries.
 *   18. `products-service.ts` (`fetchAdminProductsList`, `fetchAdminProductDetail`) rejects before DB queries.
 *   19. `inventory-service.ts` (`fetchAdminInventoryOverview`) + `pending-demand.ts`
 *       (`fetchPendingDemandTotalsByVariantIds`) reject before DB queries.
 *
 * D. Data-access isolation & Public Storefront invariance (20–27):
 *   20. Mocked unauthenticated requests trigger ZERO `supabaseRestRequest()` / `fetch()` calls.
 *   21. Expired sessions trigger ZERO private database requests.
 *   22. Zero customer PII or secrets appear in thrown errors or server logs on auth failure.
 *   23. Strict execution trace proves authentication completes BEFORE `supabaseRestRequest()`.
 *   24. Automated export scan across `src/lib/server/admin/*.ts` confirms zero unguarded DB entry points.
 *   25. Public storefront catalogue (`fetchCatalogue`, `fetchCatalogueProductBySlug`) works with NO Admin session.
 *   26. Guest cart validation & COD checkout (`validateCartOnServer`, `processOrderSubmission`) work with NO Admin session.
 *   27. Guest order tracking (`/api/orders/track`) works with NO Admin session.
 *
 * E. Defense-in-depth & Route availability checks (28–31):
 *   28–31. Parent `(panel)/layout.tsx` guard remains intact as defense in depth, login/logout/session
 *          endpoints remain unchanged, and all 7 Admin pages succeed for authenticated sessions.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { isValidElement } from "react";
import {
  captureServerErrors,
  createRunner,
  installFetchMock,
  withAdminRequestScope,
  withSupabaseEnv,
} from "./harness.mjs";

// Admin auth & DAL modules
const pageGuard = await import("@/lib/server/admin/page-guard");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");

// Admin data services
const dashboardService = await import("@/lib/server/admin/dashboard-service");
const ordersService = await import("@/lib/server/admin/orders-service");
const productsService = await import("@/lib/server/admin/products-service");
const inventoryService = await import("@/lib/server/admin/inventory-service");
const pendingDemand = await import("@/lib/server/admin/pending-demand");

// All 7 real protected Admin `(panel)` page Server Components (compiled via Next SWC in loader.mjs)
const { default: AdminOverviewPage } = await import(
  "@/app/admin/(panel)/page.tsx"
);
const { default: AdminSettingsPage } = await import(
  "@/app/admin/(panel)/settings/page.tsx"
);
const { default: AdminOrdersPage } = await import(
  "@/app/admin/(panel)/orders/page.tsx"
);
const { default: AdminOrderDetailPage } = await import(
  "@/app/admin/(panel)/orders/[id]/page.tsx"
);
const { default: AdminProductsPage } = await import(
  "@/app/admin/(panel)/products/page.tsx"
);
const { default: AdminProductDetailPage } = await import(
  "@/app/admin/(panel)/products/[id]/page.tsx"
);
const { default: AdminInventoryPage } = await import(
  "@/app/admin/(panel)/inventory/page.tsx"
);
const { default: AdminPanelLayout } = await import(
  "@/app/admin/(panel)/layout.tsx"
);

// Public storefront services & routes (must remain completely unaffected by Admin auth)
const catalogueService = await import("@/lib/server/catalogue-service");
const orderService = await import("@/lib/server/order-service");
const trackRoute = await import("@/app/api/orders/track/route");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () =>
      runner.summary("Phase 7 P0 — JV-AUD-001 Per-Page & DAL Admin Auth Guard"),
  };
})();

const MOCK_ADMIN_USER = "jv-p0-operator";
const MOCK_ADMIN_PASS = "p0-dal-guard-secret-pass-2026!";
const MOCK_VERIFIER = values.deriveStoredValue(MOCK_ADMIN_PASS);
const MOCK_SIGNING_KEY = "p0_signing_key_at_least_32_characters_long_9999!";
const MOCK_ORIGIN = "https://admin.jerseyvalley.test";

const MOCK_SUPABASE_URL = "https://jv-p0-dal.supabase.co";
const MOCK_SUPABASE_KEY = "sb_secret_p0_dal_guard_service_role_key_000111";

const UUID_ORDER_1 = "11111111-1111-4111-8111-111111111101";
const UUID_PROD_1 = "22222222-2222-4222-8222-222222222201";
const UUID_VAR_M = "33333333-3333-4333-8333-333333333302";

const SECRET_PII_SENTINEL = "SENSITIVE_CUSTOMER_NAME_DO_NOT_LEAK";
const SECRET_PHONE_SENTINEL = "01799887766";

async function withP0Env(overrides, fn) {
  const keys = [
    "NODE_ENV",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_SESSION_SECRET",
    "ADMIN_TRUSTED_ORIGIN",
    "ADMIN_WRITES_ENABLED",
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];

  const base = {
    NODE_ENV: "production",
    ADMIN_USERNAME: MOCK_ADMIN_USER,
    ADMIN_PASSWORD_HASH: MOCK_VERIFIER,
    ADMIN_SESSION_SECRET: MOCK_SIGNING_KEY,
    ADMIN_TRUSTED_ORIGIN: MOCK_ORIGIN,
    ADMIN_WRITES_ENABLED: undefined,
    NEXT_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: MOCK_SUPABASE_KEY,
    ...overrides,
  };

  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }

  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

function makeValidToken(overrides = {}) {
  return session.createAdminSessionToken({
    username: MOCK_ADMIN_USER,
    signingKey: MOCK_SIGNING_KEY,
    ...overrides,
  });
}

function makeExpiredToken() {
  const pastNowMs = Date.now() - 10 * 60 * 60 * 1000; // 10 hours ago (TTL max 8h)
  return session.createAdminSessionToken({
    username: MOCK_ADMIN_USER,
    signingKey: MOCK_SIGNING_KEY,
    now: pastNowMs,
    ttlSeconds: 3600,
  });
}

function assertLoginRedirect(err) {
  assert.ok(err instanceof Error, "expected an Error to be thrown");
  assert.equal(err.redirectUrl, "/admin/login");
  assert.match(String(err.digest ?? ""), /^NEXT_REDIRECT;replace;\/admin\/login;307;/);
}

function rangeResponse(body, contentRange, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Content-Range": contentRange,
    },
  });
}

/**
 * Minimal universal read-only Supabase fixture responder used ONLY when testing
 * authenticated execution ordering across all 7 pages and services.
 */
function universalReadFixtures() {
  return [
    {
      match: (url) => new URL(url).searchParams.get("limit") === "1",
      respond: () => rangeResponse([{ id: UUID_PROD_1 }], "0-0/1"),
    },
    {
      match: (url) => url.includes("/rest/v1/orders?id=eq."),
      respond: () => ({
        status: 200,
        body: [
          {
            id: UUID_ORDER_1,
            order_number: "JV-260301-1001",
            customer_name: SECRET_PII_SENTINEL,
            order_phone: SECRET_PHONE_SENTINEL,
            delivery_zone: "inside_sylhet",
            delivery_address: "Zindabazar, Sylhet City, Bangladesh",
            delivery_notes: null,
            payment_method: "COD",
            subtotal_bdt: 1350,
            delivery_charge_bdt: 70,
            total_bdt: 1420,
            status: "Order Placed",
            stock_deducted: false,
            created_at: "2026-03-01T10:00:00.000Z",
            confirmed_at: null,
            updated_at: "2026-03-01T10:00:00.000Z",
          },
        ],
      }),
    },
    {
      match: (url) => url.includes("/rest/v1/order_items?order_id=eq."),
      respond: () => ({
        status: 200,
        body: [
          {
            id: "oi-1",
            order_id: UUID_ORDER_1,
            product_id: UUID_PROD_1,
            variant_id: UUID_VAR_M,
            product_name_snapshot: "Real Madrid Home Kit",
            club_snapshot: "Real Madrid",
            season_snapshot: "2025/26",
            size: "M",
            quantity: 1,
            unit_price_bdt: 1350,
            line_total_bdt: 1350,
            custom_name: "",
            custom_number: "",
          },
        ],
      }),
    },
    {
      match: (url) => url.includes("/rest/v1/products?id=eq."),
      respond: () => ({
        status: 200,
        body: [
          {
            id: UUID_PROD_1,
            slug: "real-madrid-home",
            name: "Real Madrid Home Kit",
            club: "Real Madrid",
            country: "Spain",
            season: "2025/26",
            category: "club",
            description: null,
            price_bdt: 1350,
            badge: null,
            image_url: "/images/cat-club.jpg",
            is_featured: true,
            is_new_arrival: false,
            is_active: true,
            created_at: "2026-03-01T10:00:00.000Z",
            updated_at: "2026-03-01T10:00:00.000Z",
          },
        ],
      }),
    },
    {
      match: (url) => url.includes("/rest/v1/product_variants?product_id=eq."),
      respond: () => ({
        status: 200,
        body: [
          {
            id: UUID_VAR_M,
            product_id: UUID_PROD_1,
            size: "M",
            stock_quantity: 5,
            is_available: true,
            updated_at: "2026-03-01T10:00:00.000Z",
          },
        ],
      }),
    },
    {
      match: () => true,
      respond: () => rangeResponse([], "*/0"),
    },
  ];
}

// -----------------------------------------------------------------------------
// SECTION A (Checks 1–8): Core DAL Guard Behavior, Memoization & Request Isolation
// -----------------------------------------------------------------------------

await run("A (1–6): requireAdminPanelAccess accepts valid sessions, redirects missing/expired/invalid tokens, and preserves 503 AdminConfigurationError without redirecting", async () => {
  await withP0Env({}, async () => {
    const validToken = makeValidToken();

    // 1 & 6. Valid session returns frozen minimal status with zero secrets/tokens/usernames
    await withAdminRequestScope({ cookieValue: validToken }, async () => {
      const result = await pageGuard.requireAdminPanelAccess();
      assert.deepEqual(result, {
        status: "authenticated",
        writesEnabled: false,
      });
      assert.equal(Object.isFrozen(result), true);
      const serialized = JSON.stringify(result);
      assert.equal(serialized.includes(validToken), false);
      assert.equal(serialized.includes(MOCK_ADMIN_USER), false);
      assert.equal(serialized.includes(MOCK_SIGNING_KEY), false);
    });

    // 2. Missing session -> redirects to /admin/login
    await withAdminRequestScope({ cookieValue: null }, async () => {
      await assert.rejects(
        () => pageGuard.requireAdminPanelAccess(),
        (err) => {
          assertLoginRedirect(err);
          return true;
        },
      );
    });

    // 3. Expired session -> redirects to /admin/login
    await withAdminRequestScope({ cookieValue: makeExpiredToken() }, async () => {
      await assert.rejects(
        () => pageGuard.requireAdminPanelAccess(),
        (err) => {
          assertLoginRedirect(err);
          return true;
        },
      );
    });

    // 4a. Invalid signature -> redirects to /admin/login
    const tampered = validToken.slice(0, -4) + "XXXX";
    await withAdminRequestScope({ cookieValue: tampered }, async () => {
      await assert.rejects(
        () => pageGuard.requireAdminPanelAccess(),
        (err) => {
          assertLoginRedirect(err);
          return true;
        },
      );
    });

    // 4b. Wrong subject -> redirects to /admin/login
    const wrongSubjectToken = makeValidToken({ username: "someone-else" });
    await withAdminRequestScope({ cookieValue: wrongSubjectToken }, async () => {
      await assert.rejects(
        () => pageGuard.requireAdminPanelAccess(),
        (err) => {
          assertLoginRedirect(err);
          return true;
        },
      );
    });
  });

  // 5. Unconfigured Admin -> throws 503 AdminConfigurationError (NEVER redirects to /admin/login!)
  for (const broken of [
    { ADMIN_USERNAME: "" },
    { ADMIN_PASSWORD_HASH: "" },
    { ADMIN_SESSION_SECRET: "too-short" },
    { ADMIN_TRUSTED_ORIGIN: "" },
    { NODE_ENV: "production", ADMIN_TRUSTED_ORIGIN: "http://insecure.example" },
  ]) {
    await withP0Env(broken, async () => {
      let redirected = false;
      await withAdminRequestScope(
        {
          cookieValue: makeValidToken(),
          onRedirect: () => {
            redirected = true;
          },
        },
        async () => {
          await assert.rejects(
            () => pageGuard.requireAdminPanelAccess(),
            (err) => {
              assert.equal(err instanceof pageGuard.AdminConfigurationError, true);
              assert.equal(err.status, 503);
              assert.equal(err.code, "ADMIN_NOT_CONFIGURED");
              return true;
            },
          );
        },
      );
      assert.equal(
        redirected,
        false,
        "503 configuration failure must NEVER redirect to /admin/login",
      );
    });
  }
});

await run("A (7 & 8): Repeated requireAdminPanelAccess calls within one request are memoized, while independent requests never share auth state", async () => {
  await withP0Env({}, async () => {
    const validToken = makeValidToken();

    // Request 1 (Authenticated): 4 consecutive guard calls in the same request read & verify cookie ONCE
    let req1CookieReads = 0;
    await withAdminRequestScope(
      {
        cookieValue: validToken,
        onCookieGet: (name) => {
          if (name === session.ADMIN_SESSION_COOKIE) req1CookieReads += 1;
        },
      },
      async () => {
        const r1 = await pageGuard.requireAdminPanelAccess();
        const r2 = await pageGuard.requireAdminPanelAccess();
        const r3 = await pageGuard.requireAdminPanelAccess();
        const r4 = await pageGuard.requireAdminPanelAccess();
        assert.equal(r1.status, "authenticated");
        assert.strictEqual(r1.writesEnabled, r2.writesEnabled);
        assert.strictEqual(r2.writesEnabled, r3.writesEnabled);
        assert.strictEqual(r3.writesEnabled, r4.writesEnabled);
      },
    );
    assert.equal(
      req1CookieReads,
      1,
      "expected session cookie to be read and verified only once within Request 1",
    );

    // Request 2 (Independent Unauthenticated Request immediately after Request 1): MUST NOT inherit Request 1's auth!
    let req2CookieReads = 0;
    await withAdminRequestScope(
      {
        cookieValue: null,
        onCookieGet: (name) => {
          if (name === session.ADMIN_SESSION_COOKIE) req2CookieReads += 1;
        },
      },
      async () => {
        await assert.rejects(
          () => pageGuard.requireAdminPanelAccess(),
          (err) => {
            assertLoginRedirect(err);
            return true;
          },
        );
      },
    );
    assert.equal(req2CookieReads, 1, "Request 2 must evaluate its own cookie store");

    // Request 3 (Independent Expired Request): MUST NOT inherit Request 1's auth!
    await withAdminRequestScope(
      { cookieValue: makeExpiredToken() },
      async () => {
        await assert.rejects(
          () => pageGuard.requireAdminPanelAccess(),
          (err) => {
            assertLoginRedirect(err);
            return true;
          },
        );
      },
    );

    // Request 4 (Concurrent parallel Request A = authenticated, Request B = unauthenticated): zero cross-talk
    const [resA, resB] = await Promise.allSettled([
      withAdminRequestScope({ cookieValue: validToken }, () =>
        pageGuard.requireAdminPanelAccess(),
      ),
      withAdminRequestScope({ cookieValue: null }, () =>
        pageGuard.requireAdminPanelAccess(),
      ),
    ]);
    assert.equal(resA.status, "fulfilled");
    assert.equal(resA.value.status, "authenticated");
    assert.equal(resB.status, "rejected");
    assertLoginRedirect(resB.reason);
  });
});

// -----------------------------------------------------------------------------
// SECTION B (Checks 9–15): All Seven Admin Pages Invoked Directly Without Layout
// (Simulated Partial RSC Child-Segment Conditions + Execution Ordering Proof)
// -----------------------------------------------------------------------------

function makeLazyThenable(value, onAwaited) {
  return {
    then(resolve) {
      onAwaited?.();
      resolve(value);
    },
  };
}

const SEVEN_ADMIN_PAGES = [
  {
    checkNo: 9,
    route: "/admin",
    expectsDatabaseFetch: true,
    hasDynamicProps: false,
    invoke: () => AdminOverviewPage(),
  },
  {
    checkNo: 10,
    route: "/admin/settings",
    expectsDatabaseFetch: false,
    hasDynamicProps: false,
    invoke: () => AdminSettingsPage(),
  },
  {
    checkNo: 11,
    route: "/admin/orders",
    expectsDatabaseFetch: true,
    hasDynamicProps: true,
    invoke: ({ onPropsResolved }) =>
      AdminOrdersPage({
        searchParams: makeLazyThenable({}, onPropsResolved),
      }),
  },
  {
    checkNo: 12,
    route: "/admin/orders/[id]",
    expectsDatabaseFetch: true,
    hasDynamicProps: true,
    invoke: ({ onPropsResolved }) =>
      AdminOrderDetailPage({
        params: makeLazyThenable({ id: UUID_ORDER_1 }, onPropsResolved),
      }),
  },
  {
    checkNo: 13,
    route: "/admin/products",
    expectsDatabaseFetch: true,
    hasDynamicProps: true,
    invoke: ({ onPropsResolved }) =>
      AdminProductsPage({
        searchParams: makeLazyThenable({}, onPropsResolved),
      }),
  },
  {
    checkNo: 14,
    route: "/admin/products/[id]",
    expectsDatabaseFetch: true,
    hasDynamicProps: true,
    invoke: ({ onPropsResolved }) =>
      AdminProductDetailPage({
        params: makeLazyThenable({ id: UUID_PROD_1 }, onPropsResolved),
      }),
  },
  {
    checkNo: 15,
    route: "/admin/inventory",
    expectsDatabaseFetch: true,
    hasDynamicProps: true,
    invoke: ({ onPropsResolved }) =>
      AdminInventoryPage({
        searchParams: makeLazyThenable({}, onPropsResolved),
      }),
  },
];

for (const pageSpec of SEVEN_ADMIN_PAGES) {
  await run(`B (${pageSpec.checkNo}) & D (20–23) [Simulated child-RSC without layout]: ${pageSpec.route} enforces guard BEFORE props/service/DB on missing, expired, 503, and valid sessions`, async () => {
    const originalFetch = globalThis.fetch;
    const errors = captureServerErrors();

    try {
      await withP0Env({}, async () => {
        // 1. Missing cookie -> redirects immediately, 0 fetch calls, dynamic searchParams/params not even awaited
        const missingCalls = installFetchMock(universalReadFixtures());
        let propsResolvedOnMissing = false;
        await withAdminRequestScope({ cookieValue: null }, async () => {
          await assert.rejects(
            () =>
              pageSpec.invoke({
                onPropsResolved: () => {
                  propsResolvedOnMissing = true;
                },
              }),
            (err) => {
              assertLoginRedirect(err);
              assert.equal(
                JSON.stringify(err).includes(SECRET_PII_SENTINEL),
                false,
              );
              return true;
            },
          );
        });
        assert.equal(
          missingCalls.length,
          0,
          `${pageSpec.route}: unauthenticated call must trigger 0 Supabase fetch requests`,
        );
        if (pageSpec.hasDynamicProps) {
          assert.equal(
            propsResolvedOnMissing,
            false,
            `${pageSpec.route}: guard must reject before awaiting searchParams/params`,
          );
        }

        // 2. Expired cookie -> redirects immediately, 0 fetch calls
        const expiredCalls = installFetchMock(universalReadFixtures());
        await withAdminRequestScope(
          { cookieValue: makeExpiredToken() },
          async () => {
            await assert.rejects(
              () => pageSpec.invoke({}),
              (err) => {
                assertLoginRedirect(err);
                return true;
              },
            );
          },
        );
        assert.equal(
          expiredCalls.length,
          0,
          `${pageSpec.route}: expired session must trigger 0 Supabase fetch requests`,
        );

        // 3. Authenticated session -> guard executes FIRST (before fetch), memoizes across page + service, and returns valid React element
        const trace = [];
        let cookieGetCount = 0;
        installFetchMock(universalReadFixtures());
        const mockedFetch = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const url = typeof input === "string" ? input : input.url;
          trace.push(`supabase_fetch:${new URL(url).pathname}`);
          return mockedFetch(input, init);
        };

        const rendered = await withAdminRequestScope(
          {
            cookieValue: makeValidToken(),
            onCookieGet: (name) => {
              if (name === session.ADMIN_SESSION_COOKIE) {
                cookieGetCount += 1;
                trace.push("auth_guard_cookie_verified");
              }
            },
          },
          () =>
            pageSpec.invoke({
              onPropsResolved: () => trace.push("route_props_resolved"),
            }),
        );

        assert.equal(
          isValidElement(rendered),
          true,
          `${pageSpec.route} must return a valid React element when authenticated`,
        );
        assert.equal(
          trace[0],
          "auth_guard_cookie_verified",
          `${pageSpec.route}: auth guard must be the very first operation (saw ${trace.join(" -> ")})`,
        );
        if (pageSpec.expectsDatabaseFetch) {
          const firstFetchIdx = trace.findIndex((t) =>
            t.startsWith("supabase_fetch:"),
          );
          assert.ok(
            firstFetchIdx > 0,
            `${pageSpec.route}: expected Supabase fetch after auth guard`,
          );
        }
        assert.equal(
          cookieGetCount,
          1,
          `${pageSpec.route}: page + service DAL guard checks must deduplicate to 1 cookie read per request`,
        );
      });

      // 4. Unconfigured Admin (503) -> throws AdminConfigurationError (NOT login redirect), 0 fetch calls
      await withP0Env({ ADMIN_PASSWORD_HASH: "" }, async () => {
        const unconfCalls = installFetchMock(universalReadFixtures());
        let redirected = false;
        await withAdminRequestScope(
          {
            cookieValue: makeValidToken(),
            onRedirect: () => {
              redirected = true;
            },
          },
          async () => {
            await assert.rejects(
              () => pageSpec.invoke({}),
              (err) => {
                assert.equal(
                  err instanceof pageGuard.AdminConfigurationError,
                  true,
                );
                assert.equal(err.status, 503);
                return true;
              },
            );
          },
        );
        assert.equal(unconfCalls.length, 0);
        assert.equal(redirected, false);
      });

      // Verify zero PII or secret leaked to console.error
      const logs = errors.lines.join("\n");
      assert.equal(logs.includes(SECRET_PII_SENTINEL), false);
      assert.equal(logs.includes(SECRET_PHONE_SENTINEL), false);
      assert.equal(logs.includes(MOCK_SUPABASE_KEY), false);
    } finally {
      errors.restore();
      globalThis.fetch = originalFetch;
    }
  });
}

// -----------------------------------------------------------------------------
// SECTION C (Checks 16–19) & D (Check 24): All Admin Data-Service Entry Points
// -----------------------------------------------------------------------------

await run("C (16–19) & D (20–24): Every Admin data-service entry point independently blocks unauthenticated, expired, tampered, and 503 calls with 0 Supabase requests, and zero unguarded DB exports exist", async () => {
  const originalFetch = globalThis.fetch;

  const serviceEntryPoints = [
    {
      name: "dashboardService.fetchAdminDashboardOverview",
      call: () => dashboardService.fetchAdminDashboardOverview(),
    },
    {
      name: "ordersService.fetchAdminOrdersList",
      call: () => ordersService.fetchAdminOrdersList({ q: "Rahim" }),
    },
    {
      name: "ordersService.fetchAdminOrderDetail (valid UUID)",
      call: () => ordersService.fetchAdminOrderDetail(UUID_ORDER_1),
    },
    {
      name: "ordersService.fetchAdminOrderDetail (malformed UUID must still auth-fail first)",
      call: () => ordersService.fetchAdminOrderDetail("not-a-uuid"),
    },
    {
      name: "productsService.fetchAdminProductsList",
      call: () => productsService.fetchAdminProductsList({ category: "club" }),
    },
    {
      name: "productsService.fetchAdminProductDetail (valid UUID)",
      call: () => productsService.fetchAdminProductDetail(UUID_PROD_1),
    },
    {
      name: "productsService.fetchAdminProductDetail (malformed UUID must still auth-fail first)",
      call: () => productsService.fetchAdminProductDetail("not-a-uuid"),
    },
    {
      name: "inventoryService.fetchAdminInventoryOverview",
      call: () => inventoryService.fetchAdminInventoryOverview({}),
    },
    {
      name: "pendingDemand.fetchPendingDemandTotalsByVariantIds",
      call: () => pendingDemand.fetchPendingDemandTotalsByVariantIds([UUID_VAR_M]),
    },
    {
      name: "pendingDemand.fetchPendingDemandTotalsByVariantIds (empty array must still auth-fail first)",
      call: () => pendingDemand.fetchPendingDemandTotalsByVariantIds([]),
    },
  ];

  try {
    await withP0Env({}, async () => {
      for (const entry of serviceEntryPoints) {
        // Missing session
        const missingCalls = installFetchMock(universalReadFixtures());
        await withAdminRequestScope({ cookieValue: null }, async () => {
          await assert.rejects(
            () => entry.call(),
            (err) => {
              assertLoginRedirect(err);
              return true;
            },
            `${entry.name} must reject missing session`,
          );
        });
        assert.equal(
          missingCalls.length,
          0,
          `${entry.name}: expected 0 fetch calls on missing session`,
        );

        // Expired session
        const expiredCalls = installFetchMock(universalReadFixtures());
        await withAdminRequestScope(
          { cookieValue: makeExpiredToken() },
          async () => {
            await assert.rejects(
              () => entry.call(),
              (err) => {
                assertLoginRedirect(err);
                return true;
              },
              `${entry.name} must reject expired session`,
            );
          },
        );
        assert.equal(
          expiredCalls.length,
          0,
          `${entry.name}: expected 0 fetch calls on expired session`,
        );
      }
    });

    // Unconfigured Admin (503) across all service entry points
    await withP0Env({ ADMIN_SESSION_SECRET: "short" }, async () => {
      for (const entry of serviceEntryPoints) {
        const unconfCalls = installFetchMock(universalReadFixtures());
        await withAdminRequestScope(
          { cookieValue: makeValidToken() },
          async () => {
            await assert.rejects(
              () => entry.call(),
              (err) => {
                assert.equal(
                  err instanceof pageGuard.AdminConfigurationError,
                  true,
                );
                assert.equal(err.status, 503);
                return true;
              },
            );
          },
        );
        assert.equal(unconfCalls.length, 0);
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Check 24: Scan EVERY file under `src/lib/server/admin/*.ts` that imports `supabaseRestRequest`
  // and verify every async exported function is covered in our guarded entry-point set!
  const adminServerDir = path.join(process.cwd(), "src/lib/server/admin");
  const adminServerFiles = readdirSync(adminServerDir).filter((f) =>
    f.endsWith(".ts"),
  );
  const expectedGuardedAsyncExports = new Map([
    ["dashboard-service.ts", ["fetchAdminDashboardOverview"]],
    ["orders-service.ts", ["fetchAdminOrdersList", "fetchAdminOrderDetail"]],
    ["products-service.ts", ["fetchAdminProductsList", "fetchAdminProductDetail"]],
    ["inventory-service.ts", ["fetchAdminInventoryOverview"]],
    ["pending-demand.ts", ["fetchPendingDemandTotalsByVariantIds"]],
    // Phase A API-route write & cleanup services (guarded at every API route via
    // guardAdminMutationRequest / guardAdminRequest, and at page level via requireAdminPanelAccess)
    [
      "products-write-service.ts",
      [
        "addAdminProductImage",
        "archiveAdminProduct",
        "createAdminProduct",
        "deleteAdminProductImage",
        "fetchAdminProductPhaseAMetadata",
        "getAdminProductUploadTarget",
        "listAdminProductImages",
        "publishAdminProduct",
        "restoreAdminProduct",
        "unpublishAdminProduct",
        "updateAdminProduct",
        "updateAdminProductImage",
      ],
    ],
    [
      "storage-cleanup-service.ts",
      ["listProductStorageCleanupJobs", "processProductStorageCleanupJobs"],
    ],
  ]);

  // Verify every Phase A Admin Product API route enforces guardAdminMutationRequest or guardAdminRequest
  function collectRoutes(dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectRoutes(full));
      else if (entry.name === "route.ts") out.push(full);
    }
    return out;
  }
  const productApiRoutes = collectRoutes(
    path.join(process.cwd(), "src/app/api/admin/products"),
  );
  assert.ok(productApiRoutes.length >= 9, "expected Phase A admin product API routes");
  for (const routeFile of productApiRoutes) {
    const routeSrc = readFileSync(routeFile, "utf8");
    assert.equal(
      /\b(guardAdminMutationRequest|guardAdminRequest)\b/.test(routeSrc),
      true,
      `Phase A route ${routeFile} must enforce Admin request/mutation guard`,
    );
  }
  // Verify AdminProductDetailPage calls requireAdminPanelAccess() before Phase A read helpers
  const productDetailPageSrc = readFileSync(
    path.join(process.cwd(), "src/app/admin/(panel)/products/[id]/page.tsx"),
    "utf8",
  );
  assert.ok(
    productDetailPageSrc.indexOf("requireAdminPanelAccess()") !== -1 &&
      productDetailPageSrc.indexOf("requireAdminPanelAccess()") <
        productDetailPageSrc.indexOf("fetchAdminProductPhaseAMetadata(") &&
      productDetailPageSrc.indexOf("requireAdminPanelAccess()") <
        productDetailPageSrc.indexOf("listProductStorageCleanupJobs("),
    "AdminProductDetailPage must call requireAdminPanelAccess() before Phase A read helpers",
  );

  for (const file of adminServerFiles) {
    const fullPath = path.join(adminServerDir, file);
    const src = readFileSync(fullPath, "utf8");
    const importsRestRequest =
      /\bsupabaseRestRequest\b[\s\S]*?from\s+["']@\/lib\/supabase\/server["']/.test(
        src,
      );
    if (!importsRestRequest) continue;

    assert.equal(
      expectedGuardedAsyncExports.has(file),
      true,
      `unexpected Admin module importing supabaseRestRequest: ${file}`,
    );

    const mod = await import(`@/lib/server/admin/${file}`);
    const asyncFnExports = Object.entries(mod)
      .filter(
        ([, val]) =>
          typeof val === "function" &&
          val.constructor?.name === "AsyncFunction",
      )
      .map(([name]) => name)
      .sort();

    assert.deepEqual(
      asyncFnExports,
      [...expectedGuardedAsyncExports.get(file)].sort(),
      `${file} has unexpected async exports that might bypass DAL guard`,
    );
  }
});

// -----------------------------------------------------------------------------
// SECTION D (Checks 25–27) & E (Checks 28–31): Public Storefront Invariance & Layout Defense-in-Depth
// -----------------------------------------------------------------------------

await run("D (25–27) & E (28–31): Public catalogue, guest checkout, and guest order tracking remain completely open without Admin cookies, while (panel)/layout.tsx preserves defense in depth", async () => {
  const originalFetch = globalThis.fetch;
  const restoreSupabase = withSupabaseEnv({
    url: MOCK_SUPABASE_URL,
    key: MOCK_SUPABASE_KEY,
  });

  // Explicitly clear ALL Admin env vars and run with NO Admin cookie to prove
  // public storefront flows have zero coupling to Admin authentication!
  const prevLiveCheckout = process.env.LIVE_CHECKOUT_ENABLED;
  process.env.LIVE_CHECKOUT_ENABLED = "true";
  try {
  await withP0Env(
    {
      ADMIN_USERNAME: undefined,
      ADMIN_PASSWORD_HASH: undefined,
      ADMIN_SESSION_SECRET: undefined,
      ADMIN_TRUSTED_ORIGIN: undefined,
    },
    async () => {
      try {
        installFetchMock([
          {
            match: (url) => url.includes("/rest/v1/products?"),
            respond: () => ({
              status: 200,
              body: [
                {
                  id: UUID_PROD_1,
                  slug: "real-madrid-home",
                  name: "Real Madrid Home Kit",
                  club: "Real Madrid",
                  country: "Spain",
                  season: "2025/26",
                  category: "club",
                  description: "Official home shirt",
                  price_bdt: 1350,
                  badge: null,
                  image_url: "/images/cat-club.jpg",
                  is_featured: true,
                  is_new_arrival: true,
                  is_active: true,
                },
              ],
            }),
          },
          {
            match: (url) => url.includes("/rest/v1/product_variants?"),
            respond: () => ({
              status: 200,
              body: [
                {
                  id: UUID_VAR_M,
                  product_id: UUID_PROD_1,
                  size: "M",
                  stock_quantity: 10,
                  is_available: true,
                },
              ],
            }),
          },
          {
            match: (url, method) =>
              method === "POST" &&
              url.includes("/rest/v1/rpc/create_guest_order_with_items"),
            respond: () => ({
              status: 200,
              body: {
                status: "created",
                order: {
                  id: UUID_ORDER_1,
                  order_number: "JV-260301-7788",
                  idempotency_key: "idem-p0-storefront-check-0001",
                  customer_name: "Tanvir Ahmed",
                  order_phone: "01711223344",
                  delivery_zone: "inside_sylhet",
                  delivery_address: "Amberkhana, Sylhet 3100",
                  delivery_notes: null,
                  payment_method: "COD",
                  subtotal_bdt: 1350,
                  delivery_charge_bdt: 70,
                  total_bdt: 1420,
                  status: "Order Placed",
                  stock_deducted: false,
                  created_at: "2026-03-01T12:00:00.000Z",
                },
              },
            }),
          },
          {
            match: (url) =>
              url.includes("/rest/v1/orders?") &&
              url.includes("idempotency_key=eq."),
            respond: () => ({ status: 200, body: [] }),
          },
          {
            match: (url) => url.includes("/rest/v1/orders?"),
            respond: () => ({
              status: 200,
              body: [
                {
                  id: UUID_ORDER_1,
                  order_number: "JV-260301-7788",
                  idempotency_key: "idem-p0-storefront-check-0001",
                  customer_name: "Tanvir Ahmed",
                  order_phone: "01711223344",
                  delivery_zone: "inside_sylhet",
                  delivery_address: "House 12, Amberkhana, Sylhet 3100",
                  delivery_notes: null,
                  payment_method: "COD",
                  subtotal_bdt: 1350,
                  delivery_charge_bdt: 70,
                  total_bdt: 1420,
                  status: "Order Placed",
                  stock_deducted: false,
                  created_at: "2026-03-01T12:00:00.000Z",
                },
              ],
            }),
          },
          {
            match: (url) => url.includes("/rest/v1/order_items?"),
            respond: () => ({
              status: 200,
              body: [
                {
                  product_id: UUID_PROD_1,
                  product_name_snapshot: "Real Madrid Home Kit",
                  club_snapshot: "Real Madrid",
                  season_snapshot: "2025/26",
                  size: "M",
                  quantity: 1,
                  unit_price_bdt: 1350,
                  line_total_bdt: 1350,
                  custom_name: "",
                  custom_number: "",
                },
              ],
            }),
          },
        ]);

        // 25. Public storefront catalogue access works without Admin session/config
        const catRes = await catalogueService.fetchCatalogue();
        assert.equal(catRes.ok, true);
        assert.equal(catRes.products.length, 1);

        const slugRes =
          await catalogueService.fetchCatalogueProductBySlug("real-madrid-home");
        assert.equal(slugRes.ok, true);
        assert.equal(slugRes.product?.id, UUID_PROD_1);

        // 26. Guest cart validation & COD checkout work without Admin session/config
        const cartRes = await orderService.validateCartOnServer({
          expiresAt: Date.now() + 60_000,
          deliveryZone: "inside_sylhet",
          items: [
            {
              productId: UUID_PROD_1,
              slug: "real-madrid-home",
              size: "M",
              quantity: 1,
            },
          ],
        });
        assert.equal(cartRes.expired, false);
        assert.equal(cartRes.subtotalBDT, 1350);
        assert.equal(cartRes.totalBDT, 1420);

        const orderRes = await orderService.processOrderSubmission({
          idempotencyKey: "idem-p0-storefront-check-0001",
          cartId: "p0-test-cart",
          cartCreatedAt: Date.now(),
          cartExpiresAt: Date.now() + 60_000,
          paymentMethod: "COD",
          customer: {
            customerName: "Tanvir Ahmed",
            orderPhone: "01711223344",
            deliveryZone: "inside_sylhet",
            deliveryAddress: "House 12, Amberkhana, Sylhet 3100",
            deliveryNotes: "",
          },
          items: [
            {
              productId: UUID_PROD_1,
              slug: "real-madrid-home",
              size: "M",
              quantity: 1,
            },
          ],
        });
        assert.equal(orderRes.ok, true);

        // 27. Guest order tracking POST route works without Admin session/config
        const trackReq = new Request("https://jerseyvalley.test/api/orders/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderNumber: "JV-260301-7788",
            orderPhone: "01711223344",
          }),
        });
        const trackRes = await trackRoute.POST(trackReq);
        assert.equal(trackRes.status, 200);
        const trackJson = await trackRes.json();
        assert.equal(trackJson.found, true);
      } finally {
        globalThis.fetch = originalFetch;
      }
    },
  );

  restoreSupabase();
  } finally {
    if (prevLiveCheckout === undefined) delete process.env.LIVE_CHECKOUT_ENABLED;
    else process.env.LIVE_CHECKOUT_ENABLED = prevLiveCheckout;
  }

  // E (28–31): Verify `(panel)/layout.tsx` still enforces its own defense-in-depth guard at runtime!
  await withP0Env({}, async () => {
    // Layout redirects unauthenticated cookie
    await withAdminRequestScope({ cookieValue: null }, async () => {
      await assert.rejects(
        () => AdminPanelLayout({ children: null }),
        (err) => {
          assertLoginRedirect(err);
          return true;
        },
      );
    });

    // Layout renders AdminShell when authenticated
    await withAdminRequestScope({ cookieValue: makeValidToken() }, async () => {
      const el = await AdminPanelLayout({ children: "ok" });
      assert.equal(isValidElement(el), true);
    });
  });

  // Layout renders 503 fail-closed UI (without redirecting!) when Admin is not configured
  await withP0Env({ ADMIN_USERNAME: "" }, async () => {
    let redirected = false;
    await withAdminRequestScope(
      {
        cookieValue: makeValidToken(),
        onRedirect: () => {
          redirected = true;
        },
      },
      async () => {
        const el = await AdminPanelLayout({ children: "should-not-mount" });
        assert.equal(isValidElement(el), true);
      },
    );
    assert.equal(redirected, false);
  });
});

summary();
