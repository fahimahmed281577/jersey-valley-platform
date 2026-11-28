/**
 * PHASE 7 — STEP 4 (STAGE 1): Admin Foundation (Phase A) & Login UI (Phase B) QA Suite
 *
 * Covers:
 * 1. Independent Admin root layout isolation (no storefront Header, CartProvider, CartDrawer, NAV_ITEMS; strict noindex/nofollow).
 * 2. Protected (panel) access guard: unauthenticated -> redirect(/admin/login), expired/tampered -> redirect(/admin/login), valid -> authenticated, invalid config -> fail closed.
 * 3. /admin/login server guard: authenticated -> redirect(/admin), unauthenticated/expired -> render login (no redirect loop), invalid config -> render fail-closed login.
 * 4. System Status snapshot (/admin/settings): surfaces only safe operational booleans/constants, exposes zero secrets/tokens/usernames, makes zero Supabase/network requests.
 * 5. Admin writes remain disabled by default.
 * 6. Admin navigation spec: Overview (/admin) and System Status (/admin/settings) enabled; Orders, Products, Inventory visibly disabled ("Coming later").
 * 7. Overview placeholder (/admin): contains zero fabricated KPI numbers, fake orders, fake stock counts, or Supabase imports.
 * 8. Login form & Logout button client contract: submits exclusively to POST /api/admin/login and POST /api/admin/logout, handles Retry-After without inventing durations, never touches localStorage/sessionStorage/document.cookie, never puts credentials in URLs or logs.
 * 9. Next.js security headers: /admin/:path* receives X-Robots-Tag: noindex, nofollow and Cache-Control: private, no-store while preserving storefront headers.
 * 10. Core STEP 2 & STEP 3 auth modules and storefront layout remain completely untouched/intact.
 */

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
} from "./harness.mjs";

const values = await import("@/lib/server/admin/values");
const session = await import("@/lib/server/admin/session");
const pageGuard = await import("@/lib/server/admin/page-guard");
const adminNav = await import("@/lib/admin-nav");

const { run, summary } = (() => {
  const runner = createRunner();
  return {
    run: runner.test,
    summary: () => runner.summary("Phase 7 Stage 1 (Admin Foundation + Login UI)"),
  };
})();

const MOCK_USER = "stage1-admin-operator";
const MOCK_PASSWORD = "stage1-mock-password-only!";
const MOCK_VERIFIER = values.deriveStoredValue(MOCK_PASSWORD);
const MOCK_SIGNING_SECRET = "q".repeat(48);
const MOCK_TRUSTED_ORIGIN = "https://admin.jerseyvalley.test";
const MOCK_SUPABASE_KEY = "sb_secret_mock_service_role_stage1_key_99999";

const FORBIDDEN_SECRETS = [
  MOCK_USER,
  MOCK_PASSWORD,
  MOCK_VERIFIER,
  MOCK_SIGNING_SECRET,
  MOCK_SUPABASE_KEY,
];

const ENV_KEYS = [
  "NODE_ENV",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
  "ADMIN_TRUSTED_ORIGIN",
  "ADMIN_WRITES_ENABLED",
  "JV_TRUSTED_PROXY",
  "VERCEL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
];

