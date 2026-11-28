/**
 * JV-P4-001 — Live Supabase cart validation
 *
 * Verifies that `validateCartOnServer` has two strictly separated paths:
 * Conceptual Demo Mode (no invented prices/stock) and Live Supabase Mode
 * (authoritative DB prices, variants, stock, delivery charges).
 */
import assert from "node:assert/strict";
import {
  assertNoMutation,
  assertSafeUserPayload,
  captureServerErrors,
  createRunner,
  installFetchMock,
  withSupabaseEnv,
} from "./harness.mjs";

const { validateCartOnServer } = await import("@/lib/server/order-service");

const FAKE_KEY = "test-service-role-key-not-a-real-secret";
const PRODUCT_A = "11111111-1111-4111-8111-111111111111";
const PRODUCT_B = "22222222-2222-4222-8222-222222222222";
const VARIANT_A_M = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const VARIANT_A_L = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const VARIANT_B_M = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

function productRow(overrides = {}) {
  return {
    id: PRODUCT_A,
    slug: "live-jersey-a",
    name: "Live Jersey A",
    club: "Live Club",
    season: "2025/26",
    price_bdt: 1200,
    is_active: true,
    ...overrides,
  };
}

function variantRow(overrides = {}) {
  return {
    id: VARIANT_A_M,
    product_id: PRODUCT_A,
    size: "M",
    stock_quantity: 5,
    is_available: true,
    ...overrides,
  };
}

/** Fixture set for the live catalogue. */
function liveRoutes({
  products = [productRow()],
  variants = [variantRow(), variantRow({ id: VARIANT_A_L, size: "L" })],
} = {}) {
  return [
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/products?"),
      respond: () => ({ status: 200, body: products }),
    },
    {
      match: (url, method) =>
        method === "GET" && url.includes("/rest/v1/product_variants?"),
      respond: () => ({ status: 200, body: variants }),
    },
  ];
}

const run = createRunner();

console.log("\nJV-P4-001 — Live Supabase cart validation\n");

let restoreEnv = withSupabaseEnv(null);

await run.test("conceptual cart validates without any database access", async () => {
  restoreEnv = withSupabaseEnv(null);
  const calls = installFetchMock([]);
  const result = await validateCartOnServer({
    expiresAt: Date.now() + 60_000,
    deliveryZone: "inside_sylhet",
    items: [{ productId: "featured-home-01", size: "M", quantity: 1 }],
  });

  assert.equal(result.valid, true);
  assert.equal(result.mode, "conceptual_demo");
  assert.equal(result.subtotalBDT, null);
  assert.equal(result.totalBDT, null);
  assert.equal(result.deliveryChargeBDT, 70);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].unitPriceBDT, null);
  assert.equal(result.items[0].isConceptual, true);
  assert.equal(calls.length, 0, "conceptual mode must not query Supabase");
  restoreEnv();
});

await run.test("conceptual cart keeps delivery charge ৳70 / ৳120 by zone", async () => {
  restoreEnv = withSupabaseEnv(null);
  installFetchMock([]);
  const inside = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    items: [{ productId: "new-night-01", size: "L", quantity: 2 }],
  });
  const outside = await validateCartOnServer({
    deliveryZone: "outside_sylhet",
    items: [{ productId: "new-night-01", size: "L", quantity: 2 }],
  });
  assert.equal(inside.deliveryChargeBDT, 70);
  assert.equal(outside.deliveryChargeBDT, 120);
  assert.equal(inside.subtotalBDT, null);
  assert.equal(outside.subtotalBDT, null);
  restoreEnv();
});

await run.test("live cart reads authoritative prices, stock and rounds subtotal", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    deliveryZone: "inside_sylhet",
    // Client-supplied price is deliberately ignored.
    items: [
      { productId: PRODUCT_A, size: "M", quantity: 2, unitPriceBDT: 1 },
      { productId: PRODUCT_A, size: "L", quantity: 1 },
    ],
  });

  assert.equal(result.valid, true);
  assert.equal(result.mode, "live_supabase");
  assert.equal(result.subtotalBDT, 3600, "subtotal must use DB price_bdt");
  assert.equal(result.deliveryChargeBDT, 70);
  assert.equal(result.totalBDT, 3670);
  assert.equal(result.items.length, 2);
  assert.ok(result.items.every((item) => item.isConceptual === false));
  assert.ok(result.items.every((item) => item.available === true));
  assertNoMutation(calls);
  restoreEnv();
});

