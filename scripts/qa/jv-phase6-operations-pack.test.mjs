/**
 * PHASE 6 — DAILY OPERATIONS & LOSS PREVENTION PACK QA SUITE
 *
 * Covers:
 * 1. Steadfast COD amount calculation (`0` for verified prepaid MFS vs full `totalBDT` for COD/unpaid).
 * 2. Unauthorized moderators without `orders:view` / `orders:manage` receive HTTP 403 Forbidden on:
 *    - GET /api/admin/incomplete-orders
 *    - POST /api/admin/orders/[id]/courier
 *    - GET /api/admin/print-queue/export
 * 3. `public.incomplete_orders` SQL migration enforces RLS + denies `anon`/`authenticated`,
 *    grants `service_role`, adds courier columns on `public.orders`, and reloads schema.
 * 4. Print-queue CSV export (`buildPrintQueueCsv`) neutralizes formula injection (`=`, `+`, `-`, `@`).
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRunner, installFetchMock } from "./harness.mjs";

const steadfast = await import("@/lib/steadfast");
const printQueueService = await import("@/lib/print-queue-service");
const incompleteRoute = await import("@/app/api/admin/incomplete-orders/route");
const courierRoute = await import("@/app/api/admin/orders/[id]/courier/route");
const printExportRoute = await import("@/app/api/admin/print-queue/export/route");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");

const runner = createRunner();
const run = runner.test;

const MOCK_OWNER = "phase6-owner";
const MOCK_PASS = "phase6-owner-pass-2026!";
const MOCK_HASH = values.deriveStoredValue(MOCK_PASS);
const MOCK_SECRET = "q".repeat(48);
const MOCK_ORIGIN = "https://admin.jerseyvalley.test";
const MOCK_MOD_ID = "66666666-6666-4666-8666-666666666601";
const MOCK_ORDER_ID = "77777777-7777-4777-8777-777777777701";

async function withPhase6Env(overrides, fn) {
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
  Object.assign(process.env, {
    NODE_ENV: "production",
    ADMIN_USERNAME: MOCK_OWNER,
    ADMIN_PASSWORD_HASH: MOCK_HASH,
    ADMIN_SESSION_SECRET: MOCK_SECRET,
    ADMIN_TRUSTED_ORIGIN: MOCK_ORIGIN,
    ADMIN_WRITES_ENABLED: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://mock.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-mock-key-123456",
    ...overrides,
  });
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

function makeModCookie(tokenVersion = 1) {
  const signingKey = session.deriveSigningKey(MOCK_SECRET);
  const { token } = session.mintAdminSessionToken({
    username: `mod:${MOCK_MOD_ID}:v${tokenVersion}`,
    signingKey,
  });
  return `${session.ADMIN_SESSION_COOKIE}=${token}`;
}

function mockModeratorLookup(permissions) {
  return installFetchMock([
    {
      method: "GET",
      match: /\/rest\/v1\/admin_moderators/,
      status: 200,
      body: [
        {
          id: MOCK_MOD_ID,
          name: "Catalog Only Mod",
          email: "catalog@jerseyvalley.test",
          permissions,
          is_active: true,
          token_version: 1,
        },
      ],
    },
  ]);
}

run("1. Steadfast COD calculation returns 0 for verified prepaid MFS and full totalBDT otherwise", () => {
  assert.equal(
    steadfast.computeSteadfastCodAmount({
      paymentStatus: "verified",
      totalBDT: 1560,
    }),
    0,
  );
  assert.equal(
    steadfast.computeSteadfastCodAmount({
      paymentStatus: "unpaid",
      totalBDT: 1560,
    }),
    1560,
  );
  assert.equal(
    steadfast.computeSteadfastCodAmount({
      paymentStatus: "pending_verification",
      totalBDT: 980,
    }),
    980,
  );
  assert.equal(
    steadfast.computeSteadfastCodAmount({
      paymentStatus: "rejected",
      totalBDT: 599,
    }),
    599,
  );
});

run("2. Unauthorized moderators receive 403 Forbidden on incomplete-orders, courier & print-queue export", async () => {
  await withPhase6Env({}, async () => {
    const mock = mockModeratorLookup(["dashboard:view", "products:view"]);
    try {
      const cookie = makeModCookie(1);

      const res1 = await incompleteRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/incomplete-orders`, {
          method: "GET",
          headers: { cookie },
        }),
      );
      assert.equal(res1.status, 403);

      const res2 = await courierRoute.POST(
        new Request(`${MOCK_ORIGIN}/api/admin/orders/${MOCK_ORDER_ID}/courier`, {
          method: "POST",
          headers: {
            cookie,
            origin: MOCK_ORIGIN,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            mode: "manual",
            courierName: "Steadfast",
            trackingCode: "SF-123456",
          }),
        }),
        { params: Promise.resolve({ id: MOCK_ORDER_ID }) },
      );
      assert.equal(res2.status, 403);

      const res3 = await printExportRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/print-queue/export`, {
          method: "GET",
          headers: { cookie },
        }),
      );
      assert.equal(res3.status, 403);
    } finally {
      mock.restore();
    }
  });

  // Also confirm orders:view alone cannot POST courier (requires orders:manage)
  await withPhase6Env({}, async () => {
    const mock = mockModeratorLookup(["orders:view"]);
    try {
      const cookie = makeModCookie(1);
      const res = await courierRoute.POST(
        new Request(`${MOCK_ORIGIN}/api/admin/orders/${MOCK_ORDER_ID}/courier`, {
          method: "POST",
          headers: {
            cookie,
            origin: MOCK_ORIGIN,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            mode: "manual",
            courierName: "Steadfast",
            trackingCode: "SF-123456",
          }),
        }),
        { params: Promise.resolve({ id: MOCK_ORDER_ID }) },
      );
      assert.equal(res.status, 403);
    } finally {
      mock.restore();
    }
  });
});

run("3. Print-queue CSV export neutralizes formula injection (=, +, -, @)", () => {
  const csv = printQueueService.buildPrintQueueCsv([
    {
      itemId: "item-1",
      orderId: MOCK_ORDER_ID,
      orderNumber: "JV-2026-0001",
      orderStatus: "Processing",
      productName: "=HYPERLINK(\"http://evil\",\"Click\")",
      club: "+SUM(A1:A5)",
      size: "L",
      customName: "@CMD",
      customNumber: "-10",
      quantity: 2,
      customerName: "=2+2",
      orderPhone: "01711112222",
      createdAt: "2026-11-30T10:00:00Z",
      hasCustomPrint: true,
    },
  ]);

  const lines = csv.split("\r\n");
  assert.equal(lines.length, 2);
  const dataRow = lines[1];
  assert.ok(dataRow.includes("'=HYPERLINK"), "Expected '=' formula to be neutralized");
  assert.ok(dataRow.includes("'+SUM(A1:A5)"), "Expected '+' formula to be neutralized");
  assert.ok(dataRow.includes("'@CMD"), "Expected '@' formula to be neutralized");
  assert.ok(dataRow.includes("'-10"), "Expected '-' formula to be neutralized");
  assert.ok(dataRow.includes("'=2+2"), "Expected customer '=' formula to be neutralized");
});

run("4. Phase 6 SQL migration enforces strict PII RLS on incomplete_orders & adds courier columns", () => {
  const sqlPath = path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261130_phase6_operations_pack.sql",
  );
  const sql = readFileSync(sqlPath, "utf8");

  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.incomplete_orders/i);
  assert.match(sql, /ALTER TABLE public\.incomplete_orders ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.incomplete_orders FROM anon/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.incomplete_orders FROM authenticated/i);
  assert.match(
    sql,
    /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.incomplete_orders TO service_role/i,
  );
  assert.match(sql, /ADD COLUMN IF NOT EXISTS courier_name text/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS courier_consignment_id text/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS courier_tracking_code text/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS courier_status text/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS courier_dispatched_at timestamptz/i);
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/i);
});

runner.summary("Phase 6 — Daily Operations & Loss Prevention Pack");