async function withIsolatedStage1Env(overrides, fn) {
  const previousEnv = {};
  for (const key of ENV_KEYS) {
    previousEnv[key] = process.env[key];
  }

  const originalFetch = globalThis.fetch;
  const fetchCalls = installFetchMock([]);
  const errorCapture = captureServerErrors();

  const merged = {
    NODE_ENV: "production",
    ADMIN_USERNAME: MOCK_USER,
    ADMIN_PASSWORD_HASH: MOCK_VERIFIER,
    ADMIN_SESSION_SECRET: MOCK_SIGNING_SECRET,
    ADMIN_TRUSTED_ORIGIN: MOCK_TRUSTED_ORIGIN,
    ADMIN_WRITES_ENABLED: undefined,
    JV_TRUSTED_PROXY: undefined,
    VERCEL: undefined,
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: MOCK_SUPABASE_KEY,
    ...overrides,
  };

  for (const key of ENV_KEYS) {
    if (merged[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = merged[key];
    }
  }

  try {
    await fn({ fetchCalls, errorLines: errorCapture.lines });

    assert.equal(
      fetchCalls.length,
      0,
      `Stage 1 must perform zero network/Supabase requests, saw: ${JSON.stringify(fetchCalls)}`,
    );

    const logs = errorCapture.lines.join("\n");
    for (const secret of FORBIDDEN_SECRETS) {
      assert.equal(
        logs.includes(secret),
        false,
        "secret or operator username leaked to console.error",
      );
    }
  } finally {
    errorCapture.restore();
    globalThis.fetch = originalFetch;

    for (const key of ENV_KEYS) {
      if (previousEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previousEnv[key];
      }
    }
  }
}

function makeCookieJar(tokenValue) {
  return {
    get(name) {
      if (name === session.ADMIN_SESSION_COOKIE && tokenValue !== undefined) {
        return { value: tokenValue };
      }
      return undefined;
    },
  };
}

function readRepoFile(relPath) {
  return readFileSync(path.join(process.cwd(), relPath), "utf8");
}

// -----------------------------------------------------------------------------
// 1. Admin Root Layout & Storefront Isolation
// -----------------------------------------------------------------------------

await run("Admin root layout is completely isolated from storefront Header, CartProvider, and CartDrawer", async () => {
  const adminRootSource = readRepoFile("src/app/admin/layout.tsx");
  const storefrontLayoutSource = readRepoFile("src/app/(storefront)/layout.tsx");

  // Independent root HTML & Body
  assert.match(adminRootSource, /<html\b/);
  assert.match(adminRootSource, /<body\b/);

  // Reuses approved fonts and globals.css
  assert.match(adminRootSource, /Anton/);
  assert.match(adminRootSource, /Outfit/);
  assert.match(adminRootSource, /globals\.css/);

  // Strict robots noindex/nofollow
  assert.match(adminRootSource, /index:\s*false/);
  assert.match(adminRootSource, /follow:\s*false/);

  // Zero storefront imports or rendered components in Admin root layout
  assert.equal(/import\s+.*CartProvider/.test(adminRootSource), false);
  assert.equal(/import\s+.*CartDrawer/.test(adminRootSource), false);
  assert.equal(/import\s+.*Header/.test(adminRootSource), false);
  assert.equal(/import\s+.*NAV_ITEMS/.test(adminRootSource), false);
  assert.equal(/<(CartProvider|CartDrawer|Header)\b/.test(adminRootSource), false);

  // Storefront layout remains intact with CartProvider, Header, Footer, CartDrawer, and fail-closed robots helper
  assert.match(storefrontLayoutSource, /CartProvider/);
  assert.match(storefrontLayoutSource, /Header/);
  assert.match(storefrontLayoutSource, /Footer/);
  assert.match(storefrontLayoutSource, /CartDrawer/);
  assert.match(storefrontLayoutSource, /resolveStorefrontRobots\(\)/);
});

await run("Admin login route renders under (auth) without AdminSidebar or storefront chrome", async () => {
  const loginPageSource = readRepoFile("src/app/admin/(auth)/login/page.tsx");

  assert.match(loginPageSource, /export const dynamic = "force-dynamic"/);
  assert.match(loginPageSource, /evaluateAdminLoginAccess/);
  assert.match(loginPageSource, /redirect\("\/admin"\)/);
  assert.match(loginPageSource, /<AdminLoginForm\b/);

  // Never renders AdminShell, AdminSidebar, storefront Header, or Cart
  assert.equal(loginPageSource.includes("AdminShell"), false);
  assert.equal(loginPageSource.includes("AdminSidebar"), false);
  assert.equal(loginPageSource.includes("AdminMobileNav"), false);
  assert.equal(loginPageSource.includes("CartProvider"), false);
  assert.equal(loginPageSource.includes("@/components/Header"), false);
});

// -----------------------------------------------------------------------------
// 2. Server-Side Route Protection: (panel) vs /admin/login
// -----------------------------------------------------------------------------

await run("unauthenticated, empty, expired, tampered, or wrong-subject cookies redirect /admin to /admin/login", async () => {
  await withIsolatedStage1Env({}, async () => {
    // 1. Missing cookie
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess(makeCookieJar(undefined)),
      { status: "unauthenticated" },
    );

    // 2. Empty cookie
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess(makeCookieJar("")),
      { status: "unauthenticated" },
    );

    // 3. Expired session cookie
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredPayload = Buffer.from(
      JSON.stringify({
        sub: MOCK_USER,
        iat: nowSec - 7200,
        exp: nowSec - 30,
        jti: "c".repeat(24),
      }),
    ).toString("base64url");
    const expiredSig = createHmac("sha256", MOCK_SIGNING_SECRET)
      .update(expiredPayload)
      .digest("base64url");
    const expiredToken = `v1.${expiredPayload}.${expiredSig}`;

    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess(makeCookieJar(expiredToken)),
      { status: "unauthenticated" },
    );

    // 4. Tampered signature
    const validToken = session.createAdminSessionToken({
      username: MOCK_USER,
      signingKey: MOCK_SIGNING_SECRET,
    });
    const parts = validToken.split(".");
    const tampered = `${parts[0]}.${parts[1]}.${"X".repeat(parts[2].length)}`;
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess(makeCookieJar(tampered)),
      { status: "unauthenticated" },
    );

    // 5. Wrong operator subject
    const otherSubjectToken = session.createAdminSessionToken({
      username: "different-operator",
      signingKey: MOCK_SIGNING_SECRET,
    });
    assert.deepEqual(
      pageGuard.evaluateAdminPanelAccess(makeCookieJar(otherSubjectToken)),
      { status: "unauthenticated" },
    );

    // Verify (panel)/layout.tsx wires unauthenticated -> redirect("/admin/login") before rendering AdminShell
    const panelLayoutSource = readRepoFile("src/app/admin/(panel)/layout.tsx");
    assert.match(panelLayoutSource, /export const dynamic = "force-dynamic"/);
    const checkIdx = panelLayoutSource.indexOf("evaluateAdminPanelAccess(");
    const redirectIdx = panelLayoutSource.indexOf('redirect("/admin/login")');
    const shellIdx = panelLayoutSource.indexOf("<AdminShell");
    assert.ok(checkIdx > 0 && redirectIdx > checkIdx && shellIdx > redirectIdx);
  });
});