await run.test("outside Sylhet live cart adds ৳120 delivery charge", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(liveRoutes());
  const result = await validateCartOnServer({
    deliveryZone: "outside_sylhet",
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  assert.equal(result.subtotalBDT, 1200);
  assert.equal(result.deliveryChargeBDT, 120);
  assert.equal(result.totalBDT, 1320);
  restoreEnv();
});

await run.test("unavailable product is rejected safely", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(liveRoutes({ products: [], variants: [] }));
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.mode, "live_supabase");
  assert.equal(result.items[0].available, false);
  assert.equal(result.subtotalBDT, null);
  assert.ok(result.warnings.length > 0);
  assertSafeUserPayload(result);
  restoreEnv();
});

await run.test("unavailable size (missing variant) is rejected safely", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(
    liveRoutes({ variants: [variantRow({ id: VARIANT_A_M, size: "M" })] }),
  );
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "XXL", quantity: 1 }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.items[0].available, false);
  assert.match(result.items[0].message ?? "", /not available/i);
  assert.equal(result.subtotalBDT, null);
  restoreEnv();
});

await run.test("variant flagged unavailable is rejected safely", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(
    liveRoutes({
      variants: [variantRow({ id: VARIANT_A_M, size: "M", is_available: false })],
    }),
  );
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.items[0].available, false);
  restoreEnv();
});

await run.test("insufficient stock is rejected safely", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(
    liveRoutes({
      variants: [variantRow({ id: VARIANT_A_M, size: "M", stock_quantity: 1 })],
    }),
  );
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 3 }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.items[0].available, false);
  assert.match(result.items[0].message ?? "", /only 1 left/i);
  assert.equal(result.subtotalBDT, null);
  restoreEnv();
});

await run.test("zero stock is rejected even for quantity 1", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  installFetchMock(
    liveRoutes({
      variants: [variantRow({ id: VARIANT_A_M, size: "M", stock_quantity: 0 })],
    }),
  );
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  assert.equal(result.valid, false);
  assert.equal(result.items[0].available, false);
  restoreEnv();
});

for (const [label, price] of [
  ["null", null],
  ["negative", -1],
  ["string", "1200"],
]) {
  await run.test(`${label} price is rejected without inventing a price`, async () => {
    restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
    const captured = captureServerErrors();
    installFetchMock(liveRoutes({ products: [productRow({ price_bdt: price })] }));
    const result = await validateCartOnServer({
      items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
    });
    captured.restore();
    assert.equal(result.valid, false);
    assert.equal(result.items[0].available, false);
    assert.equal(result.items[0].unitPriceBDT, null);
    assert.equal(result.subtotalBDT, null);
    assertSafeUserPayload(result);
    assert.ok(captured.lines.length > 0, "server diagnostics must stay useful");
    assert.ok(
      captured.lines.every((line) => !line.includes(FAKE_KEY)),
      "diagnostics must never contain the service role key",
    );
    restoreEnv();
  });
}

await run.test("missing Supabase credentials fail safely with no network call", async () => {
  restoreEnv = withSupabaseEnv(null);
  const captured = captureServerErrors();
  const calls = installFetchMock([]);
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  captured.restore();
  assert.equal(result.valid, false);
  assert.equal(result.mode, "live_supabase");
  assert.equal(result.subtotalBDT, null);
  assert.equal(result.totalBDT, null);
  assert.equal(calls.length, 0, "must not call Supabase without credentials");
  assertSafeUserPayload(result);
  restoreEnv();
});

await run.test("upstream Supabase failure returns a generic message", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const captured = captureServerErrors();
  installFetchMock([
    {
      match: () => true,
      respond: () => ({
        status: 500,
        body: { code: "XX000", message: "internal error in relation public.products" },
      }),
    },
  ]);
  const result = await validateCartOnServer({
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  captured.restore();
  assert.equal(result.valid, false);
  assertSafeUserPayload(result);
  assert.equal(captured.lines.length > 0, true);
  restoreEnv();
});

await run.test("expired cart still short-circuits before any query", async () => {
  restoreEnv = withSupabaseEnv({ url: "https://example.supabase.co", key: FAKE_KEY });
  const calls = installFetchMock([]);
  const result = await validateCartOnServer({
    expiresAt: Date.now() - 1000,
    items: [{ productId: PRODUCT_A, size: "M", quantity: 1 }],
  });
  assert.equal(result.expired, true);
  assert.equal(result.valid, false);
  assert.equal(calls.length, 0);
  restoreEnv();
});

run.summary("JV-P4-001");
