/**
 * PHASE 5 — STOREFRONT CMS & MULTI-MODERATOR RBAC QA SUITE
 *
 * Covers:
 * 1. Permission registry: Owner holds ALL permissions; ASSIGNABLE_MODERATOR_PERMISSIONS
 *    strictly excludes `team:manage`; `sanitizeModeratorPermissions` strips `team:manage`
 *    and unknown strings.
 * 2. Server-side API RBAC (`guardAdminApiPermission`):
 *    - Moderator with only `orders:view` is blocked with HTTP 403 (`ADMIN_PERMISSION_DENIED`)
 *      from `products:manage`, `cms:manage`, and `team:manage`.
 *    - Owner passes all permission checks with zero database queries.
 * 3. Instant moderator revocation (`resolveAdminActorFromToken`):
 *    - Suspended moderator (`is_active: false`) returns 401 immediately.
 *    - Stale `token_version` mismatch returns 401 immediately.
 * 4. Storefront CMS graceful fallback (`fetchSiteSettings` + `mergeSiteSettingsConfig`):
 *    - Returns complete, valid `DEFAULT_SITE_SETTINGS` when Supabase is unconfigured
 *      or the `site_settings` table/row does not exist yet.
 *    - Rejects unsafe non-HTTPS / `javascript:` image URLs during merge.
 * 5. Salted `scrypt` + timing-safe verifier round-trip for moderator passwords.
 * 6. SQL migration integrity (`supabase/migrations/20261129_phase5_cms_and_moderators.sql`)
 *    verifies `site_settings`, `admin_moderators`, `site-assets` (no SVG), and schema reload.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRunner, installFetchMock } from "./harness.mjs";

const permissions = await import("@/lib/admin-permissions");
const siteDefaults = await import("@/lib/site-settings-defaults");
const siteSettingsService = await import("@/lib/server/site-settings-service");
const moderatorsService = await import("@/lib/server/moderators-service");
const rbac = await import("@/lib/server/admin/rbac");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");

const runner = createRunner();
const run = runner.test;

const MOCK_OWNER = "phase5-owner";
const MOCK_PASS = "phase5-owner-pass-2026!";
const MOCK_HASH = values.deriveStoredValue(MOCK_PASS);
const MOCK_SECRET = "p".repeat(48);
const MOCK_ORIGIN = "https://admin.jerseyvalley.test";
const MOCK_MOD_ID = "44444444-4444-4444-8444-444444444401";

async function withPhase5Env(overrides, fn) {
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
    ADMIN_USERNAME: MOCK_OWNER,
    ADMIN_PASSWORD_HASH: MOCK_HASH,
    ADMIN_SESSION_SECRET: MOCK_SECRET,
    ADMIN_TRUSTED_ORIGIN: MOCK_ORIGIN,
    ADMIN_WRITES_ENABLED: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://phase5.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_phase5_test_key_000001",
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

await run("1. Permission registry strictly reserves team:manage for Owner and sanitizes moderator scopes", async () => {
  assert.equal(
    permissions.ASSIGNABLE_MODERATOR_PERMISSIONS.includes("team:manage"),
    false,
    "team:manage must never be assignable to moderators",
  );
  assert.equal(
    permissions.ALL_ADMIN_PERMISSIONS.includes("team:manage"),
    true,
  );

  // Sanitizer strips team:manage and unknown strings
  const cleaned = permissions.sanitizeModeratorPermissions([
    "orders:view",
    "team:manage",
    "unknown:perm",
    "orders:view",
  ]);
  assert.deepEqual(cleaned, ["orders:view"]);

  // Owner always has every permission
  assert.equal(permissions.hasAdminPermission("owner", [], "team:manage"), true);
  assert.equal(permissions.hasAdminPermission("owner", [], "cms:manage"), true);

  // Moderator is strictly limited to granted permissions (never team:manage)
  assert.equal(
    permissions.hasAdminPermission("moderator", ["orders:view"], "orders:view"),
    true,
  );
  assert.equal(
    permissions.hasAdminPermission("moderator", ["orders:view"], "products:manage"),
    false,
  );
  assert.equal(
    permissions.hasAdminPermission("moderator", ["team:manage"], "team:manage"),
    false,
  );
});

await run("2. guardAdminApiPermission blocks unauthorized moderators with 403 and allows Owner with 0 DB queries", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withPhase5Env({}, async () => {
      // Owner check -> 0 DB queries
      const ownerFetchCalls = installFetchMock([]);
      const ownerToken = session.createAdminSessionToken({
        username: MOCK_OWNER,
        signingKey: MOCK_SECRET,
      });
      const ownerReq = new Request(`${MOCK_ORIGIN}/api/admin/moderators`, {
        method: "GET",
        headers: { cookie: `${session.ADMIN_SESSION_COOKIE}=${ownerToken}` },
      });
      const ownerGuard = await rbac.guardAdminApiPermission(ownerReq, "team:manage");
      assert.equal(ownerGuard.ok, true);
      if (ownerGuard.ok) {
        assert.equal(ownerGuard.actor.role, "owner");
      }
      assert.equal(ownerFetchCalls.length, 0, "Owner auth must make 0 DB calls");

      // Moderator with only `orders:view` -> allowed for orders:view, 403 for products:manage / cms:manage / team:manage
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/admin_moderators?id=eq."),
          respond: () => ({
            status: 200,
            body: [
              {
                id: MOCK_MOD_ID,
                name: "Order Clerk",
                email: "clerk@jerseyvalley.test",
                permissions: ["orders:view"],
                is_active: true,
                token_version: 1,
                created_at: "2026-11-29T00:00:00.000Z",
                updated_at: "2026-11-29T00:00:00.000Z",
                last_login_at: null,
              },
            ],
          }),
        },
      ]);

      const modToken = session.createAdminSessionToken({
        username: moderatorsService.buildModeratorSessionSubject(MOCK_MOD_ID, 1),
        signingKey: MOCK_SECRET,
      });

      const makeModReq = (url) =>
        new Request(url, {
          method: "GET",
          headers: { cookie: `${session.ADMIN_SESSION_COOKIE}=${modToken}` },
        });

      const allowedRes = await rbac.guardAdminApiPermission(
        makeModReq(`${MOCK_ORIGIN}/api/admin/orders`),
        "orders:view",
      );
      assert.equal(allowedRes.ok, true);

      for (const deniedPerm of ["products:manage", "cms:manage", "team:manage"]) {
        const deniedRes = await rbac.guardAdminApiPermission(
          makeModReq(`${MOCK_ORIGIN}/api/admin/restricted`),
          deniedPerm,
        );
        assert.equal(deniedRes.ok, false);
        if (!deniedRes.ok) {
          assert.equal(deniedRes.response.status, 403);
          const payload = await deniedRes.response.json();
          assert.equal(payload.error, "ADMIN_PERMISSION_DENIED");
        }
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await run("3. Instant moderator revocation: suspended account or bumped token_version returns 401 immediately", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await withPhase5Env({}, async () => {
      const modTokenV1 = session.createAdminSessionToken({
        username: moderatorsService.buildModeratorSessionSubject(MOCK_MOD_ID, 1),
        signingKey: MOCK_SECRET,
      });

      // Case A: Suspended (`is_active: false`)
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/admin_moderators?id=eq."),
          respond: () => ({
            status: 200,
            body: [
              {
                id: MOCK_MOD_ID,
                name: "Suspended Mod",
                email: "suspended@jerseyvalley.test",
                permissions: ["orders:view"],
                is_active: false,
                token_version: 1,
                created_at: "2026-11-29T00:00:00.000Z",
                updated_at: "2026-11-29T00:00:00.000Z",
              },
            ],
          }),
        },
      ]);
      const suspendedResult = await rbac.resolveAdminActorFromToken(modTokenV1);
      assert.equal(suspendedResult.ok, false);
      if (!suspendedResult.ok) {
        assert.equal(suspendedResult.status, 401);
      }

      // Case B: Active, but `token_version` bumped to 2 after password reset
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/admin_moderators?id=eq."),
          respond: () => ({
            status: 200,
            body: [
              {
                id: MOCK_MOD_ID,
                name: "Reset Mod",
                email: "reset@jerseyvalley.test",
                permissions: ["orders:view"],
                is_active: true,
                token_version: 2,
                created_at: "2026-11-29T00:00:00.000Z",
                updated_at: "2026-11-29T00:00:00.000Z",
              },
            ],
          }),
        },
      ]);
      const staleVersionResult = await rbac.resolveAdminActorFromToken(modTokenV1);
      assert.equal(staleVersionResult.ok, false);
      if (!staleVersionResult.ok) {
        assert.equal(staleVersionResult.status, 401);
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await run("4. Storefront CMS gracefully falls back to defaults when DB is unconfigured or table missing, and strips unsafe URLs", async () => {
  const originalFetch = globalThis.fetch;
  try {
    // Unconfigured Supabase -> returns defaults with 0 fetch calls
    await withPhase5Env(
      { NEXT_PUBLIC_SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined },
      async () => {
        const calls = installFetchMock([]);
        const settings = await siteSettingsService.fetchSiteSettings();
        assert.equal(calls.length, 0);
        assert.equal(settings.branding.brandName, "JERSEY VALLEY");
        assert.equal(settings.operations.sizeGuideRows.length, 5);
      },
    );

    // Table not migrated yet (404 / PGRST205) -> still returns valid defaults
    await withPhase5Env({}, async () => {
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/site_settings"),
          respond: () => ({
            status: 404,
            body: { code: "PGRST205", message: "Could not find the table" },
          }),
        },
      ]);
      const settings = await siteSettingsService.fetchSiteSettings();
      assert.equal(settings.homepage.retroImageUrl, "/images/retro-showcase.jpg");
    });

    // Unsafe URLs rejected by sanitizer
    const merged = siteDefaults.mergeSiteSettingsConfig({
      branding: {
        logoUrl: "javascript:alert(1)",
        brandName: "CUSTOM VALLEY",
      },
      homepage: {
        retroImageUrl: "http://insecure.example/evil.png",
      },
    });
    assert.equal(merged.branding.logoUrl, null);
    assert.equal(merged.branding.brandName, "CUSTOM VALLEY");
    assert.equal(merged.homepage.retroImageUrl, "/images/retro-showcase.jpg");

    // Bangladesh WhatsApp normalization: 01701454828 -> 8801701454828
    assert.equal(
      siteDefaults.normalizeBangladeshWhatsAppNumber("01701454828"),
      "8801701454828",
    );
    assert.equal(
      siteDefaults.normalizeBangladeshWhatsAppNumber("+880 1701-454828"),
      "8801701454828",
    );

    // SPS-CMS Theme & Section Builder sanitization
    const themed = siteDefaults.mergeSiteSettingsConfig({
      theme: {
        accentColor: "javascript:alert(1)",
        surfaceColor: "#112233",
      },
      sections: {
        order: ["retro", "hero", "unknown_section"],
        hidden: ["why", "bad_id"],
      },
    });
    assert.equal(themed.theme.accentColor, "#02EFF0");
    assert.equal(themed.theme.surfaceColor, "#112233");
    assert.equal(themed.sections.order[0], "retro");
    assert.equal(themed.sections.order[1], "hero");
    assert.equal(themed.sections.order.length, 6);
    assert.deepEqual(themed.sections.hidden, ["why"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await run("5. Moderator password hashing uses salted scrypt with timing-safe verification", async () => {
  const h1 = values.deriveStoredValue("ModPass2026!");
  const h2 = values.deriveStoredValue("ModPass2026!");
  assert.notEqual(h1, h2, "each password hash must use a unique random salt");
  assert.match(h1, /^scrypt\$/);
  assert.equal(values.verifyStoredValue("ModPass2026!", h1), true);
  assert.equal(values.verifyStoredValue("WrongPass!", h1), false);
});

await run("6. Phase 5 SQL migration creates site_settings, admin_moderators, and safe site-assets bucket (no SVG)", async () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261129_phase5_cms_and_moderators.sql",
    ),
    "utf8",
  );
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.site_settings/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.admin_moderators/i);
  assert.match(sql, /'site-assets'/);
  assert.equal(sql.includes("image/svg+xml"), false, "SVG uploads must remain disallowed");
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/i);
});

await run("7. Order Lifecycle API enforces orders:manage RBAC (403 for read-only moderator) and supports all 6 statuses with atomic stock restore SQL", async () => {
  const originalFetch = globalThis.fetch;
  const orderStatusRoute = await import("@/app/api/admin/order-status/route");
  try {
    await withPhase5Env({}, async () => {
      // Moderator with only `orders:view` (no `orders:manage`) must receive 403
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/admin_moderators?id=eq."),
          respond: () => ({
            status: 200,
            body: [
              {
                id: MOCK_MOD_ID,
                name: "Read-Only Order Viewer",
                email: "viewer@jerseyvalley.test",
                permissions: ["orders:view"],
                is_active: true,
                token_version: 1,
                created_at: "2026-11-30T00:00:00.000Z",
                updated_at: "2026-11-30T00:00:00.000Z",
              },
            ],
          }),
        },
      ]);

      const modToken = session.createAdminSessionToken({
        username: moderatorsService.buildModeratorSessionSubject(MOCK_MOD_ID, 1),
        signingKey: MOCK_SECRET,
      });

      const deniedReq = new Request(`${MOCK_ORIGIN}/api/admin/order-status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: MOCK_ORIGIN,
          cookie: `${session.ADMIN_SESSION_COOKIE}=${modToken}`,
        },
        body: JSON.stringify({
          orderId: "11111111-1111-4111-8111-111111111101",
          status: "Processing",
        }),
      });
      const deniedRes = await orderStatusRoute.POST(deniedReq);
      assert.equal(deniedRes.status, 403);
      const deniedJson = await deniedRes.json();
      assert.equal(deniedJson.error, "ADMIN_PERMISSION_DENIED");

      // Owner transitioning to Cancelled restores stock via RPC
      const ownerToken = session.createAdminSessionToken({
        username: MOCK_OWNER,
        signingKey: MOCK_SECRET,
      });
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/rpc/transition_order_status"),
          respond: () => ({
            status: 200,
            body: {
              result: "updated",
              order_id: "11111111-1111-4111-8111-111111111101",
              order_status: "Cancelled",
              stock_deducted: false,
              stock_action: "restored",
            },
          }),
        },
      ]);

      const cancelReq = new Request(`${MOCK_ORIGIN}/api/admin/order-status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: MOCK_ORIGIN,
          cookie: `${session.ADMIN_SESSION_COOKIE}=${ownerToken}`,
        },
        body: JSON.stringify({
          orderId: "11111111-1111-4111-8111-111111111101",
          status: "Cancelled",
          cancelReason: "Customer requested cancel",
        }),
      });
      const cancelRes = await orderStatusRoute.POST(cancelReq);
      assert.equal(cancelRes.status, 200);
      const cancelJson = await cancelRes.json();
      assert.equal(cancelJson.ok, true);
      assert.equal(cancelJson.status, "Cancelled");
      assert.equal(cancelJson.stockDeducted, false);
      assert.equal(cancelJson.stockAction, "restored");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const lifecycleSql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261130_order_lifecycle_statuses.sql",
    ),
    "utf8",
  );
  assert.match(lifecycleSql, /'Processing'/);
  assert.match(lifecycleSql, /transition_order_status/);
  assert.match(lifecycleSql, /stock_quantity \+ v_item\.total_qty/);
  assert.match(lifecycleSql, /notify pgrst, 'reload schema'/i);
});

await run("8. Customers Directory: BD phone deduplication, CSV formula neutralization, RBAC 403, and strict PII RLS SQL", async () => {
  const customersService = await import("@/lib/customers-service");
  const customersRoute = await import("@/app/api/admin/customers/route");
  const exportRoute = await import("@/app/api/admin/customers/export/route");

  // 1. BD phone normalization/deduplication
  assert.equal(customersService.normalizeCustomerPhone("01712345678"), "8801712345678");
  assert.equal(customersService.normalizeCustomerPhone("+880 1712-345678"), "8801712345678");
  assert.equal(customersService.normalizeCustomerPhone("8801712345678"), "8801712345678");

  // 2. CSV RFC-4180 escaping & formula-injection neutralization
  assert.equal(customersService.sanitizeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(customersService.sanitizeCsvCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");
  assert.equal(customersService.sanitizeCsvCell("-1+1"), "'-1+1");
  assert.equal(customersService.sanitizeCsvCell("@evil"), "'@evil");
  assert.equal(customersService.sanitizeCsvCell('House "12", Sylhet'), '"House ""12"", Sylhet"');

  const csv = customersService.buildCustomersCsv([
    {
      id: "c1",
      fullName: "=FormulaName",
      phone: "01712345678",
      phoneNormalized: "8801712345678",
      email: null,
      address: "Zindabazar, Sylhet",
      city: "Sylhet",
      district: "inside_sylhet",
      totalOrders: 2,
      totalSpentBDT: 1068,
      lastOrderId: null,
      lastOrderAt: "2026-11-30T00:00:00.000Z",
      createdAt: "2026-11-30T00:00:00.000Z",
      orders: [],
    },
  ]);
  assert.match(csv, /^Full Name,Phone,Normalized Phone,Address/);
  assert.match(csv, /'=FormulaName,01712345678,8801712345678,"Zindabazar, Sylhet"/);

  // 3. Moderator without `customers:view` receives 403 on BOTH /api/admin/customers and /api/admin/customers/export
  const originalFetch = globalThis.fetch;
  try {
    await withPhase5Env({}, async () => {
      installFetchMock([
        {
          match: (url) => url.includes("/rest/v1/admin_moderators?id=eq."),
          respond: () => ({
            status: 200,
            body: [
              {
                id: MOCK_MOD_ID,
                name: "Catalog Only Mod",
                email: "catalog@jerseyvalley.test",
                permissions: ["products:view"],
                is_active: true,
                token_version: 1,
                created_at: "2026-11-30T00:00:00.000Z",
                updated_at: "2026-11-30T00:00:00.000Z",
              },
            ],
          }),
        },
      ]);

      const modToken = session.createAdminSessionToken({
        username: moderatorsService.buildModeratorSessionSubject(MOCK_MOD_ID, 1),
        signingKey: MOCK_SECRET,
      });

      const listRes = await customersRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/customers`, {
          method: "GET",
          headers: { cookie: `${session.ADMIN_SESSION_COOKIE}=${modToken}` },
        }),
      );
      assert.equal(listRes.status, 403);

      const expRes = await exportRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/customers/export`, {
          method: "GET",
          headers: { cookie: `${session.ADMIN_SESSION_COOKIE}=${modToken}` },
        }),
      );
      assert.equal(expRes.status, 403);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4. SQL migration enforces strict PII RLS + REVOKE + backfill + trigger
  const custSql = readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261130_customers_directory.sql",
    ),
    "utf8",
  );
  assert.match(custSql, /create table if not exists public\.customers/i);
  assert.match(custSql, /alter table public\.customers enable row level security/i);
  assert.match(custSql, /revoke all on table public\.customers from public, anon, authenticated/i);
  assert.match(custSql, /grant select, insert, update, delete on table public\.customers to service_role/i);
  assert.match(custSql, /create trigger trg_orders_sync_customer/i);
  assert.match(custSql, /notify pgrst, 'reload schema'/i);
});

runner.summary("Phase 5 — Storefront CMS & Multi-Moderator RBAC");