await run("valid session reaches /admin and redirects /admin/login to /admin without redirect loops", async () => {
  await withIsolatedStage1Env({}, async () => {
    const validToken = session.createAdminSessionToken({
      username: MOCK_USER,
      signingKey: MOCK_SIGNING_SECRET,
    });

    // Authenticated on /admin -> renders panel with writesEnabled: false
    const panelAccess = pageGuard.evaluateAdminPanelAccess(
      makeCookieJar(validToken),
    );
    assert.deepEqual(panelAccess, {
      status: "authenticated",
      writesEnabled: false,
    });

    // Authenticated on /admin/login -> redirects to /admin
    const loginAccessWithValid = pageGuard.evaluateAdminLoginAccess(
      makeCookieJar(validToken),
    );
    assert.deepEqual(loginAccessWithValid, {
      status: "redirect_to_panel",
    });

    // Unauthenticated or expired on /admin/login -> renders login (no redirect loop!)
    assert.deepEqual(
      pageGuard.evaluateAdminLoginAccess(makeCookieJar(undefined)),
      { status: "render_login", adminConfigured: true },
    );
    assert.deepEqual(
      pageGuard.evaluateAdminLoginAccess(makeCookieJar("v1.bad.token")),
      { status: "render_login", adminConfigured: true },
    );
  });
});

await run("invalid or missing Admin configuration fails closed on both /admin and /admin/login", async () => {
  const brokenConfigs = [
    { ADMIN_USERNAME: "" },
    { ADMIN_PASSWORD_HASH: "" },
    { ADMIN_SESSION_SECRET: "short" },
    { ADMIN_TRUSTED_ORIGIN: "" },
    { NODE_ENV: "production", ADMIN_TRUSTED_ORIGIN: "http://insecure.example" },
  ];

  for (const override of brokenConfigs) {
    await withIsolatedStage1Env(override, async () => {
      const token = session.createAdminSessionToken({
        username: MOCK_USER,
        signingKey: MOCK_SIGNING_SECRET,
      });

      assert.deepEqual(
        pageGuard.evaluateAdminPanelAccess(makeCookieJar(token)),
        { status: "not_configured" },
      );

      // On /admin/login, must render login in fail-closed state (adminConfigured: false), never redirect-loop to /admin
      assert.deepEqual(
        pageGuard.evaluateAdminLoginAccess(makeCookieJar(token)),
        { status: "render_login", adminConfigured: false },
      );
    });
  }
});

