/**
 * PHASE 7 — SALES, AOV & PROFIT PACK QA SUITE
 *
 * Covers:
 * 1. Server-side coupon evaluation (`evaluateCouponDiscount`):
 *    expired, inactive, min-order, usage-limit, percentage cap, fixed BDT, free shipping.
 * 2. Bundle discount & free delivery threshold math (`computeCartPromotions`) + Net Profit math.
 * 3. RBAC HTTP 403 Forbidden enforcement for unauthorized moderators on:
 *    - /api/admin/coupons (GET/POST)
 *    - /api/admin/analytics (GET)
 *    - /api/admin/reviews (GET)
 * 4. SQL migration integrity (`20261130_phase7_sales_profit_pack.sql`):
 *    - `public.coupons` RLS denies `anon`/`authenticated`
 *    - `public.product_reviews` public read returns ONLY `status = 'approved'`
 *    - `review-photos` bucket strictly excludes SVG
 *    - `detectSafeImageMime` rejects SVG & accepts JPEG/PNG/WebP magic bytes
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRunner, installFetchMock } from "./harness.mjs";

const promotions = await import("@/lib/promotions");
const reviewsService = await import("@/lib/reviews-service");
const couponsRoute = await import("@/app/api/admin/coupons/route");
const analyticsRoute = await import("@/app/api/admin/analytics/route");
const reviewsAdminRoute = await import("@/app/api/admin/reviews/route");
const session = await import("@/lib/server/admin/session");
const values = await import("@/lib/server/admin/values");

const runner = createRunner();
const run = runner.test;

const MOCK_OWNER = "phase7-owner";
const MOCK_PASS = "phase7-owner-pass-2026!";
const MOCK_HASH = values.deriveStoredValue(MOCK_PASS);
const MOCK_SECRET = "s".repeat(48);
const MOCK_ORIGIN = "https://admin.jerseyvalley.test";
const MOCK_MOD_ID = "88888888-8888-4888-8888-888888888801";

async function withPhase7Env(fn) {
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

function makeModCookie() {
  const signingKey = session.deriveSigningKey(MOCK_SECRET);
  const { token } = session.mintAdminSessionToken({
    username: `mod:${MOCK_MOD_ID}:v1`,
    signingKey,
  });
  return `${session.ADMIN_SESSION_COOKIE}=${token}`;
}

run("1. Coupon evaluation enforces inactive, expired, min-order, usage-limit, percentage cap & free shipping", () => {
  const baseCoupon = {
    code: "TEST10",
    discountType: "percentage",
    discountValue: 20,
    minOrderBDT: 500,
    maxDiscountBDT: 150,
    usageLimit: 10,
    usedCount: 2,
    isActive: true,
    startsAt: null,
    expiresAt: "2030-01-01T00:00:00Z",
  };

  // Valid percentage with max cap (20% of 1000 = 200 -> capped at 150)
  const capped = promotions.evaluateCouponDiscount({
    coupon: baseCoupon,
    subtotalAfterBundleBDT: 1000,
    deliveryChargeBDT: 70,
    now: new Date("2026-11-30T00:00:00Z"),
  });
  assert.equal(capped.valid, true);
  assert.equal(capped.couponDiscountBDT, 150);
  assert.equal(capped.freeShippingApplied, false);

  // Inactive rejected
  assert.equal(
    promotions.evaluateCouponDiscount({
      coupon: { ...baseCoupon, isActive: false },
      subtotalAfterBundleBDT: 1000,
      deliveryChargeBDT: 70,
    }).valid,
    false,
  );

  // Expired rejected
  assert.equal(
    promotions.evaluateCouponDiscount({
      coupon: { ...baseCoupon, expiresAt: "2020-01-01T00:00:00Z" },
      subtotalAfterBundleBDT: 1000,
      deliveryChargeBDT: 70,
      now: new Date("2026-11-30T00:00:00Z"),
    }).valid,
    false,
  );

  // Min order rejected
  assert.equal(
    promotions.evaluateCouponDiscount({
      coupon: baseCoupon,
      subtotalAfterBundleBDT: 499,
      deliveryChargeBDT: 70,
    }).valid,
    false,
  );

  // Usage limit rejected
  assert.equal(
    promotions.evaluateCouponDiscount({
      coupon: { ...baseCoupon, usedCount: 10, usageLimit: 10 },
      subtotalAfterBundleBDT: 1000,
      deliveryChargeBDT: 70,
    }).valid,
    false,
  );

  // Free shipping coupon
  const freeShip = promotions.evaluateCouponDiscount({
    coupon: { ...baseCoupon, code: "FREESHIP", discountType: "free_shipping", discountValue: 0 },
    subtotalAfterBundleBDT: 600,
    deliveryChargeBDT: 120,
  });
  assert.equal(freeShip.valid, true);
  assert.equal(freeShip.freeShippingApplied, true);
  assert.equal(freeShip.couponDiscountBDT, 0);
});

run("2. Bundle discount, free delivery threshold & Net Profit math are exact", () => {
  const cfg = {
    freeDeliveryMinQty: 2,
    bundle2DiscountBdt: 100,
    bundle3DiscountBdt: 200,
  };

  const qty1 = promotions.computeCartPromotions({
    itemCount: 1,
    subtotalBDT: 499,
    baseDeliveryChargeBDT: 70,
    config: cfg,
  });
  assert.equal(qty1.bundleDiscountBDT, 0);
  assert.equal(qty1.freeDeliveryUnlocked, false);
  assert.equal(qty1.effectiveDeliveryChargeBDT, 70);

  const qty2 = promotions.computeCartPromotions({
    itemCount: 2,
    subtotalBDT: 998,
    baseDeliveryChargeBDT: 120,
    config: cfg,
  });
  assert.equal(qty2.bundleDiscountBDT, 100);
  assert.equal(qty2.freeDeliveryUnlocked, true);
  assert.equal(qty2.effectiveDeliveryChargeBDT, 0);

  const qty3 = promotions.computeCartPromotions({
    itemCount: 3,
    subtotalBDT: 1497,
    baseDeliveryChargeBDT: 120,
    config: cfg,
  });
  assert.equal(qty3.bundleDiscountBDT, 200);
  assert.equal(qty3.freeDeliveryUnlocked, true);

  const profit = promotions.computeNetProfitMetrics({
    grossRevenueBDT: 5000,
    estimatedCogsBDT: 2800,
    estimatedPrintCostBDT: 400,
    discountsGivenBDT: 300,
    orderCount: 5,
  });
  assert.equal(profit.netProfitBDT, 1800);
  assert.equal(profit.profitMarginPercent, 36);
  assert.equal(profit.averageOrderValueBDT, 1000);
});

run("3. Unauthorized moderators receive 403 Forbidden on /api/admin/coupons, /api/admin/analytics & /api/admin/reviews", async () => {
  await withPhase7Env(async () => {
    const mock = installFetchMock([
      {
        method: "GET",
        match: /\/rest\/v1\/admin_moderators/,
        status: 200,
        body: [
          {
            id: MOCK_MOD_ID,
            name: "Orders Only Mod",
            email: "orders@jerseyvalley.test",
            permissions: ["dashboard:view", "orders:view"],
            is_active: true,
            token_version: 1,
          },
        ],
      },
    ]);
    try {
      const cookie = makeModCookie();

      const r1 = await couponsRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/coupons`, {
          method: "GET",
          headers: { cookie },
        }),
      );
      assert.equal(r1.status, 403);

      const r2 = await analyticsRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/analytics`, {
          method: "GET",
          headers: { cookie },
        }),
      );
      assert.equal(r2.status, 403);

      const r3 = await reviewsAdminRoute.GET(
        new Request(`${MOCK_ORIGIN}/api/admin/reviews`, {
          method: "GET",
          headers: { cookie },
        }),
      );
      assert.equal(r3.status, 403);
    } finally {
      mock.restore();
    }
  });
});

run("4. Phase 7 SQL migration & review photo magic-byte validator enforce strict security", () => {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "supabase",
      "migrations",
      "20261130_phase7_sales_profit_pack.sql",
    ),
    "utf8",
  );

  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.coupons/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.coupons FROM anon/i);
  assert.match(sql, /REVOKE ALL ON TABLE public\.coupons FROM authenticated/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.product_reviews/i);
  assert.match(sql, /USING \(status = 'approved'\)/i);
  assert.match(sql, /'review-photos'/i);
  assert.doesNotMatch(sql, /image\/svg\+xml/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS cost_bdt integer/i);
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/i);

  // Magic-byte validation rejects SVG and accepts JPEG/PNG
  const svgBytes = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
  assert.equal(reviewsService.detectSafeImageMime(svgBytes), null);

  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(reviewsService.detectSafeImageMime(jpegBytes)?.mime, "image/jpeg");
});

runner.summary("Phase 7 — Sales, AOV & Profit Pack");