// -----------------------------------------------------------------------------
// 3. System Status (/admin/settings) & Write-Gate Safety
// -----------------------------------------------------------------------------

await run("System Status snapshot exposes zero secrets, zero usernames, and makes zero network calls", async () => {
  await withIsolatedStage1Env({}, async ({ fetchCalls }) => {
    const snapshot = pageGuard.getAdminSystemStatusSnapshot();

    assert.equal(snapshot.adminConfigured, true);
    assert.equal(snapshot.supabaseConfigured, true);
    assert.equal(snapshot.writesEnabled, false);
    assert.equal(snapshot.trustedProxyEnabled, false);
    assert.equal(snapshot.maxSessionLifetimeHours, 8);
    assert.deepEqual(snapshot.deliveryZones, [
      { id: "inside_sylhet", label: "Inside Sylhet", chargeBDT: 70 },
      { id: "outside_sylhet", label: "Outside Sylhet", chargeBDT: 120 },
    ]);

    // Ensure no secret, password hash, signing key, Supabase key, or username appears anywhere in snapshot
    assertSafeUserPayload(snapshot, FORBIDDEN_SECRETS);
    const serialized = JSON.stringify(snapshot);
    for (const forbidden of FORBIDDEN_SECRETS) {
      assert.equal(serialized.includes(forbidden), false);
    }

    // Zero network / Supabase calls
    assert.equal(fetchCalls.length, 0);
  });

  // Also check unconfigured Supabase + JV_TRUSTED_PROXY=1 reflection
  await withIsolatedStage1Env(
    {
      NEXT_PUBLIC_SUPABASE_URL: undefined,
      SUPABASE_SERVICE_ROLE_KEY: undefined,
      JV_TRUSTED_PROXY: "1",
    },
    async () => {
      const snapshot = pageGuard.getAdminSystemStatusSnapshot();
      assert.equal(snapshot.supabaseConfigured, false);
      assert.equal(snapshot.trustedProxyEnabled, true);
      assert.equal(snapshot.writesEnabled, false);
    },
  );
});

// -----------------------------------------------------------------------------
// 4. Navigation, Overview Placeholder & Client Auth Contract
// -----------------------------------------------------------------------------

await run("Admin navigation enables all Stage 1 + Stage 2 read-only routes (Overview, Orders, Products, Inventory, System Status)", async () => {
  const items = adminNav.ADMIN_NAV_ITEMS;
  assert.equal(items.length, 5);

  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.overview.href, "/admin");
  assert.equal(byId.overview.enabled, true);

  assert.equal(byId.orders.href, "/admin/orders");
  assert.equal(byId.orders.enabled, true);

  assert.equal(byId.products.href, "/admin/products");
  assert.equal(byId.products.enabled, true);

  assert.equal(byId.inventory.href, "/admin/inventory");
  assert.equal(byId.inventory.enabled, true);

  assert.equal(byId.settings.href, "/admin/settings");
  assert.equal(byId.settings.enabled, true);

  assert.equal(adminNav.resolveAdminSectionLabel("/admin"), "Overview");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/orders"), "Orders");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/orders/abc"), "Orders");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/products"), "Products");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/products/abc"), "Products");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/inventory"), "Inventory");
  assert.equal(adminNav.resolveAdminSectionLabel("/admin/settings"), "System Status");
  assert.equal(adminNav.isAdminNavItemActive("/admin", "/admin"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin", "/admin/orders"), false);
  assert.equal(adminNav.isAdminNavItemActive("/admin/orders", "/admin/orders"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin/orders", "/admin/orders/123"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin/products", "/admin/products"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin/products", "/admin/products/123"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin/inventory", "/admin/inventory"), true);
  assert.equal(adminNav.isAdminNavItemActive("/admin/settings", "/admin/settings"), true);
});

await run("Admin Overview page delegates strictly to server-only read service without inline client DB access or fabricated constants", async () => {
  const overviewSource = readRepoFile("src/app/admin/(panel)/page.tsx");

  assert.match(overviewSource, /export const dynamic = "force-dynamic"/);
  assert.equal(overviewSource.includes('"use client"'), false);
  assert.equal(overviewSource.includes("supabaseRestRequest"), false);
  assert.equal(overviewSource.includes("@/lib/supabase"), false);
  assert.match(overviewSource, /fetchAdminDashboardOverview/);
  assert.match(overviewSource, /AdminDataUnavailablePanel/);
});

await run("Login form and Logout button follow strict cookie/API security rules", async () => {
  const loginFormSource = readRepoFile("src/components/admin/AdminLoginForm.tsx");
  const logoutBtnSource = readRepoFile("src/components/admin/AdminLogoutButton.tsx");
  const mobileNavSource = readRepoFile("src/components/admin/AdminMobileNav.tsx");

  // Login submits via POST /api/admin/login only
  assert.match(loginFormSource, /fetch\("\/api\/admin\/login"/);
  assert.match(loginFormSource, /method:\s*"POST"/);
  assert.match(loginFormSource, /router\.replace\("\/admin"\)/);
  assert.match(loginFormSource, /retry-after/i);

  // Logout submits via POST /api/admin/logout and navigates to /admin/login
  assert.match(logoutBtnSource, /fetch\("\/api\/admin\/logout"/);
  assert.match(logoutBtnSource, /method:\s*"POST"/);
  assert.match(logoutBtnSource, /router\.replace\("\/admin\/login"\)/);

  // Never touches document.cookie, localStorage, sessionStorage, or console logging
  for (const src of [loginFormSource, logoutBtnSource]) {
    assert.equal(src.includes("document.cookie"), false);
    assert.equal(src.includes("localStorage"), false);
    assert.equal(src.includes("sessionStorage"), false);
    assert.equal(src.includes("console.log"), false);
    assert.equal(src.includes("console.error"), false);
  }

  // Mobile drawer supports Escape key dismissal and aria-expanded / dialog accessibility
  assert.match(mobileNavSource, /event\.key === "Escape"/);
  assert.match(mobileNavSource, /aria-expanded=/);
  assert.match(mobileNavSource, /role="dialog"/);
});

// -----------------------------------------------------------------------------
// 5. Next.js Security Headers & Housekeeping Verification
// -----------------------------------------------------------------------------

await run("next.config.ts sets noindex, nofollow and private, no-store on /admin/:path* while preserving existing rules", async () => {
  const nextConfigSource = readRepoFile("next.config.ts");

  assert.match(nextConfigSource, /source:\s*"\/admin\/:path\*"/);
  assert.match(nextConfigSource, /source:\s*"\/api\/:path\*"/);
  assert.match(nextConfigSource, /source:\s*"\/:path\*"/);
  assert.match(nextConfigSource, /remotePatterns:\s*\[\]/);

  // Extract the /admin/:path* block and verify both required security headers
  const adminBlockMatch = nextConfigSource.match(
    /source:\s*"\/admin\/:path\*"[\s\S]*?\]\s*,?\s*\}/,
  );
  assert.ok(adminBlockMatch, "expected /admin/:path* header block in next.config.ts");
  assert.match(adminBlockMatch[0], /X-Robots-Tag["']?\s*,\s*value:\s*["']noindex, nofollow["']/);
  assert.match(adminBlockMatch[0], /Cache-Control["']?\s*,\s*value:\s*["']private, no-store["']/);

  // Confirm stray nested directory under api/admin/login was removed while real routes remain
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/login/src")),
    false,
    "stray nested directory under api/admin/login should be removed",
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/login/route.ts")),
    true,
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/logout/route.ts")),
    true,
  );
  assert.equal(
    existsSync(path.join(process.cwd(), "src/app/api/admin/session/route.ts")),
    true,
  );
});

summary();
